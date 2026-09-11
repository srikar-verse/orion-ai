"use client";

import React, { useState, useEffect, useRef } from "react";
import { api } from "../../../services/api";
import { 
  MessageSquare, 
  Plus, 
  Trash2, 
  Edit3, 
  Send, 
  Bot, 
  User as UserIcon, 
  Paperclip, 
  X, 
  Copy, 
  Check, 
  Search,
  RotateCcw,
  Square,
  Clock,
  Loader2,
  Sparkles,
  ArrowUp
} from "lucide-react";
import toast from "react-hot-toast";
import ReactMarkdown from "react-markdown";
import { motion, AnimatePresence } from "framer-motion";

interface ChatSession {
  id: number;
  title: string;
}

interface ChatMessage {
  id?: number;
  role: "user" | "assistant";
  content: string;
  created_at?: string;
}

interface UploadedDoc {
  id: number;
  filename: string;
}

export default function ChatPage() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  
  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  
  const [streamingMessage, setStreamingMessage] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  
  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [attachedDocId, setAttachedDocId] = useState<number | null>(null);
  const [showDocSelector, setShowDocSelector] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<boolean>(false);

  const [copiedCodeMap, setCopiedCodeMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    loadSessions();
    loadDocuments();
  }, []);

  useEffect(() => {
    if (activeSessionId) {
      loadMessages(activeSessionId);
    } else {
      setMessages([]);
    }
  }, [activeSessionId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamingMessage]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const loadSessions = async () => {
    try {
      const data = await api.get("/api/chat/sessions");
      setSessions(data);
      if (data.length > 0 && !activeSessionId) {
        setActiveSessionId(data[0].id);
      }
    } catch (err: any) {
      toast.error("Failed to load conversation history");
    } finally {
      setSessionsLoading(false);
    }
  };

  const loadDocuments = async () => {
    try {
      const data = await api.get("/api/documents");
      setDocuments(data);
    } catch (err) {}
  };

  const loadMessages = async (sessionId: number) => {
    setMessagesLoading(true);
    try {
      const data = await api.get(`/api/chat/sessions/${sessionId}/messages`);
      setMessages(data);
    } catch (err: any) {
      toast.error("Failed to load message history");
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleCreateSession = async () => {
    const defaultTitle = `Thread #${sessions.length + 1}`;
    try {
      const newSession = await api.post("/api/chat/sessions", { title: defaultTitle });
      setSessions([newSession, ...sessions]);
      setActiveSessionId(newSession.id);
    } catch (err: any) {
      toast.error("Could not create thread");
    }
  };

  const handleDeleteSession = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this conversation?")) return;
    
    try {
      await api.delete(`/api/chat/sessions/${id}`);
      setSessions(sessions.filter((s) => s.id !== id));
      if (activeSessionId === id) {
        const remaining = sessions.filter((s) => s.id !== id);
        setActiveSessionId(remaining.length > 0 ? remaining[0].id : null);
      }
      toast.success("Thread deleted");
    } catch (err) {
      toast.error("Failed to delete thread");
    }
  };

  const handleClearCurrentSession = async () => {
    if (!activeSessionId) return;
    if (!confirm("Clear all messages in this conversation?")) return;
    try {
      await api.delete(`/api/chat/sessions/${activeSessionId}`);
      const curr = sessions.find(s => s.id === activeSessionId);
      const newS = await api.post("/api/chat/sessions", { title: curr?.title || "New Conversation" });
      setSessions(sessions.map(s => s.id === activeSessionId ? newS : s));
      setActiveSessionId(newS.id);
      setMessages([]);
      toast.success("Conversation cleared");
    } catch (err) {
      toast.error("Failed to clear messages");
    }
  };

  const startEditing = (id: number, title: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingSessionId(id);
    setEditTitle(title);
  };

  const handleRenameSession = async (id: number) => {
    if (!editTitle.trim()) return;
    try {
      const updated = await api.put(`/api/chat/sessions/${id}`, { title: editTitle });
      setSessions(sessions.map((s) => (s.id === id ? updated : s)));
      setEditingSessionId(null);
    } catch (err) {
      toast.error("Failed to rename conversation");
    }
  };

  const handleSendMessage = async (e?: React.FormEvent, customPrompt?: string) => {
    if (e) e.preventDefault();
    const promptText = (customPrompt || input).trim();
    if (!promptText || isGenerating) return;

    let targetSessionId = activeSessionId;

    if (!targetSessionId) {
      try {
        const newSession = await api.post("/api/chat/sessions", { title: promptText.slice(0, 30) });
        setSessions([newSession, ...sessions]);
        targetSessionId = newSession.id;
        setActiveSessionId(newSession.id);
      } catch (err) {
        toast.error("Please create a chat thread first");
        return;
      }
    }

    if (!customPrompt) setInput("");
    
    const tempUserMsg: ChatMessage = { 
      role: "user", 
      content: promptText, 
      created_at: new Date().toISOString() 
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setIsGenerating(true);
    setStreamingMessage("");
    abortControllerRef.current = false;

    let endpoint = `/api/chat/sessions/${targetSessionId}/stream`;
    if (attachedDocId) {
      endpoint += `?doc_id=${attachedDocId}`;
    }

    try {
      await api.streamSSE(
        endpoint,
        { content: promptText },
        (chunk) => {
          if (!abortControllerRef.current) {
            setStreamingMessage((prev) => prev + chunk);
          }
        },
        () => {
          if (targetSessionId) loadMessages(targetSessionId);
          setIsGenerating(false);
          setStreamingMessage("");
          setAttachedDocId(null);
        },
        (error) => {
          toast.error(error.message || "Streaming interrupted");
          setIsGenerating(false);
          setStreamingMessage("");
        }
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to send message");
      setIsGenerating(false);
    }
  };

  const handleStopGeneration = () => {
    abortControllerRef.current = true;
    setIsGenerating(false);
  };

  const handleRegenerate = () => {
    const lastUserMessage = [...messages].reverse().find(m => m.role === "user");
    if (lastUserMessage) {
      handleSendMessage(undefined, lastUserMessage.content);
    }
  };

  const copyCodeToClipboard = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCodeMap((prev) => ({ ...prev, [code]: true }));
    toast.success("Copied to clipboard");
    setTimeout(() => {
      setCopiedCodeMap((prev) => ({ ...prev, [code]: false }));
    }, 2000);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(e);
    }
  };

  const filteredSessions = sessions.filter((s) => 
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="h-[calc(100vh-8rem)] flex gap-5 relative overflow-hidden text-left font-sans">
      
      {/* Left Sidebar Threads (ChatGPT style) */}
      <aside className="w-64 shrink-0 bg-[#171717] border border-[#2A2A2A] rounded-xl flex flex-col overflow-hidden h-full hidden lg:flex">
        
        {/* Top Action */}
        <div className="p-4 border-b border-[#2A2A2A] space-y-3">
          <button 
            onClick={handleCreateSession}
            className="w-full flex items-center justify-between px-3.5 py-2.5 bg-[#262626] hover:bg-[#333333] text-[#F5F5F5] font-medium text-sm rounded-lg transition-colors border border-[#333333]"
          >
            <span className="flex items-center gap-2.5">
              <Plus className="w-4.5 h-4.5 stroke-[1.75]" /> New chat
            </span>
          </button>

          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#737373]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#0F0F0F] border border-[#2A2A2A] focus:border-[#404040] text-[#F5F5F5] rounded-lg py-2 pl-9 pr-3 text-sm outline-none transition-colors"
              placeholder="Search chats..."
            />
          </div>
        </div>

        {/* Thread History */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {sessionsLoading ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-8 bg-[#212121] rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="text-center py-6 text-[11px] text-[#737373]">
              No chats found
            </div>
          ) : (
            filteredSessions.map((session) => {
              const isActive = activeSessionId === session.id;
              const isEditing = editingSessionId === session.id;
              
              return (
                <div
                  key={session.id}
                  onClick={() => !isEditing && setActiveSessionId(session.id)}
                  className={`group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer transition-colors ${
                    isActive 
                      ? "bg-[#262626] text-[#F5F5F5] font-medium" 
                      : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <MessageSquare className="w-4 h-4 shrink-0 stroke-[1.75]" />
                    {isEditing ? (
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => handleRenameSession(session.id)}
                        onKeyDown={(e) => e.key === "Enter" && handleRenameSession(session.id)}
                        autoFocus
                        className="bg-transparent border border-[#555555] outline-none text-xs text-white px-1 rounded flex-1"
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <span className="text-sm truncate leading-none">{session.title}</span>
                    )}
                  </div>
                  
                  {!isEditing && (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => startEditing(session.id, session.title, e)}
                        className="p-1 rounded hover:bg-[#333333] text-[#737373] hover:text-white"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => handleDeleteSession(session.id, e)}
                        className="p-1 rounded hover:bg-[#333333] text-[#737373] hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Centered Chat Container (ChatGPT visual layout) */}
      <div className="flex-1 bg-[#171717] border border-[#2A2A2A] rounded-xl flex flex-col overflow-hidden h-full">
        
        {/* Header Bar */}
        <div className="px-5 py-3 border-b border-[#2A2A2A] bg-[#171717] flex items-center justify-between">
          <span className="text-sm font-semibold text-[#F5F5F5] font-sans">
            {sessions.find(s => s.id === activeSessionId)?.title || "ORION AI"}
          </span>

          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <button
                onClick={handleRegenerate}
                disabled={isGenerating}
                className="flex items-center gap-2 text-sm text-[#A3A3A3] hover:text-white px-3 py-1.5 rounded-md hover:bg-[#262626] transition-colors disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Regenerate
              </button>
            )}
            
            {messages.length > 0 && (
              <button
                onClick={handleClearCurrentSession}
                className="flex items-center gap-2 text-sm text-[#737373] hover:text-rose-400 px-3 py-1.5 rounded-md hover:bg-[#262626] transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Clear
              </button>
            )}
          </div>
        </div>

        {/* Message Stream Area */}
        <div className="flex-1 overflow-y-auto p-5 md:p-8">
          <div className="max-w-[850px] mx-auto space-y-7">
            {messagesLoading && messages.length === 0 ? (
              <div className="h-64 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-[#737373] animate-spin" />
              </div>
            ) : messages.length === 0 && !streamingMessage ? (
              <div className="py-20 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-4">
                <div className="w-10 h-10 rounded-xl bg-[#262626] border border-[#333333] flex items-center justify-center text-[#F5F5F5]">
                  <Bot className="w-5 h-5 stroke-[1.75]" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-[#F5F5F5]">What can I help with today?</h3>
                  <p className="text-sm text-[#A3A3A3] mt-2">
                    Ask questions, refactor functions, debug stack traces, or generate code.
                  </p>
                </div>
                
                <div className="grid grid-cols-1 gap-2 w-full pt-4">
                  <button
                    onClick={() => handleSendMessage(undefined, "How does ORION AI orchestrate multi-agent tasks?")}
                    className="bg-[#212121] hover:bg-[#2A2A2A] border border-[#2A2A2A] text-left p-4 rounded-xl text-sm text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors"
                  >
                    "How does ORION AI orchestrate multi-agent tasks?"
                  </button>
                  <button
                    onClick={() => handleSendMessage(undefined, "Write a clean FastAPI streaming SSE endpoint in Python")}
                    className="bg-[#212121] hover:bg-[#2A2A2A] border border-[#2A2A2A] text-left p-4 rounded-xl text-sm text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors"
                  >
                    "Write a clean FastAPI streaming SSE endpoint in Python..."
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-7">
                {messages.map((msg, index) => (
                  <div 
                    key={index}
                    className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                  >
                    {/* User message: clean dark rounded pill */}
                    {msg.role === "user" ? (
                      <div className="bg-[#262626] text-[#F5F5F5] px-5 py-3 rounded-2xl max-w-[85%] text-[15px] leading-relaxed border border-[#333333]">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    ) : (
                      /* AI response: natural markdown flow on dark page */
                      <div className="w-full text-left space-y-2">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-[#A3A3A3] mb-2">
                          <Bot className="w-4.5 h-4.5 text-[#F5F5F5]" /> ORION
                        </div>
                        <div className="prose dark:prose-invert max-w-none text-[#F5F5F5]">
                          <ReactMarkdown
                            components={{
                              code({ node, className, children, ...props }) {
                                const match = /language-(\w+)/.exec(className || "");
                                const codeContent = String(children).replace(/\n$/, "");
                                const isCopied = copiedCodeMap[codeContent];
                                
                                if (match) {
                                  return (
                                    <div className="my-3 border border-[#2A2A2A] rounded-xl overflow-hidden bg-[#141414] font-mono text-xs">
                                      <div className="flex justify-between items-center px-3.5 py-1.5 bg-[#1C1C1C] border-b border-[#2A2A2A] text-[#737373]">
                                        <span className="uppercase text-[10px] font-mono font-semibold">{match[1]}</span>
                                        <button 
                                          onClick={() => copyCodeToClipboard(codeContent)} 
                                          className="flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-white transition-colors"
                                        >
                                          {isCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                          {isCopied ? "Copied" : "Copy"}
                                        </button>
                                      </div>
                                      <pre className="p-3.5 overflow-x-auto text-[#E5E5E5] leading-relaxed font-jetbrains">
                                        <code>{codeContent}</code>
                                      </pre>
                                    </div>
                                  );
                                }
                                return (
                                  <code className="bg-white/10 px-1.5 py-0.5 rounded text-xs font-jetbrains" {...props}>
                                    {children}
                                  </code>
                                );
                              }
                            }}
                          >
                            {msg.content}
                          </ReactMarkdown>
                        </div>
                        
                        <div className="flex items-center gap-3 pt-2 text-xs text-[#737373]">
                          <button 
                            onClick={() => copyCodeToClipboard(msg.content)}
                            className="hover:text-[#F5F5F5] transition-colors flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> Copy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {/* Streaming Response */}
                {streamingMessage && (
                  <div className="w-full text-left space-y-2">
                    <div className="flex items-center gap-2.5 text-sm font-semibold text-[#A3A3A3] mb-2">
                      <Bot className="w-4.5 h-4.5 text-[#F5F5F5] animate-pulse" /> ORION
                    </div>
                    <div className="prose dark:prose-invert max-w-none text-[#F5F5F5]">
                      <ReactMarkdown>{streamingMessage}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Bottom Input Area (ChatGPT Style) */}
        <div className="p-4 bg-[#171717] border-t border-[#2A2A2A]">
          <div className="max-w-[850px] mx-auto space-y-2">
            
            {attachedDocId && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#262626] border border-[#333333] text-xs text-[#A3A3A3]">
                <Paperclip className="w-3.5 h-3.5" />
                <span className="truncate max-w-[150px]">{documents.find(d => d.id === attachedDocId)?.filename || "File"}</span>
                <button onClick={() => setAttachedDocId(null)} className="hover:text-white p-0.5">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <form 
              onSubmit={(e) => handleSendMessage(e)} 
              className="relative bg-[#212121] border border-[#2A2A2A] rounded-2xl p-3 focus-within:border-[#404040] transition-colors flex flex-col gap-2"
            >
              <textarea
                ref={inputRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                className="w-full bg-transparent outline-none text-[15px] text-[#F5F5F5] placeholder-[#737373] resize-none leading-relaxed"
                placeholder="Message ORION..."
              />

              <div className="flex items-center justify-between pt-1 border-t border-[#2A2A2A]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDocSelector(!showDocSelector)}
                    className="p-1.5 text-[#737373] hover:text-[#F5F5F5] hover:bg-[#262626] rounded-lg transition-colors"
                    title="Attach File Context"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <AnimatePresence>
                    {showDocSelector && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setShowDocSelector(false)} />
                        <motion.div 
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 6 }}
                          className="absolute bottom-12 left-0 w-60 bg-[#1C1C1C] border border-[#2A2A2A] rounded-xl shadow-xl py-2 z-20 text-xs"
                        >
                          <div className="px-3 py-1 border-b border-[#2A2A2A] text-[10px] font-semibold text-[#737373] uppercase">
                            Attach Reference Context
                          </div>
                          <div className="max-h-40 overflow-y-auto py-1">
                            {documents.length === 0 ? (
                              <div className="px-3 py-2 text-[11px] text-[#737373]">No files indexed yet.</div>
                            ) : (
                              documents.map((doc) => (
                                <button
                                  key={doc.id}
                                  type="button"
                                  onClick={() => {
                                    setAttachedDocId(doc.id);
                                    setShowDocSelector(false);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-[#A3A3A3] hover:text-white hover:bg-[#262626] truncate block"
                                >
                                  {doc.filename}
                                </button>
                              ))
                            )}
                          </div>
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                {isGenerating ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="p-2 bg-[#F5F5F5] text-black rounded-xl hover:bg-white transition-colors"
                    title="Stop Generation"
                  >
                    <Square className="w-3.5 h-3.5 fill-black" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="p-2 bg-[#F5F5F5] text-black rounded-xl hover:bg-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                    title="Send Message"
                  >
                    <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </form>

            <div className="text-center text-xs text-[#737373] mt-1">
              ORION AI may produce inaccurate info about code or projects.
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
