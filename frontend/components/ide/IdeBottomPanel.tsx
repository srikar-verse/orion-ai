"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Terminal as TerminalIcon,
  AlertCircle,
  AlertTriangle,
  Bug,
  Trash2,
  Square,
  Play,
  Wrench,
  Cpu,
  CheckCircle2,
  XCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { api } from "../../services/api";
import { EditorProblem } from "./MonacoCodeEditor";

export type BottomPanelTab = "output" | "terminal" | "problems" | "debug" | "compiler";

export interface CompilerLogItem {
  timestamp: string;
  stage: string;
  level: string;
  message: string;
}

export interface InteractiveStreamChunk {
  seq: number;
  stream: "stdout" | "stderr" | "stdin" | "system";
  text: string;
}

export interface LiveExecSessionState {
  sessionId: string;
  filePath: string;
  language: string;
  status: string;
  exitCode: number | null;
  durationMs?: number;
  chunks: InteractiveStreamChunk[];
}

interface TerminalEntry {
  id: string;
  cwd: string;
  command: string;
  status: string;
  exit_code: number | null;
  stdout: string;
  stderr: string;
  duration_ms?: number;
}

interface IdeBottomPanelProps {
  activeTab: BottomPanelTab;
  onTabChange: (tab: BottomPanelTab) => void;
  projectId: number | null;
  execResult: any;
  staticResult: any;
  liveSession: LiveExecSessionState | null;
  onSendStdin: (inputText: string, eof?: boolean) => Promise<void>;
  onClearLiveSession: () => void;
  isRunning: boolean;
  onStopRun: () => void;
  onClearOutput: () => void;
  problems: EditorProblem[];
  onJumpToProblem: (prob: EditorProblem) => void;
  compilerLogs: CompilerLogItem[];
  toolchain: Record<string, boolean>;
  debugConsoleLines: string[];
  debugProposal: any;
  onRunDebugger: () => void;
  onOpenDiffModal: () => void;
  packageScripts?: Record<string, string>;
  onRunNpmScript?: (scriptName: string) => void;
  onExplainError?: () => void;
  onFixWithAi?: () => void;
  stdinValue?: string;
  onStdinChange?: (value: string) => void;
  executionMode?: string;
}

