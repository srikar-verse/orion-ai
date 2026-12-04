"use client";

import React, { useEffect, useState } from "react";
import { api } from "../../../services/api";
import { BarChart3, CheckCircle2, XCircle, Loader2, Server } from "lucide-react";
import toast from "react-hot-toast";

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [aRes, hRes] = await Promise.all([
          api.get("/api/user/analytics"),
          api.get("/health").catch(() => null),
        ]);
        setAnalytics(aRes);
        setHealth(hRes);
      } catch (err: any) {
        toast.error(err.message || "Failed to load analytics");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
        <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
        <span>Loading real-time platform metrics...</span>
      </div>
    );
  }

  const counts = analytics?.counts || {};
  const usage = analytics?.usage || {};

  const metrics = [
    { label: "Daily Chats Used", value: `${usage.chat_count ?? 0}${usage.tier === "pro" ? "" : ` / ${usage.chat_limit ?? 20}`}` },
    { label: "Daily Uploads Used", value: `${usage.upload_count ?? 0}${usage.tier === "pro" ? "" : ` / ${usage.upload_limit ?? 5}`}` },
    { label: "Projects", value: counts.projects ?? 0 },
    { label: "Chat Sessions", value: counts.chat_sessions ?? 0 },
    { label: "Total Chat Messages", value: counts.chat_messages ?? 0 },
    { label: "Agent Runs", value: counts.agent_tasks ?? 0 },
    { label: "Completed Agent Tasks", value: counts.completed_tasks ?? 0 },
    { label: "Failed Agent Tasks", value: counts.failed_tasks ?? 0 },
    { label: "Knowledge Files", value: counts.uploaded_documents ?? 0 },
    { label: "Saved Documents", value: counts.saved_documents ?? 0 },
    { label: "Saved Memories", value: counts.memories ?? 0 },
    { label: "Account Tier", value: String(usage.tier || "free").toUpperCase() },
  ];

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h1 className="text-xl font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-blue-400" />
          <span>Usage &amp; System Telemetry</span>
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Live counts directly from your account database and backend health checks.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
        {metrics.map((m) => (
          <div key={m.label} className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="text-xs text-[var(--text-secondary)]">{m.label}</div>
            <div className="text-xl font-semibold text-[var(--text-primary)] mt-1">{m.value}</div>
          </div>
        ))}
      </div>

      {health && (
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Server className="w-4 h-4 text-blue-400" />
            <span>Backend Service Health ({health.status})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between">
              <span>Database Connection</span>
              {health.database?.connected ? (
                <span className="text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Connected</span>
              ) : (
                <span className="text-rose-400 flex items-center gap-1"><XCircle className="w-3.5 h-3.5" /> Unreachable</span>
              )}
            </div>
            <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between">
              <span>Gemini AI Provider</span>
              <span className={health.ai_providers?.gemini_configured ? "text-emerald-400" : "text-amber-400"}>
                {health.ai_providers?.gemini_configured ? "Configured" : "Not configured"}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between">
              <span>OpenAI Secondary Provider</span>
              <span className={health.ai_providers?.openai_configured ? "text-emerald-400" : "text-amber-400"}>
                {health.ai_providers?.openai_configured ? "Configured" : "Not configured"}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between">
              <span>Isolated Docker Sandbox</span>
              <span className={health.sandbox?.execution_enabled ? "text-emerald-400" : "text-amber-400"}>
                {health.sandbox?.execution_enabled ? "Enabled" : "Unavailable on host"}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
