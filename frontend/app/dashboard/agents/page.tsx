"use client";

import React from "react";
import Link from "next/link";
import { Cpu, Terminal, ShieldCheck, CheckCircle2, Wrench, AlertTriangle, FileCode, Play, Sparkles } from "lucide-react";

export default function AgentsPage() {
  const agents = [
    {
      name: "ORION Orchestrator",
      type: "Central Coordinator",
      desc: "Decomposes developer intent into structured multi-agent workflows and routes tasks to sub-agents.",
      status: "READY",
      color: "from-violet-600 to-fuchsia-600",
      badge: "Master Agent"
    },
    {
      name: "Coder Agent",
      type: "Code Synthesis & Patching",
      desc: "Generates code, implements requested features, refactors architecture, and creates file diffs.",
      status: "READY",
      color: "from-fuchsia-600 to-pink-600",
      badge: "Code Generation"
    },
    {
      name: "Debugger Agent",
      type: "Root Cause Diagnostics",
      desc: "Analyzes runtime exceptions, stack trace logs, and logic mismatches to generate actionable fixes.",
      status: "READY",
      color: "from-rose-600 to-amber-600",
      badge: "Diagnostics"
    },
    {
      name: "Test Agent",
      type: "Automated Suite Verification",
      desc: "Detects project test frameworks (pytest, jest, npm), runs test suites, and reports pass/fail metrics.",
      status: "READY",
      color: "from-emerald-600 to-teal-600",
      badge: "Quality Assurance"
    },
    {
      name: "Code Review Agent",
      type: "Security & Maintainability",
      desc: "Audits code quality, checks security patterns (JWT, CORS, injection hazards), and suggests optimizations.",
      status: "READY",
      color: "from-cyan-600 to-blue-600",
      badge: "Code Audit"
    },
    {
      name: "File/Project Agent",
      type: "Workspace File Indexing",
      desc: "Scans project tree, parses dependencies, and builds contextual file references for the LLM.",
      status: "READY",
      color: "from-amber-600 to-orange-600",
      badge: "Workspace Context"
    },
    {
      name: "Terminal/Run Agent",
      type: "Safe Command Execution",
      desc: "Executes approved development commands with timeouts, stdout/stderr capture, and process status tracking.",
      status: "READY",
      color: "from-indigo-600 to-purple-600",
      badge: "Command Runner"
    },
    {
      name: "Documentation Agent",
      type: "Technical Documentation",
      desc: "Generates README documentation, API endpoint guides, docstrings, and technical architecture specs.",
      status: "READY",
      color: "from-blue-600 to-violet-600",
      badge: "Docs Generator"
    }
  ];

  return (
    <div className="space-y-6 text-left">
      <div className="flex items-center justify-between border-b border-white/5 pb-4">
        <div>
          <h1 className="text-2xl font-black font-outfit text-white tracking-tight flex items-center gap-2">
            <Cpu className="w-6 h-6 text-emerald-400" /> Specialized Multi-Agent Console
          </h1>
          <p className="text-xs text-white/40 font-semibold mt-0.5">
            Central Orchestrator coordinating 7 specialized AI agents for real software development tasks.
          </p>
        </div>

        <Link
          href="/dashboard/coding"
          className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all"
        >
          <Play className="w-3.5 h-3.5 fill-white" /> Open Code Assistant
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {agents.map((agent, idx) => (
          <div key={idx} className="glass-panel p-5 rounded-3xl border border-white/5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-[9px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-gradient-to-r ${agent.color} text-white shadow-sm`}>
                  {agent.badge}
                </span>
                <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  {agent.status}
                </span>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white font-outfit">{agent.name}</h3>
                <p className="text-[10px] text-violet-400 font-semibold mt-0.5">{agent.type}</p>
              </div>

              <p className="text-xs text-white/50 leading-relaxed font-medium">
                {agent.desc}
              </p>
            </div>

            <div className="pt-3 border-t border-white/5 flex items-center justify-between text-[10px] text-white/40 font-mono">
              <span>Status: Operational</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