export default function IdeBottomPanel({
  activeTab,
  onTabChange,
  projectId,
  execResult,
  staticResult,
  liveSession,
  onSendStdin,
  onClearLiveSession,
  isRunning,
  onStopRun,
  onClearOutput,
  problems,
  onJumpToProblem,
  compilerLogs,
  toolchain,
  debugConsoleLines,
  debugProposal,
  onRunDebugger,
  onOpenDiffModal,
  packageScripts = {},
  onRunNpmScript,
  onExplainError,
  onFixWithAi,
  stdinValue = "",
  onStdinChange,
  executionMode,
}: IdeBottomPanelProps) {
  const [termInput, setTermInput] = useState("");
  const [termCwd, setTermCwd] = useState(".");
  const [termHistory, setTermHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [termEntries, setTermEntries] = useState<TerminalEntry[]>([]);
  const [termRunning, setTermRunning] = useState(false);
  const [stdinSending, setStdinSending] = useState(false);
  const termEndRef = useRef<HTMLDivElement>(null);
  const termInputRef = useRef<HTMLInputElement>(null);

  const isLiveProcessRunning = liveSession?.status === "RUNNING";

  useEffect(() => {
    setTermCwd(".");
    setTermEntries([]);
  }, [projectId]);

  useEffect(() => {
    if (activeTab === "terminal") {
      termEndRef.current?.scrollIntoView({ behavior: "smooth" });
      if (isLiveProcessRunning) {
        termInputRef.current?.focus();
      }
    }
  }, [termEntries, liveSession?.chunks.length, isLiveProcessRunning, activeTab]);

  const executeTerminal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (projectId === null) return;

    // Route keyboard input directly to live process stdin when running
    if (isLiveProcessRunning) {
      if (stdinSending) return;
      const toSend = termInput;
      if (toSend.trim()) {
        setTermHistory((prev) => [toSend, ...prev.slice(0, 49)]);
      }
      setHistIdx(-1);
      setTermInput("");
      setStdinSending(true);
      try {
        await onSendStdin(toSend, false);
      } finally {
        setStdinSending(false);
        setTimeout(() => termInputRef.current?.focus(), 20);
      }
      return;
    }

    const cmd = termInput.trim();
    if (!cmd || termRunning) return;

    if (cmd.toLowerCase() === "clear" || cmd.toLowerCase() === "cls") {
      setTermEntries([]);
      onClearLiveSession();
      setTermInput("");
      return;
    }

    setTermHistory((prev) => [cmd, ...prev.slice(0, 49)]);
    setHistIdx(-1);
    setTermInput("");
    setTermRunning(true);
    try {
      const res = await api.post("/api/workspace/terminal", {
        project_id: projectId,
        command: cmd,
        cwd: termCwd,
        timeout_seconds: 25,
      });
      if (res.cwd) setTermCwd(res.cwd);
      setTermEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          cwd: res.cwd || termCwd,
          command: cmd,
          status: res.status,
          exit_code: res.exit_code ?? null,
          stdout: res.stdout || "",
          stderr: res.stderr || "",
          duration_ms: res.duration_ms,
        },
      ]);
    } catch (err: any) {
      setTermEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          cwd: termCwd,
          command: cmd,
          status: "FAILED",
          exit_code: 1,
          stdout: "",
          stderr: err.message || "Terminal command failed",
        },
      ]);
    } finally {
      setTermRunning(false);
    }
  };

  const handleTermKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (termHistory.length === 0) return;
      const next = Math.min(histIdx + 1, termHistory.length - 1);
      setHistIdx(next);
      setTermInput(termHistory[next]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setTermInput("");
      } else {
        const next = histIdx - 1;
        setHistIdx(next);
        setTermInput(termHistory[next]);
      }
    }
  };

  const tabs: { id: BottomPanelTab; label: string; count?: number }[] = [
    { id: "output", label: "OUTPUT" },
    { id: "terminal", label: "TERMINAL" },
    { id: "problems", label: "PROBLEMS", count: problems.length },
    { id: "debug", label: "DEBUG CONSOLE", count: debugConsoleLines.length || undefined },
    { id: "compiler", label: "COMPILER LOGS", count: compilerLogs.length || undefined },
  ];

  return (
    <div className="h-64 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col min-h-0">
      {/* Header Tabs + Action Controls */}
      <div className="h-9 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-4 h-full text-[11px] tracking-wide">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`h-full border-b-2 font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? "border-blue-500 text-blue-400"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px]">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isRunning && (
            <button
              type="button"
              onClick={onStopRun}
              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium flex items-center gap-1"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (activeTab === "terminal") {
                setTermEntries([]);
                if (!isLiveProcessRunning) onClearLiveSession();
              } else {
                onClearOutput();
              }
            }}
            title="Clear Active Panel"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 text-xs min-h-0">
        {activeTab === "output" && (
          <div className="space-y-2.5 font-mono">
            {onStdinChange && (
              <div className="rounded border border-[var(--border-subtle)] bg-[#0b0e14] p-2">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="orion-program-stdin" className="text-[10px] font-sans font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Program Input (stdin)
                  </label>
                  <div className="flex items-center gap-2 text-[10px] font-sans text-[var(--text-muted)]">
                    <span>Passed to input(), scanf(), cin, Scanner</span>
                    {stdinValue && (
                      <button
                        type="button"
                        onClick={() => onStdinChange("")}
                        className="text-blue-400 hover:underline"
                      >
                        Clear stdin
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  id="orion-program-stdin"
                  rows={2}
                  value={stdinValue}
                  onChange={(e) => onStdinChange(e.target.value)}
                  placeholder="Enter stdin values here before clicking Run (one line per prompt)..."
                  className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded px-2 py-1 text-xs font-mono outline-none focus:border-blue-500/60 resize-y"
                />
              </div>
            )}

            {isRunning && (
              <div className="flex items-center gap-2 text-blue-400 text-xs bg-blue-500/10 border border-blue-500/25 px-2.5 py-1.5 rounded">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Running in isolated sandbox...</span>
              </div>
            )}

            {staticResult && !execResult && (
              <div
                className={`p-2 rounded border ${
                  staticResult.valid
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/25 text-rose-300"
                }`}
              >
                <span className="font-semibold">[{staticResult.status}]</span> {staticResult.details}
              </div>
            )}

            {execResult ? (
              <div className="space-y-2">
                {(() => {
                  const statusLabelMap: Record<string, string> = {
                    SUCCESS: "Successful",
                    PREVIEW_READY: "Preview Ready",
                    COMPILATION_ERROR: "Compilation Error",
                    RUNTIME_ERROR: "Runtime Error",
                    TIMEOUT: "Timeout",
                    NETWORK_ERROR: "Network Error",
                    RUNNING: "Running",
                    QUEUED: "Queued",
                    DISABLED: "Execution Disabled",
                    MISSING_TOOLCHAIN: "Missing Toolchain",
                  };
                  const statusLabel = statusLabelMap[execResult.status] || execResult.status || "Ready";
                  const statusCls =
                    execResult.status === "SUCCESS" || execResult.status === "PREVIEW_READY"
                      ? "text-emerald-400"
                      : execResult.status === "RUNNING" || execResult.status === "QUEUED"
                      ? "text-blue-400"
                      : execResult.status === "DISABLED" || execResult.status === "MISSING_TOOLCHAIN" || execResult.status === "TIMEOUT"
                      ? "text-amber-400"
                      : "text-rose-400";
                  const memKb = typeof execResult.memory_kb === "number" ? execResult.memory_kb : null;
                  const memLabel = memKb !== null ? (memKb >= 1024 ? `${(memKb / 1024).toFixed(2)} MB (${memKb} KB)` : `${memKb} KB`) : null;
                  return (
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)] bg-[var(--bg-elevated)] px-2.5 py-1.5 rounded border border-[var(--border-subtle)]">
                      <span className={`font-semibold ${statusCls}`}>{statusLabel}</span>
                      {execResult.compiler_used && <span>Compiler: {execResult.compiler_used}</span>}
                      {execResult.execution_mode && <span>Mode: {execResult.execution_mode}</span>}
                      {execResult.exit_code !== null && execResult.exit_code !== undefined && (
                        <span>Exit: {execResult.exit_code}</span>
                      )}
                      <span>Time: {execResult.duration_ms ?? Math.round((execResult.execution_time_seconds || 0) * 1000)} ms</span>
                      {memLabel && <span>Memory: {memLabel}</span>}
                    </div>
                  );
                })()}

                {execResult.stdout && (
                  <div>
                    <div className="text-[10px] text-emerald-400 uppercase mb-1">STDOUT</div>
                    <pre className="p-2.5 rounded bg-[#0b0e14] border border-[var(--border-subtle)] text-[#e6edf3] overflow-x-auto whitespace-pre-wrap">
                      {execResult.stdout}
                    </pre>
                  </div>
                )}

                {execResult.stderr && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] text-rose-400 uppercase">
                        {execResult.status === "COMPILATION_ERROR" ? "COMPILATION ERROR" : "STDERR"}
                      </span>
                      <div className="flex items-center gap-1.5 font-sans">
                        {onExplainError && (
                          <button
                            type="button"
                            onClick={onExplainError}
                            className="px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/30 text-blue-300 text-[11px] flex items-center gap-1"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Explain Error</span>
                          </button>
                        )}
                        {onFixWithAi && (
                          <button
                            type="button"
                            onClick={onFixWithAi}
                            className="px-2 py-0.5 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-1"
                          >
                            <Wrench className="w-3 h-3" />
                            <span>Fix with Orion AI</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <pre className="p-2.5 rounded bg-[#0b0e14] border border-rose-500/30 text-rose-300 overflow-x-auto whitespace-pre-wrap">
                      {execResult.stderr}
                    </pre>
                  </div>
                )}

                {!execResult.stdout && !execResult.stderr && (
                  <div className="text-[var(--text-muted)]">Process exited cleanly with empty output.</div>
                )}
              </div>
            ) : (
              !isRunning &&
              !staticResult && (
                <div className="text-[var(--text-muted)] font-sans flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px] font-mono text-emerald-400">
                    Ready
                  </span>
                  <span>
                    Click <strong>Run</strong> to compile/execute the active file or preview HTML/CSS projects.
                  </span>
                </div>
              )
            )}
          </div>
        )}

        {activeTab === "terminal" && (
          <div className="h-full flex flex-col justify-between font-mono text-xs space-y-2">
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {Object.keys(packageScripts).length > 0 && onRunNpmScript && (
                <div className="flex flex-wrap items-center gap-1.5 pb-1 border-b border-[var(--border-subtle)]">
                  <span className="text-[10px] text-[var(--text-muted)] uppercase">npm scripts:</span>
                  {Object.keys(packageScripts).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => onRunNpmScript(sc)}
                      className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] flex items-center gap-1"
                    >
                      <Play className="w-2.5 h-2.5 text-emerald-400" />
                      <span>{sc}</span>
                    </button>
                  ))}
                </div>
              )}

              {termEntries.length === 0 && !liveSession ? (
                <div className="text-[var(--text-muted)] py-2">
                  {executionMode === "judge0_sandbox" ? (
                    <>
                      Cloud Sandbox Terminal ({termCwd}). Arbitrary host OS shell commands are disabled for security. Use the <strong>Program Input (stdin)</strong> box inside the <strong>OUTPUT</strong> tab and click <strong>Run</strong> to execute Python, C, C++, Java, and Node.js programs inside isolated Judge0 containers.
                    </>
                  ) : (
                    <>
                      Interactive program terminal ({termCwd}). Click <strong>Run</strong> on Python, Java, JS, Go, C, C++, Rust, or PHP files to interact via live <code>stdin</code>, or type commands like <code>ls</code>, <code>pwd</code>, <code>python --version</code>, or <code>clear</code>.
                    </>
                  )}
                </div>
              ) : (
                termEntries.map((item) => (
                  <div key={item.id} className="space-y-1 border-b border-[var(--border-subtle)]/50 pb-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <div>
                        <span className="text-blue-400">{item.cwd}</span>{" "}
                        <span className="text-emerald-400">$</span>{" "}
                        <span className="text-[var(--text-primary)] font-semibold">{item.command}</span>
                      </div>
                      <span
                        className={`text-[10px] ${
                          item.status === "SUCCESS" ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {item.status} {item.exit_code !== null ? `(${item.exit_code})` : ""}
                      </span>
                    </div>
                    {item.stdout && (
                      <pre className="text-[#e6edf3] whitespace-pre-wrap break-words bg-[#0b0e14] p-2 rounded">
                        {item.stdout}
                      </pre>
                    )}
                    {item.stderr && (
                      <pre className="text-rose-300 whitespace-pre-wrap break-words bg-[#0b0e14] p-2 rounded border border-rose-500/20">
                        {item.stderr}
                      </pre>
                    )}
                  </div>
                ))
              )}

              {liveSession && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[#0b0e14] overflow-hidden">
                  <div className="px-2.5 py-1.5 bg-[#161b22] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          liveSession.status === "RUNNING"
                            ? "bg-emerald-400 animate-pulse"
                            : liveSession.status === "SUCCESS"
                            ? "bg-emerald-400"
                            : "bg-rose-400"
                        }`}
                      />
                      <span className="text-[#e6edf3] font-semibold truncate">
                        {liveSession.filePath} ({liveSession.language})
                      </span>
                      <span className="text-[10px] text-[#8b949e]">
                        {liveSession.status}
                        {liveSession.exitCode !== null && liveSession.exitCode !== undefined
                          ? ` • exit ${liveSession.exitCode}`
                          : ""}
                        {typeof liveSession.durationMs === "number" ? ` • ${liveSession.durationMs} ms` : ""}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isLiveProcessRunning && (
                        <>
                          <button
                            type="button"
                            onClick={() => onSendStdin("", true)}
                            title="Send EOF (Ctrl+D)"
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)]"
                          >
                            EOF
                          </button>
                          <button
                            type="button"
                            onClick={onStopRun}
                            className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] flex items-center gap-1"
                          >
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        </>
                      )}
                      {liveSession.chunks.some((c) => c.stream === "stderr") && onExplainError && (
                        <button
                          type="button"
                          onClick={onExplainError}
                          className="px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/30 text-blue-300 text-[10px] flex items-center gap-1"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>Explain Error</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 whitespace-pre-wrap break-words leading-relaxed text-xs max-h-48 overflow-y-auto">
                    {liveSession.chunks.length === 0 ? (
                      <span className="text-[#6e7681]">
                        {isLiveProcessRunning ? "Waiting for program output or input..." : "(no output)"}
                      </span>
                    ) : (
                      liveSession.chunks.map((ch) => (
                        <span
                          key={ch.seq}
                          className={
                            ch.stream === "stderr"
                              ? "text-rose-400"
                              : ch.stream === "stdin"
                              ? "text-emerald-400 font-semibold"
                              : ch.stream === "system"
                              ? "text-[#8b949e] italic"
                              : "text-[#e6edf3]"
                          }
                        >
                          {ch.text}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}
              <div ref={termEndRef} />
            </div>

            <form onSubmit={executeTerminal} className="flex items-center gap-2 pt-1 border-t border-[var(--border-subtle)] shrink-0">
              {isLiveProcessRunning ? (
                <span className="text-emerald-400 font-semibold shrink-0">stdin &gt;</span>
              ) : (
                <span className="text-blue-400 shrink-0">{termCwd} $</span>
              )}
              <input
                ref={termInputRef}
                type="text"
                value={termInput}
                onChange={(e) => setTermInput(e.target.value)}
                onKeyDown={handleTermKeyDown}
                disabled={(!isLiveProcessRunning && termRunning) || projectId === null}
                placeholder={
                  isLiveProcessRunning
                    ? "Program is running — type input and press Enter..."
                    : "Type command and press Enter (Up/Down history)..."
                }
                className="flex-1 bg-transparent text-[var(--text-primary)] outline-none font-mono text-xs"
              />
              {(termRunning || stdinSending) && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />}
            </form>
          </div>
        )}

        {activeTab === "problems" && (
          <div className="space-y-2">
            {problems.length > 0 && (onExplainError || onFixWithAi) && (
              <div className="flex items-center justify-end gap-2">
                {onExplainError && (
                  <button
                    type="button"
                    onClick={onExplainError}
                    className="px-2.5 py-1 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/30 text-blue-300 text-[11px] flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Explain Error</span>
                  </button>
                )}
                {onFixWithAi && (
                  <button
                    type="button"
                    onClick={onFixWithAi}
                    className="px-2.5 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-1"
                  >
                    <Wrench className="w-3 h-3" />
                    <span>Fix with Orion AI</span>
                  </button>
                )}
              </div>
            )}
            {problems.length === 0 ? (
              <div className="text-[var(--text-muted)] flex items-center gap-2 py-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>No compiler, syntax, or runtime problems detected.</span>
              </div>
            ) : (
              problems.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onJumpToProblem(p)}
                  className="w-full text-left px-2.5 py-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {p.severity === "warning" ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[var(--text-primary)] break-words">{p.message}</div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {p.file || "workspace"} : Ln {p.line}, Col {p.column || 1}
                      </div>
                    </div>
                  </div>
                  {p.source && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-mono shrink-0">
                      {p.source}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        )}

        {activeTab === "debug" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Bug className="w-3.5 h-3.5 text-amber-400" />
                <span>Debug Console &amp; AI Root-Cause Analyzer (Static + Error Analysis)</span>
              </div>
              <button
                type="button"
                onClick={onRunDebugger}
                className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5"
              >
                <Wrench className="w-3.5 h-3.5 text-amber-400" />
                <span>Analyze Current Errors</span>
              </button>
            </div>

            {debugConsoleLines.length > 0 && (
              <div className="p-2 rounded bg-[#0b0e14] border border-[var(--border-subtle)] font-mono text-[11px] text-rose-300 space-y-1">
                {debugConsoleLines.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}

            {debugProposal ? (
              <div className="p-2.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2">
                <div className="font-semibold text-[var(--text-primary)]">
                  {debugProposal.classification?.category} ({debugProposal.classification?.severity})
                </div>
                <p className="text-[var(--text-secondary)]">{debugProposal.explanation}</p>
                {debugProposal.proposed_code && (
                  <button
                    type="button"
                    onClick={onOpenDiffModal}
                    className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                  >
                    Review &amp; Apply Proposed Fix
                  </button>
                )}
              </div>
            ) : (
              debugConsoleLines.length === 0 && (
                <div className="text-[var(--text-muted)]">
                  Runtime browser JS logs and AI debugging diagnostics appear here.
                </div>
              )
            )}
          </div>
        )}

        {activeTab === "compiler" && (
          <div className="space-y-3 font-mono text-[11px]">
            <div className="space-y-1">
              {compilerLogs.length === 0 ? (
                <div className="text-[var(--text-muted)] font-sans">No compilation or execution events logged yet.</div>
              ) : (
                compilerLogs.map((log, idx) => (
                  <div key={idx} className="flex items-start gap-2 py-0.5 border-b border-[var(--border-subtle)]/40">
                    <span className="text-[var(--text-muted)] shrink-0">{log.timestamp}</span>
                    <span className="px-1.5 rounded bg-[var(--bg-elevated)] text-blue-400 uppercase shrink-0">
                      {log.stage}
                    </span>
                    <span className={log.level === "error" ? "text-rose-400" : log.level === "warning" ? "text-amber-300" : "text-[var(--text-primary)]"}>
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center gap-1.5 text-[var(--text-secondary)] mb-1.5 font-sans font-medium">
                <Cpu className="w-3.5 h-3.5 text-blue-400" />
                <span>Detected Host Toolchains</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(toolchain).map(([tool, available]) => (
                  <span
                    key={tool}
                    className={`px-2 py-0.5 rounded border ${
                      available
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    {tool}: {available ? "installed" : "missing"}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
