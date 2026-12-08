"use client";

import React, { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import { MessageSquare, X, Send, Square, RotateCcw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export default function OrionAssistant() {
  const { user, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [streamingContent, setStreamingContent] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingContent]);

  if (!isAuthenticated || !user || pathname?.startsWith("/auth") || pathname === "/dashboard/chat" || pathname === "/dashboard/coding") {
    return null;
  }

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (streamingContent.trim()) {
      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: "assistant", content: streamingContent },
      ]);
      setStreamingContent("");
    }
    setIsStreaming(false);
  };

  const handleSend = async (e?: React.FormEvent, customText?: string) => {
    if (e) e.preventDefault();
    const text = (customText ?? input).trim();
    if (!text || isStreaming) return;

    const userMsg: AssistantMessage = { id: `u_${Date.now()}`, role: "user", content: text };
    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput("");
    setIsStreaming(true);
    setStreamingContent("");

    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = "";

    await api.streamSSE("/api/chat/assistant/stream", {
      message: text,
      context_page: pathname || "/dashboard",
      context_hints: { tier: user.tier },
    }, {
      signal: controller.signal,
      onChunk: (chunk) => {
        accumulated += chunk;
        setStreamingContent(accumulated);
      },
      onDone: () => {
        if (accumulated.trim()) {
          setMessages((prev) => [
            ...prev,
            { id: `a_${Date.now()}`, role: "assistant", content: accumulated },
          ]);
        }
        setStreamingContent("");
        setIsStreaming(false);
        abortRef.current = null;
      },
      onError: (err) => {
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: "assistant", content: `Error: ${err.message}` },
        ]);
        setStreamingContent("");
        setIsStreaming(false);
        abortRef.current = null;
      },
    });
  };

  return (
    <div className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-40">
      {isOpen ? (
        <div className="w-[calc(100vw-1.5rem)] sm:w-[400px] max-w-[400px] h-[min(75dvh,500px)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl flex flex-col overflow-hidden">
          <div className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-semibold text-[var(--text-primary)]">Quick Assistant</span>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  onClick={() => setMessages([])}
                  title="Clear quick chat"
                  className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close quick assistant"
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-sm">
            {messages.length === 0 && !streamingContent && (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Ask a quick question while working in <span className="font-mono text-[var(--text-primary)]">{pathname}</span>.
                </p>
                <div className="space-y-1.5 text-left">
                  {[
                    "Explain the current page workflow",
                    "Write a Python pytest unit test template",
                  ].map((q) => (
                    <button
                      key={q}
                      onClick={() => handleSend(undefined, q)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    m.role === "user"
                      ? "bg-blue-600 text-white"
                      : "bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] orion-markdown"
                  }`}
                >
                  {m.role === "user" ? m.content : <ReactMarkdown>{m.content}</ReactMarkdown>}
                </div>
              </div>
            ))}

            {streamingContent && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] orion-markdown">
                  <ReactMarkdown>{streamingContent}</ReactMarkdown>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form onSubmit={handleSend} className="p-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Orion..."
              disabled={isStreaming}
              className="flex-1 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-blue-500"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="p-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white"
                title="Stop generation"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="p-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40"
                title="Send"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}
          </form>
        </div>
      ) : (
        <button
          onClick={() => setIsOpen(true)}
          aria-label="Open Quick Assistant"
          className="flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shadow-lg transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          <span className="hidden sm:inline">Ask Orion</span>
        </button>
      )}
    </div>
  );
}
