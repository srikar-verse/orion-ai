"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../services/api";
import { 
  MessageSquare, 
  Terminal, 
  Cpu, 
  FolderGit2, 
  ArrowRight, 
  Clock,
  CheckCircle2,
  Activity
} from "lucide-react";

interface ChatSession {
  id: number;
  title: string;
  created_at: string;
}

interface AgentTask {
  id: number;
  title: string;
  status: string;
  orchestrator_summary: string;
  created_at: string;
}

export default function DashboardHome() {
  const { user } = useAuth();
  const [recentSessions, setRecentSessions] = useState<ChatSession[]>([]);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      try {
        const [sessionsData, tasksData] = await Promise.all([
          api.get("/api/chat/sessions").catch(() => []),
          api.get("/api/agents/tasks").catch(() => [])
        ]);
        if (sessionsData) setRecentSessions(sessionsData.slice(0, 4));
        if (tasksData) setAgentTasks(tasksData.slice(0, 4));
      } catch (err: any) {
        console.error("Dashboard data load error:", err);
      } finally {
        setLoading(false);
      }
    }
    loadDashboardData();
  }, []);

  return (
    <div className="space-y-10 text-left max-w-6xl mx-auto">
      
      {/* Header */}
      <div className="py-3 border-b border-[#2A2A2A] pb-6">
        <h1 className="text-2xl font-semibold text-[#F5F5F5] tracking-tight font-sans">
          Good afternoon, {user?.username || "Developer"}
        </h1>
        <p className="text-base text-[#A3A3A3] mt-2 font-normal">
          What would you like to build today?
        </p>
      </div>

      {/* 4 Minimal Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        
        {/* Card 1: AI Chat */}
        <Link 
          href="/dashboard/chat"
          className="group bg-[#1C1C1C] border border-[#2A2A2A] hover:border-[#404040] p-6 rounded-xl transition-colors flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center text-[#F5F5F5]">
              <MessageSquare className="w-5 h-5 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F5F5] group-hover:text-white transition-colors">
                AI Chat
              </h3>
              <p className="text-sm text-[#A3A3A3] font-normal mt-1.5 leading-relaxed">
                Conversational assistant with SSE response streaming.
              </p>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between text-sm font-medium text-[#A3A3A3] group-hover:text-[#F5F5F5]">
            <span>Start Chat</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </Link>

        {/* Card 2: Code Assistant */}
        <Link 
          href="/dashboard/coding"
          className="group bg-[#1C1C1C] border border-[#2A2A2A] hover:border-[#404040] p-6 rounded-xl transition-colors flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center text-[#F5F5F5]">
              <Terminal className="w-5 h-5 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F5F5] group-hover:text-white transition-colors">
                Code Assistant
              </h3>
              <p className="text-sm text-[#A3A3A3] font-normal mt-1.5 leading-relaxed">
                Workspace controller for file edits, debugging & tests.
              </p>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between text-sm font-medium text-[#A3A3A3] group-hover:text-[#F5F5F5]">
            <span>Launch IDE</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </Link>

        {/* Card 3: Active Agents */}
        <Link 
          href="/dashboard/agents"
          className="group bg-[#1C1C1C] border border-[#2A2A2A] hover:border-[#404040] p-6 rounded-xl transition-colors flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center text-[#F5F5F5]">
              <Cpu className="w-5 h-5 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F5F5] group-hover:text-white transition-colors">
                Active Agents
              </h3>
              <p className="text-sm text-[#A3A3A3] font-normal mt-1.5 leading-relaxed">
                7 Specialized agents ready for orchestration.
              </p>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between text-sm font-medium text-[#A3A3A3] group-hover:text-[#F5F5F5]">
            <span>Inspect Agents</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </Link>

        {/* Card 4: Recent Projects */}
        <Link 
          href="/dashboard/projects"
          className="group bg-[#1C1C1C] border border-[#2A2A2A] hover:border-[#404040] p-6 rounded-xl transition-colors flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center text-[#F5F5F5]">
              <FolderGit2 className="w-5 h-5 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F5F5] group-hover:text-white transition-colors">
                Projects
              </h3>
              <p className="text-sm text-[#A3A3A3] font-normal mt-1.5 leading-relaxed">
                Local repository workspace: <span className="font-mono text-[#F5F5F5]">orion-ai</span>
              </p>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between text-sm font-medium text-[#A3A3A3] group-hover:text-[#F5F5F5]">
            <span>Explore Tree</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </Link>

      </div>

      {/* Grid Section: Activity & Recent Data */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left Column: Recent Conversations & Tasks */}
        <div className="lg:col-span-7 space-y-8">
          
          {/* Recent Conversations */}
          <div className="bg-[#1C1C1C] border border-[#2A2A2A] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#A3A3A3] uppercase tracking-wider flex items-center gap-2">
                <MessageSquare className="w-4 h-4" /> Recent Conversations
              </h3>
              <Link href="/dashboard/chat" className="text-sm text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors">
                View All
              </Link>
            </div>

            <div className="space-y-3">
              {recentSessions.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#737373]">
                  No previous conversations found.
                </div>
              ) : (
                recentSessions.map((session) => (
                  <Link
                    key={session.id}
                    href="/dashboard/chat"
                    className="flex items-center justify-between p-4 rounded-lg bg-[#141414] hover:bg-[#212121] border border-[#262626] transition-colors group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MessageSquare className="w-4.5 h-4.5 text-[#A3A3A3] shrink-0 stroke-[1.75]" />
                      <div className="min-w-0">
                        <h4 className="text-sm font-medium text-[#F5F5F5] truncate group-hover:text-white">
                          {session.title}
                        </h4>
                        <p className="text-xs text-[#737373] mt-1">
                          {new Date(session.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#737373] group-hover:text-[#F5F5F5] transition-colors shrink-0" />
                  </Link>
                ))
              )}
            </div>
          </div>

          {/* Recent Coding Tasks */}
          <div className="bg-[#1C1C1C] border border-[#2A2A2A] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#A3A3A3] uppercase tracking-wider flex items-center gap-2">
                <Terminal className="w-4 h-4" /> Recent Coding Tasks
              </h3>
              <Link href="/dashboard/coding" className="text-sm text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors">
                Open Assistant
              </Link>
            </div>

            <div className="space-y-3">
              {[
                { title: "Fix Google Login Authentication Flow", status: "Completed", agent: "Coder & Debugger", time: "Just now" },
                { title: "Run Automated Test Suite (verify_backend.py)", status: "Completed", agent: "Test Agent", time: "10m ago" },
                { title: "Scan Workspace Directory Tree & Dependencies", status: "Completed", agent: "File Agent", time: "1h ago" }
              ].map((task, idx) => (
                <div key={idx} className="p-4 rounded-lg bg-[#141414] border border-[#262626] flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <h4 className="font-medium text-[#F5F5F5] truncate">{task.title}</h4>
                    <p className="text-xs text-[#737373] mt-1">Handled by {task.agent} • {task.time}</p>
                  </div>
                  <span className="text-xs font-medium text-emerald-400 shrink-0">
                    {task.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Column: Agent Status Pipeline */}
        <div className="lg:col-span-5">
          <div className="bg-[#1C1C1C] border border-[#2A2A2A] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#A3A3A3] uppercase tracking-wider flex items-center gap-2">
                <Cpu className="w-4 h-4" /> Agent Status
              </h3>
              <span className="text-xs font-medium text-[#A3A3A3]">
                7 Agents Ready
              </span>
            </div>

            <div className="space-y-3">
              {[
                { name: "ORION Orchestrator", status: "Ready", desc: "Coordinating task pipelines" },
                { name: "Coder Agent", status: "Ready", desc: "Code generation & diff creation" },
                { name: "Debugger Agent", status: "Ready", desc: "Stack trace analysis & fixes" },
                { name: "Test Agent", status: "Ready", desc: "Test suite runner (pytest/npm)" },
                { name: "Code Review Agent", status: "Ready", desc: "Security & quality audit" },
                { name: "File/Project Agent", status: "Ready", desc: "Workspace tree indexer" },
                { name: "Terminal Agent", status: "Ready", desc: "Safe process execution service" }
              ].map((agent, idx) => (
                <div key={idx} className="flex items-center justify-between p-3.5 rounded-lg bg-[#141414] border border-[#262626] text-sm">
                  <div className="min-w-0">
                    <span className="font-medium text-[#F5F5F5] block truncate">{agent.name}</span>
                    <span className="text-xs text-[#737373] block truncate mt-0.5">{agent.desc}</span>
                  </div>
                  <span className="text-xs font-medium text-[#A3A3A3] shrink-0">
                    {agent.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}
