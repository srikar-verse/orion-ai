"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "../services/api";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider?: string;
}

// ─── Quick‑action chips per page ─────────────────────────────────────────────

const PAGE_CHIPS: Record<string, string[]> = {
  "/dashboard":           ["Explain my analytics", "What do these metrics mean?", "How do I upgrade?"],
  "/dashboard/chat":      ["Start a new conversation", "Summarise my last chat", "What models are available?"],
  "/dashboard/coding":    ["Explain this code", "How do I refactor this?", "Debug my function", "Generate a unit test"],
  "/dashboard/files":     ["Summarise my document", "Extract key points", "What file types are supported?"],
  "/dashboard/workspace": ["Write a business report", "Draft a professional email", "Generate a resume"],
  "/dashboard/settings":  ["How do I change my password?", "What does Pro include?", "Help with billing"],
  "/dashboard/upgrade":   ["What's included in Pro?", "How does billing work?", "Cancel my subscription"],
};

const DEFAULT_CHIPS = ["What can you do?", "Explain this page", "Help me get started"];

// ─── Markdown-lite renderer ──────────────────────────────────────────────────

function renderMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g,     "<em>$1</em>")
    .replace(/`(.+?)`/g,       "<code>$1</code>")
    .replace(/^### (.+)$/gm,   "<h3>$1</h3>")
    .replace(/^## (.+)$/gm,    "<h2>$1</h2>")
    .replace(/^# (.+)$/gm,     "<h1>$1</h1>")
    .replace(/^[-*] (.+)$/gm,  "<li>$1</li>")
    .replace(/\n\n/g,          "<br/><br/>")
    .replace(/\n/g,            "<br/>");
}

// ─── TypingDots ──────────────────────────────────────────────────────────────

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-[3px]">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-violet-400 inline-block"
          style={{ animation: `orion-bounce 1.2s ${i * 0.2}s ease-in-out infinite` }}
        />
      ))}
    </span>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function OrionAssistant() {
  const pathname = usePathname();

  const [open,        setOpen]        = useState(false);
  const [messages,    setMessages]    = useState<Message[]>([]);
  const [input,       setInput]       = useState("");
  const [streaming,   setStreaming]   = useState(false);
  const [hasGreeted,  setHasGreeted]  = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef       = useRef<HTMLInputElement>(null);

  // Auto-scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Focus input when panel opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 300);
      if (!hasGreeted) {
        setHasGreeted(true);
        setMessages([{
          id:      "welcome",
          role:    "assistant",
          content: "👋 **Hello! I'm Orion** — your intelligent AI assistant.\n\nI know which page you're on and can help with code, documents, analytics, and more.\n\nWhat can I do for you?",
        }]);
      }
    }
  }, [open, hasGreeted]);

  const chips = PAGE_CHIPS[pathname] ?? DEFAULT_CHIPS;

  // ── Send message ───────────────────────────────────────────────────────────

  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim() || streaming) return;
    const userMsg: Message = { id: Date.now().toString(), role: "user", content: text };
    setMessages(prev => [...prev, userMsg]);
    setInput("");
    setStreaming(true);

    const assistantId  = (Date.now() + 1).toString();
    const placeholderMsg: Message = { id: assistantId, role: "assistant", content: "" };
    setMessages(prev => [...prev, placeholderMsg]);

    try {
      await api.streamSSE(
        "/api/chat/assistant/stream",
        {
          message:      text,
          context_page: pathname,
          context_hints: {},
        },
        (chunk) => {
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantId ? { ...m, content: m.content + chunk } : m
            )
          );
        },
        () => setStreaming(false),
        (err) => {
          setMessages(prev =>
            prev.map(m =>
              m.id === assistantId
                ? { ...m, content: "⚠️ Something went wrong. Please try again." }
                : m
            )
          );
          setStreaming(false);
        }
      );
    } catch {
      setStreaming(false);
    }
  }, [streaming, pathname]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <>
      {/* ── Keyframes injected once ── */}
      <style>{`
        @keyframes orion-bounce {
          0%, 100% { transform: translateY(0); opacity: 0.4; }
          50%       { transform: translateY(-4px); opacity: 1; }
        }
        @keyframes orion-pulse-ring {
          0%   { transform: scale(1);   opacity: 0.6; }
          100% { transform: scale(1.7); opacity: 0; }
        }
        .orion-prose h1, .orion-prose h2, .orion-prose h3 {
          font-family: 'Outfit', sans-serif;
          font-weight: 700;
          margin: 0.4em 0 0.2em;
          color: #e9d5ff;
        }
        .orion-prose h3 { font-size: 0.82rem; }
        .orion-prose h2 { font-size: 0.9rem; }
        .orion-prose strong { color: #c4b5fd; }
        .orion-prose code {
          background: rgba(139,92,246,0.15);
          border: 1px solid rgba(139,92,246,0.25);
          border-radius: 4px;
          padding: 1px 5px;
          font-family: 'JetBrains Mono', monospace;
          font-size: 0.72rem;
          color: #d8b4fe;
        }
        .orion-prose li { margin: 2px 0; }
        .orion-chip {
          display: inline-block;
          padding: 4px 10px;
          border-radius: 999px;
          font-size: 10px;
          font-weight: 700;
          border: 1px solid rgba(139,92,246,0.25);
          background: rgba(139,92,246,0.08);
          color: #c4b5fd;
          cursor: pointer;
          transition: all 0.2s;
          white-space: nowrap;
        }
        .orion-chip:hover {
          background: rgba(139,92,246,0.2);
          border-color: rgba(139,92,246,0.5);
          color: #ede9fe;
          transform: translateY(-1px);
        }
      `}</style>

      {/* ── Panel ── */}
      <AnimatePresence>
        {open && (
          <motion.div
            id="orion-assistant-panel"
            initial={{ opacity: 0, y: 24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="fixed bottom-24 right-5 z-[9999] w-[360px] max-h-[580px] flex flex-col rounded-2xl overflow-hidden shadow-2xl"
            style={{
              background: "linear-gradient(145deg, rgba(12,9,31,0.97) 0%, rgba(18,13,40,0.97) 100%)",
              border: "1px solid rgba(139,92,246,0.18)",
              backdropFilter: "blur(24px)",
              boxShadow: "0 32px 64px rgba(0,0,0,0.7), 0 0 0 1px rgba(139,92,246,0.08), inset 0 1px 0 rgba(255,255,255,0.04)",
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between px-4 py-3 shrink-0"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.05)", background: "rgba(139,92,246,0.06)" }}
            >
              <div className="flex items-center gap-2.5">
                {/* Orion Avatar */}
                <div className="relative w-8 h-8 shrink-0">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white font-extrabold text-sm font-outfit"
                    style={{
                      background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 60%, #ec4899 100%)",
                      boxShadow: "0 0 14px rgba(139,92,246,0.5)",
                    }}
                  >
                    O
                  </div>
                  {/* Online indicator */}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0c091f]"
                  />
                </div>
                <div className="text-left">
                  <p className="text-[12px] font-bold text-white font-outfit leading-tight">Orion AI</p>
                  <p className="text-[9px] text-violet-400 font-semibold uppercase tracking-wider leading-none">
                    {streaming ? "Thinking..." : "Online · Ready"}
                  </p>
                </div>
              </div>

              {/* Close button */}
              <button
                id="orion-assistant-close"
                onClick={() => setOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/5 transition-all"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div
                      className="w-6 h-6 rounded-full shrink-0 mr-2 flex items-center justify-center text-[10px] font-bold text-white self-end mb-0.5"
                      style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)" }}
                    >O</div>
                  )}

                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[12px] leading-relaxed ${
                      msg.role === "user"
                        ? "text-white rounded-br-sm"
                        : "text-white/85 rounded-bl-sm"
                    }`}
                    style={msg.role === "user"
                      ? { background: "linear-gradient(135deg, #6d28d9, #7c3aed)", boxShadow: "0 4px 12px rgba(109,40,217,0.3)" }
                      : { background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)" }
                    }
                  >
                    {msg.role === "assistant" && msg.content === "" && streaming ? (
                      <TypingDots />
                    ) : msg.role === "assistant" ? (
                      <div
                        className="orion-prose"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }}
                      />
                    ) : (
                      <span>{msg.content}</span>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick-action chips */}
            {messages.length <= 1 && !streaming && (
              <div className="px-4 pb-2 flex gap-1.5 flex-wrap shrink-0">
                {chips.map((chip) => (
                  <button
                    key={chip}
                    className="orion-chip"
                    onClick={() => sendMessage(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Input */}
            <div
              className="px-3 py-3 shrink-0"
              style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}
            >
              <div
                className="flex items-center gap-2 rounded-xl px-3 py-2"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(139,92,246,0.2)" }}
              >
                <input
                  ref={inputRef}
                  id="orion-assistant-input"
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask Orion anything..."
                  disabled={streaming}
                  className="flex-1 bg-transparent text-[12px] text-white placeholder-white/30 outline-none font-medium"
                />
                <button
                  id="orion-assistant-send"
                  onClick={() => sendMessage(input)}
                  disabled={!input.trim() || streaming}
                  className="w-7 h-7 rounded-lg flex items-center justify-center transition-all disabled:opacity-30"
                  style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)", boxShadow: "0 2px 8px rgba(139,92,246,0.3)" }}
                >
                  <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
                  </svg>
                </button>
              </div>
              <p className="text-center text-[9px] text-white/20 mt-1.5 font-semibold">
                Orion AI · Gemini → OpenAI → Local Engine
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Floating Trigger Button ── */}
      <motion.button
        id="orion-assistant-trigger"
        onClick={() => setOpen((v) => !v)}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.93 }}
        className="fixed bottom-5 right-5 z-[9999] w-14 h-14 rounded-full flex items-center justify-center text-white focus:outline-none"
        style={{
          background:   "linear-gradient(135deg, #6d28d9 0%, #7c3aed 50%, #a855f7 100%)",
          boxShadow:    "0 8px 32px rgba(109,40,217,0.55), 0 2px 8px rgba(0,0,0,0.4)",
          border:       "1.5px solid rgba(255,255,255,0.12)",
        }}
        aria-label="Toggle Orion AI Assistant"
      >
        {/* Animated pulse ring */}
        {!open && (
          <span
            className="absolute inset-0 rounded-full"
            style={{
              background: "rgba(139,92,246,0.4)",
              animation:  "orion-pulse-ring 2s ease-out infinite",
            }}
          />
        )}

        <AnimatePresence mode="wait">
          {open ? (
            <motion.svg
              key="close"
              initial={{ rotate: -90, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: 90, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="w-6 h-6"
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </motion.svg>
          ) : (
            <motion.svg
              key="chat"
              initial={{ rotate: 90, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: -90, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="w-6 h-6"
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
            </motion.svg>
          )}
        </AnimatePresence>

        {/* Unread badge — shown when panel is closed */}
        {!open && (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 border-2 border-[#07050f] flex items-center justify-center text-[8px] font-bold text-[#07050f]"
          >
            AI
          </motion.span>
        )}
      </motion.button>
    </>
  );
}
