"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import {
  MessageSquare,
  Plus,
  Trash2,
  Edit3,
  Send,
  Paperclip,
  X,
  Copy,
  Check,
  Search,
  RotateCcw,
  Square,
  Loader2,
  ShieldCheck,
  PanelLeftOpen,
  Database,
} from "lucide-react";
import toast from "react-hot-toast";
import ReactMarkdown from "react-markdown";

interface ChatSession {
  id: number;
  title: string;
  project_id?: number | null;
  updated_at?: string;
}

interface ChatMessage {
  id?: number;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  verification_notes?: string | null;
  created_at?: string;
}

interface UploadedDoc {
  id: number;
  filename: string;
}

function ChatWorkspaceInner() {
  const searchParams = useSearchParams();
  const initialSessionParam = searchParams.get("session");
  const initialPromptParam = searchParams.get("prompt");

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [streamingMessage, setStreamingMessage] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [doubleVerify, setDoubleVerify] = useState(false);
  const [useMemory, setUseMemory] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [attachedDocId, setAttachedDocId] = useState<number | null>(null);
  const [showDocSelector, setShowDocSelector] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const initialPromptHandledRef = useRef(false);

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    if (activeSessionId) {
      loadMessages(activeSessionId);
    } else {
      setMessages([]);
    }
  }, [activeSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingMessage]);

  const loadInitialData = async () => {
    setSessionsLoading(true);
    try {
      const [sessList, docList] = await Promise.all([
        api.get<ChatSession[]>("/api/chat/sessions"),
        api.get<UploadedDoc[]>("/api/documents").catch(() => []),
      ]);
      setSessions(sessList);
      setDocuments(docList);

      const paramId = initialSessionParam ? Number(initialSessionParam) : null;
      if (paramId && sessList.some((s) => s.id === paramId)) {
        setActiveSessionId(paramId);
      } else if (sessList.length > 0) {
        setActiveSessionId(sessList[0].id);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load conversations");
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    if (
      !sessionsLoading &&
      initialPromptParam &&
      activeSessionId &&
      !initialPromptHandledRef.current
    ) {
      initialPromptHandledRef.current = true;
      sendMessage(initialPromptParam, activeSessionId, false);
    }
  }, [sessionsLoading, initialPromptParam, activeSessionId]);

  const loadMessages = async (sessionId: number) => {
    setMessagesLoading(true);
    setLastError(null);
    try {
      const data = await api.get<ChatMessage[]>(`/api/chat/sessions/${sessionId}/messages`);
      setMessages(data);
    } catch (err: any) {
      toast.error(err.message || "Failed to load messages");
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleCreateSession = async (): Promise<ChatSession | null> => {
    try {
      const newSession = await api.post<ChatSession>("/api/chat/sessions", {
        title: "New Conversation",
      });
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
      setMobileDrawerOpen(false);
      return newSession;
    } catch (err: any) {
      toast.error(err.message || "Failed to create conversation");
      return null;
    }
  };

  const handleDeleteSession = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Delete this conversation permanently?")) return;
    try {
      await api.delete(`/api/chat/sessions/${id}`);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        setActiveSessionId(remaining.length > 0 ? remaining[0].id : null);
      }
      toast.success("Conversation deleted");
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  };

  const handleRenameSession = async (id: number) => {
    const trimmed = editTitle.trim();
    setEditingSessionId(null);
    if (!trimmed) return;
    try {
      const updated = await api.put<ChatSession>(`/api/chat/sessions/${id}`, { title: trimmed });
      setSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
      toast.success("Renamed");
    } catch (err: any) {
      toast.error(err.message || "Rename failed");
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsGenerating(false);
  };

  const sendMessage = async (textToSend: string, targetSessionId?: number, isRetry = false) => {
    const clean = textToSend.trim();
    if (!clean || isGenerating) return;

    let sessionId = targetSessionId ?? activeSessionId;
    if (!sessionId) {
      const created = await handleCreateSession();
      if (!created) return;
      sessionId = created.id;
    }

    setLastError(null);
    if (!isRetry) {
      setMessages((prev) => [...prev, { role: "user", content: clean }]);
      setInput("");
    } else {
      // Remove trailing assistant message on UI when retrying
      setMessages((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].role === "assistant") {
          return prev.slice(0, -1);
        }
        return prev;
      });
    }

    setIsGenerating(true);
    setStreamingMessage("");

    const controller = new AbortController();
    abortRef.current = controller;

    const queryParams = new URLSearchParams();
    if (attachedDocId) queryParams.set("doc_id", String(attachedDocId));
    if (isRetry) queryParams.set("retry", "true");
    const qs = queryParams.toString() ? `?${queryParams.toString()}` : "";

    let accumulated = "";

    await api.streamSSE(
      `/api/chat/sessions/${sessionId}/stream${qs}`,
      {
        content: clean,
        double_verify: doubleVerify,
        use_memory: useMemory,
      },
      {
        signal: controller.signal,
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamingMessage(accumulated);
        },
        onDone: async () => {
          setStreamingMessage("");
          setIsGenerating(false);
          abortRef.current = null;
          // Refresh messages & sessions list so persisted DB state & auto-titles appear accurately
          await Promise.all([
            loadMessages(sessionId!),
            api.get<ChatSession[]>("/api/chat/sessions").then(setSessions).catch(() => {}),
          ]);
        },
        onError: (err) => {
          setStreamingMessage("");
          setIsGenerating(false);
          abortRef.current = null;
          setLastError(err.message);
          toast.error(err.message);
        },
      }
    );
  };

  const handleRetryLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) {
      sendMessage(lastUser.content, activeSessionId || undefined, true);
    }
  };

  const handleCopyCode = (code: string, key: string) => {
    navigator.clipboard.writeText(code);
    setCopiedKey(key);
    toast.success("Copied");
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const parseVerification = (raw?: string | null) => {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const attachedDoc = documents.find((d) => d.id === attachedDocId);

  const renderMarkdownBody = (content: string, msgKey: string) => (
    <div className="orion-markdown text-sm leading-relaxed">
      <ReactMarkdown
        components={{
          code({ inline, className, children, ...props }: any) {
            const match = /language-(\w+)/.exec(className || "");
            const codeText = String(children).replace(/\n$/, "");
            if (!inline) {
              const copyId = `${msgKey}_${codeText.slice(0, 20)}`;
              return (
                <div className="my-2.5 rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[#0b0e14]">
                  <div className="flex items-center justify-between px-3 py-1.5 bg-[#161b22] border-b border-[var(--border-subtle)] text-[11px] font-mono text-[#8b949e]">
                    <span>{match ? match[1] : "code"}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(codeText, copyId)}
                      className="flex items-center gap-1 hover:text-white"
                    >
                      {copiedKey === copyId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === copyId ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="p-3 overflow-x-auto text-xs font-mono text-[#e6edf3]">
                    <code {...props}>{codeText}</code>
                  </pre>
                </div>
              );
            }
            return (
              <code className="px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono text-blue-300" {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[var(--bg-surface)]">
      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
        <button
          onClick={handleCreateSession}
          className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Conversation</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter threads..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-xs orion-input"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {sessionsLoading ? (
          <div className="p-4 text-center text-xs text-[var(--text-muted)]">Loading...</div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-4 text-center text-xs text-[var(--text-muted)]">No conversations found</div>
        ) : (
          filteredSessions.map((s) => (
            <div
              key={s.id}
              onClick={() => {
                setActiveSessionId(s.id);
                setMobileDrawerOpen(false);
              }}
              className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-xs transition-colors ${
                activeSessionId === s.id
                  ? "bg-blue-600/15 text-[var(--text-primary)] border border-blue-500/25"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] border border-transparent"
              }`}
            >
              {editingSessionId === s.id ? (
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  onBlur={() => handleRenameSession(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleRenameSession(s.id);
                    if (e.key === "Escape") setEditingSessionId(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="flex-1 bg-[var(--bg-canvas)] border border-blue-500 rounded px-1.5 py-0.5 text-xs text-[var(--text-primary)] focus:outline-none"
                  autoFocus
                />
              ) : (
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">{s.title}</span>
                </div>
              )}

              <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingSessionId(s.id);
                    setEditTitle(s.title);
                  }}
                  aria-label="Rename conversation"
                  className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(s.id, e)}
                  aria-label="Delete conversation"
                  className="p-1 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-3.25rem)] overflow-hidden">
      {/* Desktop Thread Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[var(--border-subtle)]">
        {SidebarContent}
      </aside>

      {/* Mobile Thread Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileDrawerOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full border-r border-[var(--border-subtle)] z-10">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--bg-canvas)]">
        {/* Chat Toolbar */}
        <div className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              aria-label="Open conversations"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-semibold truncate text-[var(--text-primary)]">
              {sessions.find((s) => s.id === activeSessionId)?.title || "AI Chat"}
            </h1>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setUseMemory((v) => !v)}
              title="Include saved project/user memories in chat context"
              className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-colors ${
                useMemory
                  ? "bg-blue-600/15 border-blue-500/30 text-blue-400"
                  : "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]"
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Memory</span>
            </button>

            <button
              type="button"
              onClick={() => setDoubleVerify((v) => !v)}
              title="Enable Double-Engine Verification with independent second model"
              className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-colors ${
                doubleVerify
                  ? "bg-emerald-600/15 border-emerald-500/30 text-emerald-400"
                  : "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Verify</span>
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {messagesLoading ? (
            <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
              <span>Loading conversation...</span>
            </div>
          ) : messages.length === 0 && !streamingMessage ? (
            <div className="max-w-xl mx-auto py-16 text-center space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center mx-auto text-blue-400">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Start a conversation</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Ask architecture questions, analyze attached documents, or troubleshoot code.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left pt-2">
                {[
                  "Design a FastAPI + PostgreSQL pagination pattern",
                  "Review JWT authentication best practices",
                  "Write pytest tests for an async Python service",
                  "Explain Python asyncio event loop pitfalls",
                ].map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    onClick={() => sendMessage(promptText)}
                    className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] transition-colors"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((msg, idx) => {
                const ver = parseVerification(msg.verification_notes);
                return (
                  <div
                    key={msg.id || idx}
                    className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] rounded-xl px-4 py-3 ${
                        msg.role === "user"
                          ? "bg-blue-600 text-white text-sm"
                          : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] w-full"
                      }`}
                    >
                      {msg.role === "user" ? (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      ) : (
                        <>
                          {renderMarkdownBody(msg.content, `m_${idx}`)}
                          <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                            <div className="flex items-center gap-2">
                              {msg.provider && <span>Provider: {msg.provider}</span>}
                              {ver && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border ${
                                    ver.verified
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                      : "border-amber-500/30 bg-amber-500/10 text-amber-400"
                                  }`}
                                >
                                  {ver.verified ? `Verified (${ver.secondary_provider})` : "Single-engine only"}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(msg.content, `full_${idx}`)}
                              className="hover:text-[var(--text-primary)] flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </button>
                          </div>
                          {ver?.notes && (
                            <div className="mt-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                              <strong className="text-[var(--text-primary)]">Verification Note:</strong> {ver.notes}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {streamingMessage && (
                <div className="flex justify-start">
                  <div className="w-full max-w-[90%] sm:max-w-[82%] rounded-xl px-4 py-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    {renderMarkdownBody(streamingMessage, "stream")}
                  </div>
                </div>
              )}

              {lastError && !isGenerating && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-between text-xs text-rose-300">
                  <span>{lastError}</span>
                  <button
                    type="button"
                    onClick={handleRetryLast}
                    className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {!isGenerating && !lastError && messages.some((m) => m.role === "assistant") && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleRetryLast}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Regenerate last response</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Composer */}
        <div className="p-3 sm:p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
          <div className="max-w-3xl mx-auto space-y-2">
            {attachedDoc && (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs">
                <Paperclip className="w-3 h-3 text-blue-400" />
                <span className="truncate max-w-[240px]">{attachedDoc.filename}</span>
                <button type="button" onClick={() => setAttachedDocId(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <div className="relative flex items-end gap-2 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus-within:border-blue-500 rounded-xl p-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowDocSelector((v) => !v)}
                  title="Attach knowledge document"
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                {showDocSelector && (
                  <div className="absolute bottom-11 left-0 w-64 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-2 z-20 text-xs">
                    <div className="font-medium text-[var(--text-secondary)] px-2 py-1">Attach Uploaded Document</div>
                    {documents.length === 0 ? (
                      <div className="px-2 py-3 text-[var(--text-muted)]">No uploaded documents yet.</div>
                    ) : (
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {documents.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              setAttachedDocId(d.id);
                              setShowDocSelector(false);
                            }}
                            className="w-full text-left px-2 py-1.5 rounded hover:bg-[var(--bg-hover)] truncate"
                          >
                            {d.filename}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage(input);
                  }
                }}
                placeholder="Message Orion AI... (Enter to send, Shift+Enter for new line)"
                disabled={isGenerating}
                className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none resize-none max-h-36 py-1.5"
              />

              {isGenerating ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="p-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white shrink-0"
                  title="Stop generation"
                >
                  <Square className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage(input)}
                  disabled={!input.trim()}
                  className="p-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white shrink-0 disabled:opacity-40"
                  title="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[var(--text-muted)]">Loading chat...</div>}>
      <ChatWorkspaceInner />
    </Suspense>
  );
}
