"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  Sparkles,
  Send,
  Square,
  RotateCcw,
  Trash2,
  Copy,
  Check,
  ShieldCheck,
  FilePlus2,
  GitPullRequest,
  CornerDownLeft,
  AlertCircle,
  Loader2,
  Code2,
} from "lucide-react";
import toast from "react-hot-toast";
import { api } from "../../services/api";
import { EditorProblem, EditorSelection } from "./MonacoCodeEditor";

export interface IdeChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  ideContext?: {
    scope?: string;
    active_file?: string;
    used_selection?: boolean;
    files_included?: string[];
  };
  verification?: {
    verified?: boolean;
    secondary_provider?: string;
    notes?: string;
  };
  error?: string;
}

export interface IdeAiChatPanelHandle {
  sendPrompt: (promptText: string, mode?: string) => void;
}

interface IdeAiChatPanelProps {
  projectId: number | null;
  activeFilePath: string;
  languageLabel: string;
  code: string;
  selection: EditorSelection | null;
  cursorPos: { line: number; column: number };
  openTabs: string[];
  execResult: any;
  problems: EditorProblem[];
  onInsertCode: (snippet: string) => void;
  onCreateNewFile: (suggestedPath: string, content: string) => void;
  onReviewApplyDiff: (targetFile: string, proposedCode: string, explanation?: string) => void;
}

interface ContentPart {
  type: "markdown" | "code";
  text: string;
  language?: string;
  filename?: string;
}

const LANG_EXT_DEFAULTS: Record<string, string> = {
  python: "script.py",
  c: "main.c",
  cpp: "main.cpp",
  java: "Main.java",
  javascript: "script.js",
  typescript: "index.ts",
  html: "index.html",
  css: "style.css",
  sql: "query.sql",
  go: "main.go",
  rust: "main.rs",
  php: "index.php",
  ruby: "script.rb",
  json: "data.json",
};

