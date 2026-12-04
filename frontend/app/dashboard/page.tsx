"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../services/api";
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Cpu,
  FolderGit2,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  AlertCircle,
  Clock,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

interface ChatSessionItem {
  id: number;
  title: string;
  updated_at: string;
}

interface ProjectItem {
  id: number;
  name: string;
  language?: string;
  description?: string;
  updated_at: string;
}

interface AgentTaskItem {
  id: number;
  title: string;
  status: string;
  complexity?: string;
  created_at: string;
}

interface AnalyticsSummary {
  usage: {
    chat_count: number;
    upload_count: number;
    chat_limit: number;
    upload_limit: number;
    tier: string;
  };
  counts: {
    projects: number;
    chat_sessions: number;
    chat_messages: number;
    agent_tasks: number;
    completed_tasks: number;
    failed_tasks: number;
    uploaded_documents: number;
    saved_documents: number;
    memories: number;
  };
}

export default function DashboardHome() {
  const { user } = useAuth();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [tasks, setTasks] = useState<AgentTaskItem[]>([]);

  const [quickPrompt, setQuickPrompt] = useState("");
  const [creatingChat, setCreatingChat] = useState(false);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [newProjLang, setNewProjLang] = useState("python");
  const [newProjDesc, setNewProjDesc] = useState("");
  const [creatingProj, setCreatingProj] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const [analyticsRes, sessionsRes, projectsRes, tasksRes] = await Promise.all([
        api.get<AnalyticsSummary>("/api/user/analytics").catch(() => null),
        api.get<ChatSessionItem[]>("/api/chat/sessions").catch(() => []),
        api.get<ProjectItem[]>("/api/projects").catch(() => []),
        api.get<AgentTaskItem[]>("/api/agents/tasks").catch(() => []),
      ]);
      if (analyticsRes) setAnalytics(analyticsRes);
      setSessions(Array.isArray(sessionsRes) ? sessionsRes : []);
      setProjects(Array.isArray(projectsRes) ? projectsRes : []);
      setTasks(Array.isArray(tasksRes) ? tasksRes : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleQuickChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickPrompt.trim();
    if (!q || creatingChat) return;
    setCreatingChat(true);
    try {
      const session = await api.post("/api/chat/sessions", {
        title: q.slice(0, 50),
      });
      router.push(`/dashboard/chat?session=${session.id}&prompt=${encodeURIComponent(q)}`);
    } catch (err: any) {
      toast.error(err.message || "Could not start chat");
      setCreatingChat(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim() || creatingProj) return;
    setCreatingProj(true);
    try {
      const created = await api.post<ProjectItem>("/api/projects", {
        name: newProjName.trim(),
        language: newProjLang,
        description: newProjDesc.trim(),
        initialize_starter: true,
      });
      toast.success(`Project "${created.name}" created`);
      setNewProjName("");
      setNewProjDesc("");
      setShowNewProject(false);
      await loadDashboard();
    } catch (err: any) {
      toast.error(err.message || "Failed to create project");
    } finally {
      setCreatingProj(false);
    }
  };

  const formatTime = (iso?: string) => {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  };

  const statusBadge = (status: string) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED" || s === "SUCCESS") {
      return "bg-emerald-500/10 text-emerald-400 border-emerald-500/25";
    }
    if (s === "FAILED") {
      return "bg-rose-500/10 text-rose-400 border-rose-500/25";
    }
    if (s === "REQUIRES_ATTENTION") {
      return "bg-amber-500/10 text-amber-400 border-amber-500/25";
    }
    return "bg-blue-500/10 text-blue-400 border-blue-500/25";
  };

  const usage = analytics?.usage;
  const counts = analytics?.counts;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Greeting & Quick Actions Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">
            Welcome back, {user?.username || "Developer"}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
            {user?.email} &bull;{" "}
            <span className="uppercase font-mono text-xs text-blue-400">{user?.tier || "free"} plan</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowNewProject(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </button>
          <Link
            href="/dashboard/coding"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-blue-400" />
            <span>Coding IDE</span>
          </Link>
          <Link
            href="/dashboard/agents"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Run Agent Task</span>
          </Link>
        </div>
      </div>

      {/* Quick AI Chat Launcher */}
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5">
        <form onSubmit={handleQuickChat} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus-within:border-blue-500">
            <MessageSquare className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder="Ask Orion AI to explain code, design an endpoint, or debug an error..."
              className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!quickPrompt.trim() || creatingChat}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 transition-colors"
          >
            {creatingChat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Start Chat</span>
          </button>
        </form>
      </div>

      {/* Real Usage & Account Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <div className="text-xs text-[var(--text-secondary)]">Daily AI Requests</div>
          <div className="text-xl font-semibold mt-1 text-[var(--text-primary)]">
            {loading ? "—" : usage ? `${usage.chat_count}${usage.tier === "pro" ? "" : ` / ${usage.chat_limit}`}` : "0"}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {usage?.tier === "pro" ? "Unlimited on Pro" : "Resets daily (UTC)"}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <div className="text-xs text-[var(--text-secondary)]">Projects</div>
          <div className="text-xl font-semibold mt-1 text-[var(--text-primary)]">
            {loading ? "—" : counts?.projects ?? projects.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {counts?.memories ?? 0} saved memories
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <div className="text-xs text-[var(--text-secondary)]">Conversations</div>
          <div className="text-xl font-semibold mt-1 text-[var(--text-primary)]">
            {loading ? "—" : counts?.chat_sessions ?? sessions.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {counts?.chat_messages ?? 0} total messages
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <div className="text-xs text-[var(--text-secondary)]">Agent Runs</div>
          <div className="text-xl font-semibold mt-1 text-[var(--text-primary)]">
            {loading ? "—" : counts?.agent_tasks ?? tasks.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {counts ? `${counts.completed_tasks} completed` : "Tracked in SQLite/PG"}
          </div>
        </div>
      </div>

      {/* Main Content Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Projects */}
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <FolderGit2 className="w-4 h-4 text-blue-400" />
              <span>Recent Projects</span>
            </div>
            <Link href="/dashboard/projects" className="text-xs text-blue-400 hover:underline flex items-center gap-1">
              <span>Manage</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-3 space-y-2 flex-1">
            {loading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">Loading projects...</div>
            ) : projects.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">No projects yet.</p>
                <button
                  onClick={() => setShowNewProject(true)}
                  className="text-xs text-blue-400 hover:underline"
                >
                  Create your first project
                </button>
              </div>
            ) : (
              projects.slice(0, 5).map((proj) => (
                <Link
                  key={proj.id}
                  href={`/dashboard/coding?project=${proj.id}`}
                  className="block p-3 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">{proj.name}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      {proj.language || "python"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1 truncate">
                    {proj.description || "Open in Coding IDE"}
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Recent Conversations */}
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="w-4 h-4 text-blue-400" />
              <span>Recent Conversations</span>
            </div>
            <Link href="/dashboard/chat" className="text-xs text-blue-400 hover:underline flex items-center gap-1">
              <span>All Chats</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-3 space-y-2 flex-1">
            {loading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">Loading conversations...</div>
            ) : sessions.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">No conversations yet.</p>
                <Link href="/dashboard/chat" className="text-xs text-blue-400 hover:underline">
                  Start a conversation
                </Link>
              </div>
            ) : (
              sessions.slice(0, 5).map((s) => (
                <Link
                  key={s.id}
                  href={`/dashboard/chat?session=${s.id}`}
                  className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors"
                >
                  <span className="text-xs font-medium text-[var(--text-primary)] truncate">{s.title}</span>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0">{formatTime(s.updated_at)}</span>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Agent Activity & Recent Tasks */}
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="w-4 h-4 text-blue-400" />
              <span>Agent Activity</span>
            </div>
            <Link href="/dashboard/tasks" className="text-xs text-blue-400 hover:underline flex items-center gap-1">
              <span>Task Log</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-3 space-y-2 flex-1">
            {loading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">Loading agent tasks...</div>
            ) : tasks.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">No agent tasks executed yet.</p>
                <Link href="/dashboard/agents" className="text-xs text-blue-400 hover:underline">
                  Launch Multi-Agent Orchestrator
                </Link>
              </div>
            ) : (
              tasks.slice(0, 5).map((t) => (
                <Link
                  key={t.id}
                  href={`/dashboard/tasks?task=${t.id}`}
                  className="block p-3 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">{t.title}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono shrink-0 ${statusBadge(t.status)}`}>
                      {t.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-1">
                    <Clock className="w-3 h-3" />
                    <span>{formatTime(t.created_at)}</span>
                    {t.complexity && <span>&bull; {t.complexity}</span>}
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Create Project Modal */}
      {showNewProject && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" onClick={() => setShowNewProject(false)}>
          <div
            className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-sm font-semibold">Create New Project</span>
              <button onClick={() => setShowNewProject(false)} className="p-1 rounded hover:bg-[var(--bg-hover)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="e.g. FastAPI Auth Service"
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Primary Language</label>
                <select
                  value={newProjLang}
                  onChange={(e) => setNewProjLang(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input"
                >
                  <option value="python">Python</option>
                  <option value="typescript">TypeScript</option>
                  <option value="javascript">JavaScript</option>
                  <option value="html">HTML / CSS</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Brief summary of project goals..."
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewProject(false)}
                  className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingProj}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                >
                  {creatingProj ? "Creating..." : "Create Project"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
