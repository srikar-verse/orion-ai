"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import { CheckSquare, Terminal, Clock, CheckCircle2, AlertCircle, Play, ChevronRight } from "lucide-react";
import toast from "react-hot-toast";

interface AgentTask {
  id: number;
  title: string;
  prompt: string;
  status: string;
  orchestrator_summary: string;
  created_at: string;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadTasks() {
      try {
        const res = await api.get("/api/agents/tasks");
        setTasks(res || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadTasks();
  }, []);

  return (
    <div className="space-y-6 text-left">
      <div className="flex items-center justify-between border-b border-white/5 pb-4">
        <div>
          <h1 className="text-2xl font-black font-outfit text-white tracking-tight flex items-center gap-2">
            <CheckSquare className="w-6 h-6 text-violet-400" /> Multi-Agent Execution History
          </h1>
          <p className="text-xs text-white/40 font-semibold mt-0.5">
            Log of all agent tasks, orchestrator plans, and sub-agent step outputs.
          </p>
        </div>

        <Link
          href="/dashboard/coding"
          className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all"
        >
          <Play className="w-3.5 h-3.5 fill-white" /> New Orchestrator Task
        </Link>
      </div>

      {/* Task List */}
      <div className="space-y-3">
        {tasks.length === 0 ? (
          <div className="glass-panel p-12 rounded-3xl text-center space-y-3 border border-white/5">
            <CheckSquare className="w-10 h-10 text-white/20 mx-auto" />
            <h3 className="text-sm font-bold text-white font-outfit">No Agent Tasks Found</h3>
            <p className="text-xs text-white/40 max-w-sm mx-auto font-medium">
              Run a multi-agent prompt inside the Code Assistant to generate task execution history.
            </p>
            <Link
              href="/dashboard/coding"
              className="inline-flex items-center gap-2 px-4 py-2 bg-violet-600 text-white text-xs font-bold rounded-xl mt-2"
            >
              Open Code Assistant
            </Link>
          </div>
        ) : (
          tasks.map((task) => (
            <div key={task.id} className="glass-panel p-5 rounded-3xl border border-white/5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-violet-600/10 text-violet-400 flex items-center justify-center font-bold text-xs font-mono">
                    #{task.id}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white font-outfit">{task.title}</h3>
                    <p className="text-[10px] text-white/40 flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" /> {new Date(task.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                <span className={`text-[9px] font-bold px-2.5 py-1 rounded-full border ${
                  task.status === "SUCCESS" ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400" :
                  task.status === "RUNNING" ? "bg-amber-500/10 border-amber-500/20 text-amber-400" : "bg-white/5 border-white/10 text-white/60"
                }`}>
                  {task.status}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#0c091f] border border-white/5 text-xs text-white/70 font-medium">
                <p className="text-[10px] text-violet-400 font-bold uppercase tracking-wider mb-1">Orchestrator Summary</p>
                <p>{task.orchestrator_summary || "Orchestration completed successfully."}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
