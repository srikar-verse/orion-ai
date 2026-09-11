const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface RequestOptions {
  method?: string;
  body?: any;
  headers?: Record<string, string>;
}

async function request(endpoint: string, options: RequestOptions = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers = { ...options.headers };

  // Set default content type to JSON if not uploading FormData
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  // Inject token if stored
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("orion_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const fetchOptions: RequestInit = {
    method: options.method || "GET",
    headers,
  };

  if (options.body) {
    fetchOptions.body = options.body instanceof FormData ? options.body : JSON.stringify(options.body);
  }

  const response = await fetch(url, fetchOptions);

  if (!response.ok) {
    let errorMessage = "An error occurred";
    try {
      const errorData = await response.json();
      errorMessage = errorData.detail || errorMessage;
    } catch (e) {
      errorMessage = response.statusText || errorMessage;
    }
    throw new Error(errorMessage);
  }

  // Handle empty responses
  if (response.status === 204) {
    return null;
  }

  return response.json();
}

export const api = {
  get: (endpoint: string, headers?: Record<string, string>) => request(endpoint, { method: "GET", headers }),
  post: (endpoint: string, body: any, headers?: Record<string, string>) => request(endpoint, { method: "POST", body, headers }),
  put: (endpoint: string, body: any, headers?: Record<string, string>) => request(endpoint, { method: "PUT", body, headers }),
  delete: (endpoint: string, headers?: Record<string, string>) => request(endpoint, { method: "DELETE", headers }),
  getBaseUrl: () => API_BASE_URL,

  /**
   * Streams content from an SSE endpoint using fetch and ReadableStream reader.
   * This allows injecting authorization headers.
   */
  async streamSSE(
    endpoint: string,
    body: any,
    onChunk: (text: string) => void,
    onDone: () => void,
    onError: (error: Error) => void
  ) {
    const url = `${API_BASE_URL}${endpoint}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (typeof window !== "undefined") {
      const token = localStorage.getItem("orion_token");
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        let errorMsg = "Failed to open stream";
        try {
          const err = await response.json();
          errorMsg = err.detail || errorMsg;
        } catch (e) {}
        throw new Error(errorMsg);
      }

      if (!response.body) {
        throw new Error("ReadableStream is not supported on this response");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        // Keep the last partial line in the buffer
        buffer = lines.pop() || "";

        for (const line of lines) {
          const cleanLine = line.trim();
          if (!cleanLine) continue;

          if (cleanLine.startsWith("data: ")) {
            const data = cleanLine.substring(6).trim();
            if (data === "[DONE]") {
              onDone();
              return;
            }
            try {
              const parsed = JSON.parse(data);
              if (parsed.content) {
                onChunk(parsed.content);
              } else if (parsed.error) {
                onError(new Error(parsed.error));
                return;
              }
            } catch (e) {
              // Not JSON, or malformed
            }
          }
        }
      }
      onDone();
    } catch (err: any) {
      onError(err);
    }
  }
};
