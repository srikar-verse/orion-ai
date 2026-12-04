"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { Cpu, Terminal, ShieldCheck, Bug, Code2, FolderGit2, Activity, Zap } from "lucide-react";

interface AgentNode {
  id: string;
  label: string;
  role: string;
  angle: number;
  icon: any;
  color: string;
}

const AGENT_NODES: AgentNode[] = [
  { id: "orchestrator", label: "Orchestrator", role: "Task Routing", angle: 0, icon: Cpu, color: "#00F0FF" },
  { id: "coder", label: "Coder Agent", role: "Synthesis", angle: 51, icon: Code2, color: "#3B82F6" },
  { id: "debugger", label: "Debugger", role: "Diagnostics", angle: 102, icon: Bug, color: "#F59E0B" },
  { id: "test", label: "Test QA", role: "Verification", angle: 153, icon: ShieldCheck, color: "#10B981" },
  { id: "review", label: "Code Audit", role: "Security", angle: 204, icon: Zap, color: "#8B5CF6" },
  { id: "file", label: "Workspace Indexer", role: "Context", angle: 255, icon: FolderGit2, color: "#06B6D4" },
  { id: "terminal", label: "Terminal Agent", role: "Execution", angle: 306, icon: Terminal, color: "#38BDF8" },
];

