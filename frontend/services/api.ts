const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface SSEEventCallbacks {
  onChunk?: (text: string, raw?: Record<string, unknown>) => void;
  onEvent?: (data: Record<string, unknown>) => void;
  onDone: () => void;
  onError: (error: Error) => void;
  signal?: AbortSignal;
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

  const fetchOptions: RequestInit = {
    method: options.method || "GET",
    headers,
    signal: options.signal,
  };

  if (options.body !== undefined) {
    fetchOptions.body = options.body instanceof FormData ? options.body : JSON.stringify(options.body);
  }

  const response = await fetch(url, fetchOptions);

  if (!response.ok) {
    handleUnauthorized(response.status);
    let errorMessage = `Request failed (${response.status})`;
    try {
      const errorData = await response.json();
      if (typeof errorData.detail === "string") {
        errorMessage = errorData.detail;
      } else if (Array.isArray(errorData.detail)) {
        errorMessage = errorData.detail.map((d: any) => d.msg || String(d)).join("; ");
      }
    } catch {
      errorMessage = response.statusText || errorMessage;
    }
    throw new Error(errorMessage);
  }

  if (response.status === 204) {
    return null as T;
  }

  return response.json();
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

    try {
      const fetchInit: RequestInit = {
        method,
        headers,
        signal: callbacks.signal,
      };
      if (method === "POST" && body !== undefined) {
        fetchInit.body = JSON.stringify(body);
      }
      const response = await fetch(url, fetchInit);

      if (!response.ok) {
        handleUnauthorized(response.status);
        let errorMsg = `Stream error (${response.status})`;
        try {
          const err = await response.json();
          errorMsg = err.detail || errorMsg;
        } catch {
          errorMsg = response.statusText || errorMsg;
        }
        throw new Error(errorMsg);
      }

      if (!response.body) {
        throw new Error("ReadableStream is not supported on this response.");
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
            callbacks.onError(new Error(String(parsed.error)));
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
      if (err?.name === "AbortError") {
        callbacks.onDone();
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    }
  },
};