function parseMessageParts(markdown: string, fallbackFile: string): ContentPart[] {
  const parts: ContentPart[] = [];
  const regex = /(?:(?:\*\*File:\s*`([^`]+)`\*\*|File:\s*`([^`]+)`|`([^`\n]+\.\w+)`)\s*\n+)?```([a-zA-Z0-9_+#.-]*)(?::([^\n]+))?\n([\s\S]*?)```/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      const before = markdown.slice(lastIndex, match.index).trim();
      if (before) parts.push({ type: "markdown", text: before });
    }
    const annotatedFile = match[1] || match[2] || match[3] || match[5] || "";
    const lang = (match[4] || "text").trim();
    const codeText = match[6] || "";
    parts.push({
      type: "code",
      language: lang,
      filename: annotatedFile.trim() || fallbackFile || LANG_EXT_DEFAULTS[lang.toLowerCase()] || "snippet.txt",
      text: codeText,
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < markdown.length) {
    const tail = markdown.slice(lastIndex).trim();
    if (tail) parts.push({ type: "markdown", text: tail });
  }

  return parts.length > 0 ? parts : [{ type: "markdown", text: markdown }];
}

function AiCodeCard({
  code,
  language,
  filename,
  canEditActive,
  onInsert,
  onCreateFile,
  onApplyDiff,
}: {
  code: string;
  language: string;
  filename: string;
  canEditActive: boolean;
  onInsert: (code: string) => void;
  onCreateFile: (filename: string, code: string) => void;
  onApplyDiff: (filename: string, code: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    toast.success("Copied code");
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[#0b0e14]">
      <div className="px-2.5 py-1.5 bg-[#161b22] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Code2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span className="font-mono text-[#e6edf3] truncate" title={filename}>
            {filename}
          </span>
          <span className="px-1.5 py-0.2 rounded bg-[#21262d] text-[#8b949e] font-mono text-[10px] shrink-0">
            {language || "code"}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[#21262d] text-[#8b949e] hover:text-white shrink-0"
          title="Copy code"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      <pre className="p-2.5 overflow-x-auto text-[11px] font-mono leading-relaxed text-[#e6edf3] max-h-72">
        <code>{code}</code>
      </pre>

      <div className="px-2 py-1.5 bg-[#121720] border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5 text-[11px]">
        {canEditActive && (
          <button
            type="button"
            onClick={() => onInsert(code)}
            className="px-2 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center gap-1"
            title="Insert at current editor cursor/selection"
          >
            <CornerDownLeft className="w-3 h-3 text-sky-400" />
            <span>Insert</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onCreateFile(filename, code)}
          className="px-2 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center gap-1"
          title="Save as a new file in workspace"
        >
          <FilePlus2 className="w-3 h-3 text-emerald-400" />
          <span>New File</span>
        </button>

        <button
          type="button"
          onClick={() => onApplyDiff(filename, code)}
          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 font-medium"
          title="Review diff before applying changes"
        >
          <GitPullRequest className="w-3 h-3" />
          <span>Apply Changes</span>
        </button>
      </div>
    </div>
  );
}

const IdeAiChatPanel = forwardRef<IdeAiChatPanelHandle, IdeAiChatPanelProps>(
  (
    {
      projectId,
      activeFilePath,
      languageLabel,
      code,
      selection,
      cursorPos,
      openTabs,
      execResult,
      problems,
      onInsertCode,
      onCreateNewFile,
      onReviewApplyDiff,
    },
    ref
  ) => {
    const [width, setWidth] = useState<number>(350);
    const [isMobile, setIsMobile] = useState<boolean>(false);
    const isDraggingRef = useRef(false);
    const [messages, setMessages] = useState<IdeChatMessage[]>([]);
    const [input, setInput] = useState("");
    const [doubleVerify, setDoubleVerify] = useState(false);
    const [isStreaming, setIsStreaming] = useState(false);
    const abortRef = useRef<AbortController | null>(null);
    const scrollRef = useRef<HTMLDivElement>(null);

    // Track viewport width for phone layouts + load persisted width
    useEffect(() => {
      const syncMobile = () => setIsMobile(window.innerWidth < 768);
      syncMobile();
      window.addEventListener("resize", syncMobile);
      try {
        const savedWidth = Number(localStorage.getItem("orion_ide_chat_width"));
        if (savedWidth >= 280 && savedWidth <= 640) setWidth(savedWidth);
      } catch {}
      return () => window.removeEventListener("resize", syncMobile);
    }, []);

    useEffect(() => {
      if (projectId === null) {
        setMessages([]);
        return;
      }
      try {
        const raw = localStorage.getItem(`orion_ide_chat_${projectId}`);
        setMessages(raw ? JSON.parse(raw) : []);
      } catch {
        setMessages([]);
      }
    }, [projectId]);

    useEffect(() => {
      if (projectId === null) return;
      try {
        localStorage.setItem(`orion_ide_chat_${projectId}`, JSON.stringify(messages.slice(-40)));
      } catch {}
    }, [messages, projectId]);

    useEffect(() => {
      scrollRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, isStreaming]);

    // Drag-resize handlers
    useEffect(() => {
      const onMouseMove = (e: MouseEvent) => {
        if (!isDraggingRef.current) return;
        const nextWidth = Math.min(640, Math.max(280, window.innerWidth - e.clientX));
        setWidth(nextWidth);
        try {
          localStorage.setItem("orion_ide_chat_width", String(nextWidth));
        } catch {}
      };
      const onMouseUp = () => {
        isDraggingRef.current = false;
      };
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
      return () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };
    }, []);

    const hasSelection = Boolean(selection && selection.text.trim().length > 0);
    const hasErrors = Boolean(
      (execResult && (execResult.stderr || (execResult.exit_code !== 0 && execResult.exit_code !== null))) ||
        problems.length > 0
    );

    const runChatTurn = async (promptText: string, mode?: string, replaceLastAssistant = false) => {
      const cleanPrompt = promptText.trim();
      if (!cleanPrompt || isStreaming) return;
      if (projectId === null) {
        toast.error("Select or create a project first.");
        return;
      }

      const historySnapshot = (replaceLastAssistant ? messages.slice(0, -1) : messages)
        .filter((m) => m.content && !m.error)
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.content }));

      const assistantId = `ast-${Date.now()}`;
      if (replaceLastAssistant) {
        setMessages((prev) => [
          ...prev.slice(0, -1),
          { id: assistantId, role: "assistant", content: "" },
        ]);
      } else {
        const userId = `usr-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          { id: userId, role: "user", content: cleanPrompt },
          { id: assistantId, role: "assistant", content: "" },
        ]);
        setInput("");
      }

      setIsStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;

      let acc = "";
      await api.streamSSE(
        "/api/chat/ide/stream",
        {
          project_id: projectId,
          message: cleanPrompt,
          history: historySnapshot,
          active_file: activeFilePath || null,
          language: languageLabel,
          editor_content: code,
          selected_code: selection?.text || null,
          selection_range: hasSelection && selection
            ? { startLineNumber: selection.startLineNumber, endLineNumber: selection.endLineNumber }
            : null,
          cursor_line: cursorPos.line,
          cursor_column: cursorPos.column,
          open_tabs: openTabs,
          execution_status: execResult?.status || null,
          compiler_output: execResult?.stdout || null,
          runtime_errors: execResult?.stderr || null,
          problems,
          double_verify: doubleVerify,
          mode: mode || null,
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.ide_context) {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, ideContext: ev.ide_context as any } : m))
              );
            }
            if (ev.verification) {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, verification: ev.verification as any } : m))
              );
            }
          },
          onChunk: (chunk) => {
            acc += chunk;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: acc } : m))
            );
          },
          onDone: () => {
            setIsStreaming(false);
            abortRef.current = null;
          },
          onError: (err) => {
            setIsStreaming(false);
            abortRef.current = null;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: acc || "", error: err.message || "Request failed" }
                  : m
              )
            );
          },
        }
      );
    };

    useImperativeHandle(ref, () => ({
      sendPrompt(promptText: string, mode?: string) {
        runChatTurn(promptText, mode);
      },
    }));

    const handleRegenerate = () => {
      if (isStreaming || messages.length === 0) return;
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      if (!lastUser) return;
      const endsWithAssistant = messages[messages.length - 1]?.role === "assistant";
      runChatTurn(lastUser.content, undefined, endsWithAssistant);
    };

    const handleClear = () => {
      if (isStreaming) {
        abortRef.current?.abort();
        setIsStreaming(false);
      }
      setMessages([]);
      if (projectId !== null) {
        try {
          localStorage.removeItem(`orion_ide_chat_${projectId}`);
        } catch {}
      }
    };

    const quickPrompts = [
      hasSelection
        ? { label: "Explain Selection", prompt: "Explain the selected code clearly.", mode: "explain" }
        : { label: "Explain File", prompt: "Explain what this program/file does step by step.", mode: "explain" },
      ...(hasErrors
        ? [{ label: "Fix Error", prompt: "Diagnose the current compiler/runtime error and propose a clean fix.", mode: "debug" }]
        : []),
      { label: "Add Comments", prompt: "Add concise, helpful comments to the functions/logic in this file.", mode: "comments" },
      { label: "Optimize", prompt: "Review and optimize this code for clarity and performance.", mode: "optimize" },
      { label: "Write Tests", prompt: "Generate unit tests for the current file.", mode: "tests" },
    ];

    return (
      <aside
        style={{ width: isMobile ? "100%" : `${width}px` }}
        className="relative w-full md:w-auto max-w-full shrink-0 md:border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col min-h-0 overflow-hidden"
      >
        {/* Left Drag Resize Handle (Desktop) */}
        <div
          onMouseDown={() => {
            isDraggingRef.current = true;
          }}
          title="Drag to resize AI panel"
          className="hidden md:block absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-500/60 transition-colors z-10"
        />

        {/* Panel Header */}
        <div className="px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
            <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="truncate">AI Coding Assistant</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setDoubleVerify((v) => !v)}
              title="Toggle secondary engine verification"
              className={`px-1.5 py-0.5 rounded border text-[10px] flex items-center gap-1 ${
                doubleVerify
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                  : "border-[var(--border-subtle)] text-[var(--text-muted)]"
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>Verify</span>
            </button>

            <button
              type="button"
              onClick={handleRegenerate}
              disabled={isStreaming || messages.length === 0}
              title="Regenerate last response"
              className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleClear}
              disabled={messages.length === 0}
              title="Clear conversation"
              className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-rose-400 disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Conversation Thread */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs min-h-0">
          {messages.length === 0 ? (
            <div className="py-6 space-y-3 text-[var(--text-muted)]">
              <p className="text-[var(--text-secondary)] font-medium">
                Context-aware Orion IDE Chat
              </p>
              <p className="leading-relaxed">
                Ask natural questions about your open file, highlighted lines, compiler errors, or multi-file project — or request new code in any language.
              </p>
              <div className="space-y-1.5 text-[11px]">
                <div className="text-[var(--text-secondary)] font-medium">Try asking:</div>
                {[
                  "Explain this program",
                  "Explain line 10",
                  "Create a CSS file for my existing HTML",
                  "Write a C program to find largest of three numbers",
                ].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => runChatTurn(ex)}
                    className="block w-full text-left px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] truncate"
                  >
                    &ldquo;{ex}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="space-y-1.5">
                {msg.role === "user" ? (
                  <div className="ml-6 p-2.5 rounded-lg bg-blue-600/20 border border-blue-500/30 text-[var(--text-primary)] whitespace-pre-wrap">
                    {msg.content}
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2">
                    {msg.ideContext && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)] border-b border-[var(--border-subtle)]/60 pb-1">
                        <span className="px-1.5 py-0.2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-blue-400">
                          {msg.ideContext.scope}
                        </span>
                        {msg.ideContext.used_selection && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400">
                            selection
                          </span>
                        )}
                        {msg.ideContext.files_included && msg.ideContext.files_included.length > 0 && (
                          <span className="truncate">
                            Context: {msg.ideContext.files_included.filter(Boolean).join(", ")}
                          </span>
                        )}
                      </div>
                    )}

                    {msg.error ? (
                      <div className="flex items-start gap-2 text-rose-400">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{msg.error}</span>
                      </div>
                    ) : !msg.content && isStreaming ? (
                      <div className="flex items-center gap-2 text-[var(--text-muted)]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        <span>Analyzing workspace context...</span>
                      </div>
                    ) : (
                      parseMessageParts(msg.content, activeFilePath).map((part, idx) =>
                        part.type === "markdown" ? (
                          <div key={idx} className="orion-markdown leading-relaxed">
                            <ReactMarkdown>{part.text}</ReactMarkdown>
                          </div>
                        ) : (
                          <AiCodeCard
                            key={idx}
                            code={part.text}
                            language={part.language || "text"}
                            filename={part.filename || activeFilePath || "snippet.txt"}
                            canEditActive={Boolean(activeFilePath)}
                            onInsert={onInsertCode}
                            onCreateFile={onCreateNewFile}
                            onApplyDiff={(target, proposed) =>
                              onReviewApplyDiff(target, proposed, "Review AI-proposed modification before saving")
                            }
                          />
                        )
                      )
                    )}

                    {msg.verification && (
                      <div className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] space-y-0.5">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {msg.verification.verified
                            ? `Verified (${msg.verification.secondary_provider})`
                            : "Single-Engine Only"}
                        </div>
                        <p className="text-[var(--text-secondary)]">{msg.verification.notes}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={scrollRef} />
        </div>

        {/* Live Context Indicators + Quick Actions + Multiline Input */}
        <div className="p-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2 shrink-0">
          {/* Active Editor Context Bar */}
          <div className="flex flex-wrap items-center gap-1 text-[10px]">
            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono truncate max-w-[160px]">
              {activeFilePath || "No file"} : L{cursorPos.line}
            </span>
            {hasSelection && selection && (
              <span className="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-mono">
                Sel L{selection.startLineNumber}–L{selection.endLineNumber}
              </span>
            )}
            {hasErrors && (
              <button
                type="button"
                onClick={() => runChatTurn("Explain the current error and suggest a fix.", "debug")}
                className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 font-mono hover:bg-rose-500/25"
              >
                {problems.length || 1} Error(s)
              </button>
            )}
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap gap-1">
            {quickPrompts.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={isStreaming}
                onClick={() => runChatTurn(qp.prompt, qp.mode)}
                className="px-2 py-0.5 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] disabled:opacity-50"
              >
                {qp.label}
              </button>
            ))}
          </div>

          {/* Composer */}
          <div className="flex items-end gap-1.5">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  runChatTurn(input);
                }
              }}
              placeholder="Ask about code, selection, errors, or generate files..."
              className="flex-1 px-2.5 py-1.5 rounded-lg text-xs orion-input resize-none"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setIsStreaming(false);
                }}
                title="Stop generation"
                className="p-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white shrink-0"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => runChatTurn(input)}
                title="Send message (Enter)"
                className="p-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>
    );
  }
);

IdeAiChatPanel.displayName = "IdeAiChatPanel";

export default IdeAiChatPanel;