export const CentralOrionVisual: React.FC = () => {
  const [activeNode, setActiveNode] = useState<string | null>("orchestrator");

  return (
    <div className="relative w-full h-[360px] flex items-center justify-center overflow-hidden rounded-xl bg-gradient-to-b from-[#071525]/90 via-[#0b1f33]/80 to-[#050a14]/90 border border-[#00F0FF]/20 shadow-[0_0_30px_rgba(0,240,255,0.08)]">
      
      {/* Background Cyber Grid & Scanline */}
      <div className="absolute inset-0 orion-bg-grid opacity-30 pointer-events-none" />
      <div className="absolute inset-0 bg-radial from-transparent via-[#050a14]/50 to-[#050a14] pointer-events-none" />

      {/* Top HUD Status Banner */}
      <div className="absolute top-3 left-4 right-4 flex items-center justify-between font-mono text-[10px] text-[#94a3b8] z-20 pointer-events-none">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#00F0FF] animate-ping" />
          <span className="text-[#00F0FF] font-bold tracking-widest uppercase">ORION MULTI-AGENT NEURAL MATRIX</span>
        </div>
        <div className="hidden sm:flex items-center gap-4 text-[#64748b]">
          <span>SYNAPSE: 100% OPERATIONAL</span>
          <span className="text-emerald-400 font-bold">LATENCY: 1.2ms</span>
        </div>
      </div>

      {/* SVG Canvas for Interconnected Energy Lines */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none z-0">
        <defs>
          <linearGradient id="cyan-blue-line" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.2" />
          </linearGradient>
          <filter id="glow-cyan" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Center to Nodes Energy Lines */}
        {AGENT_NODES.map((node) => {
          const rad = (node.angle * Math.PI) / 180;
          const radius = 135;
          const cx = 200; // Relative SVG viewBox scaling
          const cy = 180;
          // Approximate layout coords
          return (
            <g key={node.id}>
              <line
                x1="50%"
                y1="50%"
                x2={`${50 + (radius / 3.8) * Math.cos(rad)}%`}
                y2={`${50 + (radius / 3.8) * Math.sin(rad)}%`}
                stroke="url(#cyan-blue-line)"
                strokeWidth={activeNode === node.id ? "2" : "1"}
                strokeDasharray={activeNode === node.id ? "none" : "3 3"}
                className="transition-all duration-300"
              />
            </g>
          );
        })}
      </svg>

      {/* Central Rotating Orbital Rings */}
      <div className="relative flex items-center justify-center z-10">
        
        {/* Ring 1 - Outer Pulsing Cyan Ring */}
        <div className="absolute w-[290px] h-[290px] rounded-full border border-[#00F0FF]/20 animate-orion-orbit pointer-events-none">
          <div className="absolute -top-1 left-1/2 w-2.5 h-2.5 rounded-full bg-[#00F0FF] shadow-[0_0_10px_#00F0FF]" />
          <div className="absolute -bottom-1 left-1/2 w-2 h-2 rounded-full bg-[#3B82F6] shadow-[0_0_8px_#3B82F6]" />
        </div>

        {/* Ring 2 - Reverse Outer Blue Ring */}
        <div className="absolute w-[230px] h-[230px] rounded-full border border-[#3B82F6]/30 border-dashed animate-orion-orbit-reverse pointer-events-none">
          <div className="absolute top-1/2 -right-1 w-2 h-2 rounded-full bg-[#8B5CF6] shadow-[0_0_8px_#8B5CF6]" />
        </div>

        {/* Ring 3 - Inner Glowing Core Aura */}
        <div className="absolute w-[150px] h-[150px] rounded-full bg-[#00F0FF]/10 blur-xl animate-orion-pulse pointer-events-none" />

        {/* CENTRAL ORION CORE SPHERE */}
        <motion.div 
          whileHover={{ scale: 1.08 }}
          className="relative w-28 h-28 rounded-full bg-gradient-to-tr from-[#050a14] via-[#071525] to-[#0b1f33] border-2 border-[#00F0FF] shadow-[0_0_35px_rgba(0,240,255,0.4)] flex flex-col items-center justify-center cursor-pointer z-20 group"
          onClick={() => setActiveNode("orchestrator")}
        >
          {/* Inner Glowing Tetrahedron Sparkle */}
          <div className="w-10 h-10 rounded-full bg-[#00F0FF]/20 border border-[#00F0FF]/40 flex items-center justify-center group-hover:bg-[#00F0FF]/30 transition-colors">
            <Cpu className="w-6 h-6 text-[#00F0FF] animate-pulse" />
          </div>

          <span className="font-extrabold text-[11px] text-white tracking-widest font-mono mt-1 group-hover:text-[#00F0FF] transition-colors">
            ORION
          </span>
          <span className="text-[9px] font-mono text-[#00F0FF] font-bold tracking-widest uppercase">
            CORE
          </span>
        </motion.div>

        {/* SUB-AGENT ORBITAL NODES */}
        {AGENT_NODES.map((node) => {
          const rad = (node.angle * Math.PI) / 180;
          const radius = 135; // px distance from center
          const x = Math.cos(rad) * radius;
          const y = Math.sin(rad) * radius;
          const Icon = node.icon;
          const isActive = activeNode === node.id;

          return (
            <motion.div
              key={node.id}
              style={{
                position: "absolute",
                transform: `translate(${x}px, ${y}px)`,
              }}
              whileHover={{ scale: 1.15 }}
              onClick={() => setActiveNode(node.id)}
              className={`z-20 cursor-pointer flex flex-col items-center transition-all ${
                isActive ? "scale-110" : "opacity-85 hover:opacity-100"
              }`}
            >
              <div 
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all shadow-lg ${
                  isActive
                    ? "bg-[#0b1f33] border-2 border-[#00F0FF] text-[#00F0FF] shadow-[0_0_20px_rgba(0,240,255,0.5)]"
                    : "bg-[#071525]/90 border border-[#00F0FF]/25 text-[#94a3b8] hover:text-white hover:border-[#00F0FF]/60"
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>

              <span className={`text-[10px] font-mono font-bold mt-1 px-1.5 py-0.5 rounded bg-[#050a14]/90 border ${
                isActive 
                  ? "border-[#00F0FF]/50 text-[#00F0FF]" 
                  : "border-[#00F0FF]/10 text-[#94a3b8]"
              }`}>
                {node.label}
              </span>
            </motion.div>
          );
        })}

      </div>

      {/* Bottom HUD Active Node Details */}
      <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between font-mono text-[10px] text-[#94a3b8] z-20">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[#00F0FF]" />
          <span>ACTIVE MODULE: <strong className="text-white uppercase">{activeNode || "ALL SYSTEM NODES"}</strong></span>
        </div>
        <div className="text-[#00F0FF] font-bold">
          STATUS: READY ◈ MULTI-AGENT PIPELINE ENFORCED
        </div>
      </div>

    </div>
  );
};

export default CentralOrionVisual;
