const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const DEFAULT_SSE_CONNECT_TIMEOUT_MS = 30000;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface SSEEventCallbacks {
  onChunk?: (text: string, raw?: Record<string, unknown>) => void;
  onEvent?: (data: Record<string, unknown>) => void;
  onDone: () => void;
  onError: (error: Error) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("orion_token");
}

function handleUnauthorized(status: number) {
  if (status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("orion_token");
    window.dispatchEvent(new CustomEvent("orion:unauthorized"));
  }
}

function formatErrorPayload(rawText: string, status: number, statusText?: string): { message: string; code?: string } {
  const fallback = statusText ? `${statusText} (${status})` : `Request failed (${status})`;
  if (!rawText || !rawText.trim()) {
    return { message: fallback };
  }
  try {
    const data = JSON.parse(rawText);
    const code = typeof data?.code === "string" ? data.code : undefined;
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return { message: data.detail, code };
    }
    if (Array.isArray(data?.detail)) {
      const joined = data.detail.map((d: any) => d?.msg || (typeof d === "string" ? d : JSON.stringify(d))).join("; ");
      return { message: joined || fallback, code };
    }
    if (typeof data?.error === "string" && data.error.trim()) {
      return { message: data.error, code };
    }
    if (typeof data?.message === "string" && data.message.trim()) {
      return { message: data.message, code };
    }
  } catch {
    // Upstream proxy (502/503/504) may return plain text or HTML
    const snippet = rawText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    if (snippet) {
      return { message: `${fallback}: ${snippet}` };
    }
  }
  return { message: fallback };
}

function normalizeNetworkError(err: any, endpoint: string, timedOut: boolean): Error {
  if (timedOut) {
    return new ApiError(`Request to ${endpoint} timed out (408).`, 408, "timeout");
  }
  if (err instanceof ApiError) {
    return err;
  }
  const msg = String(err?.message || err || "");
  if (err?.name === "TypeError" || /failed to fetch|networkerror|load failed|err_connection/i.test(msg)) {
    return new ApiError(
      `Cannot reach Orion API server at ${API_BASE_URL}. Verify the backend server is running and CORS allows this origin.`,
      503,
      "network_error"
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

function bindTimeoutSignal(externalSignal: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

async function request<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers: Record<string, string> = { ...options.headers };

  if (!(options.body instanceof FormData) && options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const token = getAuthToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const { signal, didTimeout, cleanup } = bindTimeoutSignal(options.signal, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
  const fetchOptions: RequestInit = {
    method: options.method || "GET",
    headers,
    signal,
  };

  if (options.body !== undefined) {
    fetchOptions.body = options.body instanceof FormData ? options.body : JSON.stringify(options.body);
  }

  try {
    const response = await fetch(url, fetchOptions);

    if (!response.ok) {
      handleUnauthorized(response.status);
      const rawText = await response.text().catch(() => "");
      const parsed = formatErrorPayload(rawText, response.status, response.statusText);
      throw new ApiError(parsed.message, response.status, parsed.code);
    }

    if (response.status === 204) {
      return null as T;
    }

    const rawBody = await response.text();
    if (!rawBody.trim()) {
      return null as T;
    }
    try {
      return JSON.parse(rawBody) as T;
    } catch {
      throw new ApiError(`Invalid JSON response from server on ${endpoint}`, 502, "invalid_json");
    }
  } catch (err: any) {
    throw normalizeNetworkError(err, endpoint, didTimeout());
  } finally {
    cleanup();
  }
}

export const api = {
  get: <T = any>(endpoint: string, headers?: Record<string, string>) =>
    request<T>(endpoint, { method: "GET", headers }),
  post: <T = any>(endpoint: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(endpoint, { method: "POST", body, headers }),
  put: <T = any>(endpoint: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(endpoint, { method: "PUT", body, headers }),
  delete: <T = any>(endpoint: string, headers?: Record<string, string>) =>
    request<T>(endpoint, { method: "DELETE", headers }),
  getBaseUrl: () => API_BASE_URL,

  async streamSSE(
    endpoint: string,
    body: unknown,
    onChunkOrCallbacks: ((text: string) => void) | SSEEventCallbacks,
    onDoneArg?: () => void,
    onErrorArg?: (error: Error) => void,
    signalArg?: AbortSignal,
    method: "POST" | "GET" = "POST"
  ) {
    const callbacks: SSEEventCallbacks =
      typeof onChunkOrCallbacks === "function"
        ? {
            onChunk: (t) => onChunkOrCallbacks(t),
            onDone: onDoneArg || (() => {}),
            onError: onErrorArg || (() => {}),
            signal: signalArg,
          }
        : onChunkOrCallbacks;

    const url = `${API_BASE_URL}${endpoint}`;
    const headers: Record<string, string> = {};
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
    }

    const token = getAuthToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const { signal, didTimeout, cleanup } = bindTimeoutSignal(
      callbacks.signal,
      callbacks.timeoutMs ?? DEFAULT_SSE_CONNECT_TIMEOUT_MS
    );

    try {
      const fetchInit: RequestInit = {
        method,
        headers,
        signal,
      };
      if (method === "POST" && body !== undefined) {
        fetchInit.body = JSON.stringify(body);
      }
      const response = await fetch(url, fetchInit);
      // Connection headers received — clear initial connect timer (stream may legitimately run longer)
      cleanup();

      if (!response.ok) {
        handleUnauthorized(response.status);
        const rawErr = await response.text().catch(() => "");
        const parsed = formatErrorPayload(rawErr, response.status, response.statusText);
        throw new ApiError(parsed.message, response.status, parsed.code);
      }

      if (!response.body) {
        throw new ApiError("ReadableStream is not supported on this response.", 502, "stream_unsupported");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      const processLine = (rawLine: string): "done" | "error" | "ok" => {
        const cleanLine = rawLine.trim();
        if (!cleanLine || !cleanLine.startsWith("data:")) return "ok";
        const data = cleanLine.slice(5).trim();
        if (data === "[DONE]") {
          return "done";
        }
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) {
            callbacks.onError(new ApiError(String(parsed.error), 502, "stream_error"));
            return "error";
          }
          if (callbacks.onEvent) {
            callbacks.onEvent(parsed);
          }
          if (typeof parsed.content === "string" && callbacks.onChunk) {
            callbacks.onChunk(parsed.content, parsed);
          }
        } catch {
          // Ignore incomplete/malformed JSON fragments
        }
        return "ok";
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const res = processLine(line);
          if (res === "done") {
            callbacks.onDone();
            return;
          }
          if (res === "error") {
            return;
          }
        }
      }

      if (buffer.trim()) {
        const res = processLine(buffer);
        if (res === "error") return;
      }

      callbacks.onDone();
    } catch (err: any) {
      cleanup();
      if (err?.name === "AbortError" && !didTimeout()) {
        callbacks.onDone();
        return;
      }
      callbacks.onError(normalizeNetworkError(err, endpoint, didTimeout()));
    }
  },
};
