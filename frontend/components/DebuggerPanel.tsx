"use client";

import React, { useState } from "react";
import { Bug, Play, CheckCircle2, AlertTriangle, ShieldCheck, Cpu, Sparkles } from "lucide-react";
import { api } from "../services/api";
import toast from "react-hot-toast";

interface DebuggerPanelProps {
  activeFilePath?: string;
  onApplyFix?: (targetFile: string, content: string) => void;
}

export default function DebuggerPanel({ activeFilePath, onApplyFix }: DebuggerPanelProps) {
  const [prompt, setPrompt] = useState("Analyze workspace build status and check for runtime errors");
  const [outputTrace, setOutputTrace] = useState("File \"backend/main.py\", line 15\nImportError: cannot import name 'context' from 'app.api'");
  const [isDebugging, setIsDebugging] = useState(false);
  const [debugResult, setDebugResult] = useState<any>(null);

  const handleRunDebugger = async () => {
    setIsDebugging(true);
    setDebugResult(null);

    try {
      const data = await api.post("/api/workspace/debug", {
        prompt,
        output: outputTrace,
        target_file: activeFilePath
      });

      setDebugResult(data);
      toast.success("Orion 8-Step Debugging Cycle Complete!");
    } catch (err: any) {
      toast.error(`Debugging failed: ${err.message}`);
    } finally {
      setIsDebugging(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#050a14] text-[#e2e8f0] font-sans text-xs overflow-hidden border-t border-[#00F0FF]/20">
      {/* Header */}
      <div className="h-8 bg-[#071525] px-3 flex items-center justify-between border-b border-[#00F0FF]/15 shrink-0">
        <div className="flex items-center space-x-2">
          <Bug className="w-3.5 h-3.5 text-amber-400" />
          <span className="font-bold text-white tracking-wider uppercase font-mono text-[10px]">Orion Intelligent Debugging Engine</span>
        </div>
        <button
          onClick={handleRunDebugger}
          disabled={isDebugging}
          className="px-2.5 py-1 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white rounded font-mono text-[11px] font-bold flex items-center transition-all disabled:opacity-50 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
        >
          <Play className="w-3 h-3 mr-1 fill-white" /> Run 8-Step Debugger
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 font-mono text-xs bg-[#030812]">
        {/* Debug Inputs */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] text-[#94a3b8] uppercase font-bold">Issue Description / Prompt</label>
            <input
              type="text"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              className="w-full bg-[#050a14] border border-[#00F0FF]/20 rounded px-2.5 py-1.5 text-white outline-none focus:border-[#00F0FF] font-sans"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] text-[#94a3b8] uppercase font-bold">Stack Trace / Error Log</label>
            <input
              type="text"
              value={outputTrace}
              onChange={e => setOutputTrace(e.target.value)}
              className="w-full bg-[#050a14] border border-[#00F0FF]/20 rounded px-2.5 py-1.5 text-white outline-none focus:border-[#00F0FF] font-mono text-[11px]"
            />
          </div>
        </div>

        {/* Debugging Results */}
        {isDebugging && (
          <div className="p-4 bg-[#071525] border border-amber-500/30 rounded flex items-center space-x-3 animate-pulse shadow-md">
            <Cpu className="w-5 h-5 text-amber-400 animate-spin" />
            <div>
              <p className="text-white font-bold">Executing 8-Step Orion Debugging Cycle...</p>
              <p className="text-[#94a3b8] text-[11px] font-sans">Categorizing error taxonomy, analyzing AST nodes, and verifying solution.</p>
            </div>
          </div>
        )}

        {debugResult && (
          <div className="bg-[#071525] border border-[#00F0FF]/25 rounded-lg p-3.5 space-y-3 shadow-lg">
            {/* Header info */}
            <div className="flex items-center justify-between border-b border-[#00F0FF]/15 pb-2">
              <div className="flex items-center space-x-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-[0_0_8px_rgba(245,158,11,0.2)]">
                  {debugResult.classification?.category || "Runtime Exception"}
                </span>
                <span className="text-[11px] text-[#94a3b8]">
                  Target: <code className="text-[#00F0FF] font-mono">{debugResult.inspected_file || "Workspace"}</code>
                </span>
              </div>
              <span className="flex items-center text-[11px] text-emerald-400 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> {debugResult.workflow_step}
              </span>
            </div>

            {/* Proposed Fix Output */}
            <div className="space-y-1">
              <span className="text-[10px] text-[#00F0FF] uppercase font-bold flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> 8-Step Resolution Proposal
              </span>
              <div className="bg-[#050a14] p-3 rounded text-white font-mono text-[11px] whitespace-pre-wrap leading-relaxed border border-[#00F0FF]/20 shadow-inner">
                {debugResult.proposed_fix}
              </div>
            </div>

            {/* Verification Checks */}
            <div className="flex items-center space-x-4 bg-[#0b1f33] p-2.5 rounded border border-[#00F0FF]/15 text-[11px]">
              <span className="text-[#94a3b8]">Build Verification:</span>
              <span className="text-emerald-400 font-bold flex items-center">
                <ShieldCheck className="w-3.5 h-3.5 mr-1" /> {debugResult.verification?.build_status}
              </span>
              <span className="text-[#94a3b8]">Test Verification:</span>
              <span className="text-emerald-400 font-bold flex items-center">
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> {debugResult.verification?.tests_status}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

