"use client";

import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import {
  Cpu,
  Play,
  Square,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Loader2,
  ShieldCheck,
  ArrowRight,
  FileCode2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";

interface ProjectItem {
  id: number;
  name: string;
  language?: string;
}

interface LiveStep {
  step_id: number;
  agent_name: string;
  status: string;
  desc?: string;
  output?: string;
  diff?: string;
  duration_ms?: number;
}

const AGENT_ROLES = [
  { name: "Planner Agent", role: "Analyzes complexity, dependencies, and selects minimal required agents." },
  { name: "Coding Agent", role: "Reads project files and produces targeted implementation patches & diffs." },
  { name: "Debugging Agent", role: "Parses stacktraces, runs AST checks, and pinpoints root causes." },
  { name: "Testing Agent", role: "Validates syntax/AST and executes tests in isolated sandbox when available." },
  { name: "Review Agent", role: "Audits proposed changes for security, edge cases, and requirement compliance." },
  { name: "Documentation Agent", role: "Generates technical documentation and summarizes design decisions." },
];

export default function AgentsPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [prompt, setPrompt] = useState("");
  const [doubleVerify, setDoubleVerify] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [taskId, setTaskId] = useState<number | null>(null);
  const [taskStatus, setTaskStatus] = useState<string>("IDLE");
  const [summary, setSummary] = useState<string>("");
  const [steps, setSteps] = useState<LiveStep[]>([]);
  const [verification, setVerification] = useState<any>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api.get<ProjectItem[]>("/api/projects")
      .then((list) => {
        setProjects(list);
        if (list.length > 0) setSelectedProjectId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsRunning(false);
    setTaskStatus("REQUIRES_ATTENTION");
  };

  const handleRunOrchestration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isRunning) return;

    setIsRunning(true);
    setTaskId(null);
    setTaskStatus("WAITING");
    setSummary("Dispatching request to Planner Agent...");
    setSteps([]);
    setVerification(null);

    const controller = new AbortController();
    abortRef.current = controller;

    await api.streamSSE(
      "/api/agents/orchestrate",
      {
        prompt: prompt.trim(),
        project_id: selectedProjectId,
        double_verify: doubleVerify,
      },
      {
        signal: controller.signal,
        onEvent: (ev: any) => {
          if (ev.event === "orchestrator_start") {
            setTaskId(ev.task_id);
            setTaskStatus(ev.status || "PLANNING");
            setSummary(ev.summary || "");
          } else if (ev.event === "agent_step") {
            setSteps((prev) => {
              const existingIdx = prev.findIndex((s) => s.step_id === ev.step_id);
              const updated: LiveStep = {
                step_id: ev.step_id,
                agent_name: ev.agent_name,
                status: ev.status,
                desc: ev.desc ?? prev[existingIdx]?.desc,
                output: ev.output ?? prev[existingIdx]?.output,
                diff: ev.diff ?? prev[existingIdx]?.diff,
                duration_ms: ev.duration_ms ?? prev[existingIdx]?.duration_ms,
              };
              if (existingIdx >= 0) {
                const clone = [...prev];
                clone[existingIdx] = updated;
                return clone;
              }
              return [...prev, updated];
            });
          } else if (ev.event === "complete") {
            setTaskStatus(ev.status || "COMPLETED");
            setSummary(ev.summary || "Orchestration finished.");
            if (ev.verification) setVerification(ev.verification);
          }
        },
        onDone: () => {
          setIsRunning(false);
          abortRef.current = null;
        },
        onError: (err) => {
          setIsRunning(false);
          setTaskStatus("FAILED");
          setSummary(err.message);
          toast.error(err.message);
          abortRef.current = null;
        },
      }
    );
  };

  const renderStatusIcon = (status: string) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED" || s === "SUCCESS") return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
    if (s === "FAILED") return <XCircle className="w-4 h-4 text-rose-400" />;
    if (s === "REQUIRES_ATTENTION") return <AlertTriangle className="w-4 h-4 text-amber-400" />;
    if (s === "RUNNING" || s === "PLANNING") return <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />;
    return <Clock className="w-4 h-4 text-[var(--text-muted)]" />;
  };

  const badgeStyle = (status: string) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED" || s === "SUCCESS") return "bg-emerald-500/10 text-emerald-400 border-emerald-500/25";
    if (s === "FAILED") return "bg-rose-500/10 text-rose-400 border-rose-500/25";
    if (s === "REQUIRES_ATTENTION") return "bg-amber-500/10 text-amber-400 border-amber-500/25";
    return "bg-blue-500/10 text-blue-400 border-blue-500/25";
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Cpu className="w-5 h-5 text-blue-400" />
            <span>Multi-Agent Orchestrator</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Delegate software tasks to the Planner, Coding, Debugging, Testing, Review, and Documentation agents.
          </p>
        </div>
        <Link
          href="/dashboard/tasks"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium"
        >
          <span>View Task History</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Task Prompt Form */}
      <form
        onSubmit={handleRunOrchestration}
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Target Project Workspace
            </label>
            <select
              value={selectedProjectId ?? ""}
              onChange={(e) => setSelectedProjectId(e.target.value ? Number(e.target.value) : null)}
              className="w-full px-3 py-2 rounded-lg text-xs orion-input"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.language || "python"})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => setDoubleVerify((v) => !v)}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                doubleVerify
                  ? "bg-emerald-600/15 border-emerald-500/35 text-emerald-400"
                  : "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Double-Engine Verification: {doubleVerify ? "Enabled" : "Disabled"}</span>
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Engineering Task Description
          </label>
          <textarea
            rows={3}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what to build, debug, test, or document in the selected project..."
            className="w-full px-3.5 py-2.5 rounded-lg text-sm orion-input resize-y"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[var(--text-muted)]">
            Simple tasks invoke only necessary agents; complex tasks trigger full planning, coding, testing &amp; review.
          </span>

          {isRunning ? (
            <button
              type="button"
              onClick={handleStop}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop Stream</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim()}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Run Orchestration</span>
            </button>
          )}
        </div>
      </form>

      {/* Live Execution Feed */}
      {(steps.length > 0 || taskStatus !== "IDLE") && (
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {renderStatusIcon(taskStatus)}
              <span>Orchestration Run {taskId ? `#${taskId}` : ""}</span>
            </div>
            <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${badgeStyle(taskStatus)}`}>
              {taskStatus}
            </span>
          </div>

          {summary && (
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
              {summary}
            </div>
          )}

          <div className="p-4 space-y-3">
            {steps.map((step) => (
              <div
                key={step.step_id}
                className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {renderStatusIcon(step.status)}
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{step.agent_name}</span>
                    {step.duration_ms !== undefined && (
                      <span className="text-[11px] font-mono text-[var(--text-muted)]">
                        {step.duration_ms}ms
                      </span>
                    )}
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${badgeStyle(step.status)}`}>
                    {step.status}
                  </span>
                </div>

                {step.desc && <div className="text-xs text-[var(--text-secondary)]">{step.desc}</div>}

                {step.output && (
                  <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs orion-markdown">
                    <ReactMarkdown>{step.output}</ReactMarkdown>
                  </div>
                )}

                {step.diff && (
                  <div className="rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[#0b0e14]">
                    <div className="px-3 py-1.5 bg-[#161b22] border-b border-[var(--border-subtle)] text-[11px] font-mono text-blue-400 flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>Proposed Unified Diff</span>
                    </div>
                    <pre className="p-3 text-xs font-mono text-[#e6edf3] overflow-x-auto max-h-64">
                      {step.diff}
                    </pre>
                  </div>
                )}
              </div>
            ))}

            {verification && (
              <div className="p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs space-y-1">
                <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-400" />
                  <span>
                    Double-Engine Verification:{" "}
                    {verification.verified
                      ? `Verified by ${verification.secondary_provider}`
                      : "Single-Engine Only"}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{verification.notes}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Agent Capabilities Grid */}
      <div>
        <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Specialized Agent Roles</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {AGENT_ROLES.map((ag) => (
            <div key={ag.name} className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-primary)]">{ag.name}</div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{ag.role}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
