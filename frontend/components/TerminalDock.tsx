"use client";

import React, { useState, useRef, useEffect } from "react";
import { Terminal as TerminalIcon, Play, Trash2, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { api } from "../services/api";
import toast from "react-hot-toast";

interface TerminalLog {
  id: string;
  command: string;
  timestamp: string;
  status: "RUNNING" | "SUCCESS" | "FAILED" | "TIMEOUT";
  exitCode?: number;
  stdout: string;
  stderr: string;
}

export default function TerminalDock() {
  const [command, setCommand] = useState("");
  const [logs, setLogs] = useState<TerminalLog[]>([
    {
      id: "1",
      command: "python backend/verify_backend.py",
      timestamp: new Date().toLocaleTimeString(),
      status: "SUCCESS",
      exitCode: 0,
      stdout: "✓ Environment: Python 3.11\n✓ Orion API Gateway operational\n✓ Database connection verified",
      stderr: ""
    }
  ]);
  const [isRunning, setIsRunning] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const handleRunCommand = async (cmdToRun?: string) => {
    const targetCmd = (cmdToRun || command).trim();
    if (!targetCmd || isRunning) return;

    if (!cmdToRun) setCommand("");

    const logId = Date.now().toString();
    const newLog: TerminalLog = {
      id: logId,
      command: targetCmd,
      timestamp: new Date().toLocaleTimeString(),
      status: "RUNNING",
      stdout: "Executing process in Orion sandbox...",
      stderr: ""
    };

    setLogs(prev => [...prev, newLog]);
    setIsRunning(true);

    try {
      const res = await api.post("/api/workspace/run-command", {
        command: targetCmd,
        timeout_seconds: 30
      });

      setLogs(prev =>
        prev.map(l =>
          l.id === logId
            ? {
                ...l,
                status: res.status as any,
                exitCode: res.exit_code,
                stdout: res.stdout || "(no output)",
                stderr: res.stderr || ""
              }
            : l
        )
      );
    } catch (err: any) {
      setLogs(prev =>
        prev.map(l =>
          l.id === logId
            ? {
                ...l,
                status: "FAILED",
                exitCode: 1,
                stdout: "",
                stderr: err.message || "Failed to execute command."
              }
            : l
        )
      );
      toast.error(`Command failed: ${err.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  const handleClearLogs = () => {
    setLogs([]);
  };

  return (
    <div className="flex flex-col h-full bg-[#050a14] text-[#e2e8f0] font-mono text-xs overflow-hidden border-t border-[#00F0FF]/20">
      {/* Terminal Toolbar */}
      <div className="h-8 bg-[#071525] px-3 flex items-center justify-between border-b border-[#00F0FF]/15 shrink-0">
        <div className="flex items-center space-x-2">
          <TerminalIcon className="w-3.5 h-3.5 text-[#00F0FF]" />
          <span className="font-bold text-white tracking-wider uppercase text-[10px]">Orion Terminal Console</span>
          {isRunning && (
            <span className="flex items-center text-[10px] text-[#00F0FF] bg-[#00F0FF]/10 px-2 py-0.5 rounded border border-[#00F0FF]/30">
              <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> Running
            </span>
          )}
        </div>

        <div className="flex items-center space-x-1.5">
          <button
            onClick={() => handleRunCommand("python backend/verify_backend.py")}
            disabled={isRunning}
            className="px-2.5 py-1 bg-[#0b1f33] hover:bg-[#00F0FF]/20 text-[11px] rounded text-white border border-[#00F0FF]/30 flex items-center transition-colors disabled:opacity-50 font-bold"
          >
            <Play className="w-3 h-3 mr-1 text-emerald-400 fill-emerald-400" /> Run Tests
          </button>
          <button
            onClick={handleClearLogs}
            className="p-1 hover:bg-[#0b1f33] rounded text-[#94a3b8] hover:text-white transition-colors"
            title="Clear Console Logs"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Log Stream */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 font-mono text-xs bg-[#030812]">
        {logs.length === 0 ? (
          <div className="text-[#64748b] italic text-center py-4">No terminal logs recorded. Enter a command below.</div>
        ) : (
          logs.map(log => (
            <div key={log.id} className="bg-[#071525]/90 border border-[#00F0FF]/15 rounded p-3 space-y-2 shadow-md">
              <div className="flex items-center justify-between border-b border-[#00F0FF]/10 pb-1.5 text-[11px]">
                <div className="flex items-center space-x-2 truncate">
                  <span className="text-[#00F0FF] font-bold">$</span>
                  <span className="text-white font-semibold truncate">{log.command}</span>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  <span className="text-[10px] text-[#64748b]">{log.timestamp}</span>
                  {log.status === "SUCCESS" && (
                    <span className="flex items-center text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3 mr-1" /> Exit 0
                    </span>
                  )}
                  {log.status === "FAILED" && (
                    <span className="flex items-center text-[10px] text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30">
                      <AlertCircle className="w-3 h-3 mr-1" /> Exit {log.exitCode ?? 1}
                    </span>
                  )}
                  {log.status === "RUNNING" && (
                    <span className="flex items-center text-[10px] text-[#00F0FF] bg-[#00F0FF]/10 px-2 py-0.5 rounded border border-[#00F0FF]/30 animate-pulse">
                      Executing...
                    </span>
                  )}
                </div>
              </div>

              {log.stdout && (
                <pre className="text-[#e2e8f0] whitespace-pre-wrap font-mono text-[11px] leading-relaxed overflow-x-auto">
                  {log.stdout}
                </pre>
              )}

              {log.stderr && (
                <pre className="text-rose-400 bg-rose-950/30 p-2.5 rounded whitespace-pre-wrap font-mono text-[11px] leading-relaxed border border-rose-500/30">
                  {log.stderr}
                </pre>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Terminal Input Bar */}
      <div className="p-2.5 bg-[#071525] border-t border-[#00F0FF]/15 flex items-center space-x-2">
        <span className="text-[#00F0FF] font-bold pl-2">$</span>
        <input
          type="text"
          value={command}
          onChange={e => setCommand(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") handleRunCommand();
          }}
          placeholder="Execute terminal command (e.g. pytest, python backend/verify_backend.py)..."
          disabled={isRunning}
          className="flex-1 bg-[#050a14] border border-[#00F0FF]/20 focus:border-[#00F0FF] outline-none text-white font-mono text-xs px-3 py-1.5 rounded transition-all"
        />
        <button
          onClick={() => handleRunCommand()}
          disabled={isRunning || !command.trim()}
          className="px-4 py-1.5 bg-gradient-to-r from-[#2563eb] to-[#00F0FF] hover:from-[#1d4ed8] hover:to-[#00F0FF] text-white rounded font-mono text-xs font-bold disabled:opacity-50 transition-all shadow-[0_0_12px_rgba(0,240,255,0.25)]"
        >
          Execute
        </button>
      </div>
    </div>
  );
}

