"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import { OrionLogo } from "../components/Logo";
import { ArrowRight, Code2, Cpu, FolderGit2, MessageSquare, ShieldCheck, Terminal } from "lucide-react";

export default function RootPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.push("/dashboard");
    }
  }, [user, loading, router]);

  const capabilities = [
    {
      icon: MessageSquare,
      title: "Context-Aware AI Chat",
      desc: "Streaming multi-turn assistance grounded in your attached documents, project files, and persistent memory.",
    },
    {
      icon: Cpu,
      title: "Multi-Agent Orchestration",
      desc: "Planner, Coding, Debugging, Testing, Review, and Documentation agents with transparent execution logs.",
    },
    {
      icon: Code2,
      title: "Coding Assistant & Diagnostics",
      desc: "Generate, debug, refactor, review, test, and convert code across Python, TypeScript, C++, Java, SQL, and more.",
    },
    {
      icon: FolderGit2,
      title: "Isolated Project Workspaces",
      desc: "Nested project file trees, safe diff previews with automatic backups, and persistent user/project memory.",
    },
    {
      icon: Terminal,
      title: "Sandboxed Execution & Checks",
      desc: "Static AST syntax checks plus container-isolated code execution with explicit limits and honest status reporting.",
    },
    {
      icon: ShieldCheck,
      title: "Double-Engine Verification",
      desc: "Optional independent second-model verification highlights disagreements and uncertainties before you ship.",
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <OrionLogo size="md" />
          <div className="flex items-center gap-3">
            {loading ? (
              <span className="text-xs text-[var(--text-muted)]">Checking session...</span>
            ) : user ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/auth/login"
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  href="/auth/register"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
                >
                  <span>Create Account</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-6 py-16 md:py-24">
        <div className="max-w-3xl space-y-5 mb-14">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Full-Stack AI Development Environment</span>
          </div>

          <h1 className="text-3xl md:text-5xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            Plan, code, debug, and verify software in one workspace.
          </h1>

          <p className="text-base md:text-lg text-[var(--text-secondary)] leading-relaxed">
            Orion AI combines conversational engineering assistance, multi-agent task orchestration, project file management, AST debugging, and persistent memory inside a fast developer-first interface.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href={user ? "/dashboard" : "/auth/register"}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
            >
              <span>{user ? "Go to Workspace" : "Get Started"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href={user ? "/dashboard/coding" : "/auth/login"}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-sm font-medium transition-colors"
            >
              <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>{user ? "Open Coding IDE" : "Sign In"}</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {capabilities.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
              >
                <div className="w-9 h-9 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center text-blue-400">
                  <Icon className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{cap.title}</h2>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{cap.desc}</p>
              </div>
            );
          })}
        </div>
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-5 px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span>Orion AI Platform</span>
          <span>&copy; {new Date().getFullYear()} Orion AI. All rights reserved.</span>
        </div>
      </footer>
    </div>
  );
}
