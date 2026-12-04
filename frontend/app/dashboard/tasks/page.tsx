"use client";

import React, { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  ChevronDown,
  ChevronRight,
  Loader2,
  Cpu,
  ShieldCheck,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";

interface AgentStep {
  id: number;
  agent_name: string;
  status: string;
  task_description: string;
  output_text?: string | null;
  diff_content?: string | null;
  duration_ms?: number | null;
}

interface AgentTask {
  id: number;
  project_id?: number | null;
  title: string;
  prompt: string;
  status: string;
  complexity?: string | null;
  orchestrator_summary?: string | null;
  verification_status?: string | null;
  verification_notes?: string | null;
  created_at: string;
  steps?: AgentStep[];
}

function TasksPageInner() {
  const searchParams = useSearchParams();
  const focusTaskParam = searchParams.get("task");

  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(
    focusTaskParam ? Number(focusTaskParam) : null
  );
  const [taskDetails, setTaskDetails] = useState<Record<number, AgentTask>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);

  useEffect(() => {
    async function fetchTasks() {
      setLoading(true);
      try {
        const list = await api.get<AgentTask[]>("/api/agents/tasks");
        setTasks(list);
        if (focusTaskParam) {
          const id = Number(focusTaskParam);
          if (!Number.isNaN(id)) loadTaskDetail(id);
        }
      } catch (err: any) {
        toast.error(err.message || "Failed to load agent tasks");
      } finally {
        setLoading(false);
      }
    }
    fetchTasks();
  }, []);

  const loadTaskDetail = async (id: number) => {
    if (taskDetails[id]) return;
    setLoadingDetailId(id);
    try {
      const detail = await api.get<AgentTask>(`/api/agents/tasks/${id}`);
      setTaskDetails((prev) => ({ ...prev, [id]: detail }));
    } catch (err: any) {
      toast.error(err.message || "Failed to load task details");
    } finally {
      setLoadingDetailId(null);
    }
  };

  const toggleExpand = (id: number) => {
    if (expandedTaskId === id) {
      setExpandedTaskId(null);
    } else {
      setExpandedTaskId(id);
      loadTaskDetail(id);
    }
  };

  const badgeStyle = (status: string) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED" || s === "SUCCESS") return "bg-emerald-500/10 text-emerald-400 border-emerald-500/25";
    if (s === "FAILED") return "bg-rose-500/10 text-rose-400 border-rose-500/25";
    if (s === "REQUIRES_ATTENTION") return "bg-amber-500/10 text-amber-400 border-amber-500/25";
    return "bg-blue-500/10 text-blue-400 border-blue-500/25";
  };

  const statusIcon = (status: string) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED" || s === "SUCCESS") return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
    if (s === "FAILED") return <XCircle className="w-4 h-4 text-rose-400" />;
    if (s === "REQUIRES_ATTENTION") return <AlertTriangle className="w-4 h-4 text-amber-400" />;
    return <Clock className="w-4 h-4 text-blue-400" />;
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Agent Execution History</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Inspect persisted multi-agent runs, step timings, diffs, and verification notes.
          </p>
        </div>
        <Link
          href="/dashboard/agents"
          className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>New Orchestration</span>
        </Link>
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          <span>Loading execution history...</span>
        </div>
      ) : tasks.length === 0 ? (
        <div className="p-12 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">No multi-agent tasks have been executed yet.</p>
          <Link
            href="/dashboard/agents"
            className="inline-block px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
          >
            Run Your First Agent Task
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => {
            const isExpanded = expandedTaskId === t.id;
            const detail = taskDetails[t.id] || t;
            const steps = detail.steps || [];

            return (
              <div
                key={t.id}
                className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(t.id)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    )}
                    {statusIcon(t.status)}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">{t.title}</div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5">
                        {new Date(t.created_at).toLocaleString()} {t.complexity ? `• ${t.complexity}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-mono shrink-0 ${badgeStyle(t.status)}`}>
                    {t.status}
                  </span>
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                    {detail.orchestrator_summary && (
                      <div className="text-xs text-[var(--text-secondary)]">{detail.orchestrator_summary}</div>
                    )}

                    {detail.verification_notes && (
                      <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs space-y-1">
                        <div className="font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                          <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
                          <span>Verification ({detail.verification_status})</span>
                        </div>
                        <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{detail.verification_notes}</p>
                      </div>
                    )}

                    {loadingDetailId === t.id ? (
                      <div className="py-4 text-xs text-[var(--text-muted)] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading execution steps...</span>
                      </div>
                    ) : steps.length === 0 ? (
                      <div className="text-xs text-[var(--text-muted)]">No individual steps recorded.</div>
                    ) : (
                      <div className="space-y-2.5">
                        {steps.map((s) => (
                          <div
                            key={s.id}
                            className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                                {statusIcon(s.status)}
                                <span>{s.agent_name}</span>
                                {s.duration_ms != null && (
                                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                    {s.duration_ms}ms
                                  </span>
                                )}
                              </div>
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${badgeStyle(s.status)}`}>
                                {s.status}
                              </span>
                            </div>

                            {s.output_text && (
                              <div className="text-xs text-[var(--text-secondary)] orion-markdown">
                                <ReactMarkdown>{s.output_text}</ReactMarkdown>
                              </div>
                            )}

                            {s.diff_content && (
                              <pre className="p-2.5 rounded bg-[#0b0e14] border border-[var(--border-subtle)] text-[11px] font-mono text-[#e6edf3] overflow-x-auto">
                                {s.diff_content}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[var(--text-muted)]">Loading tasks...</div>}>
      <TasksPageInner />
    </Suspense>
  );
}
