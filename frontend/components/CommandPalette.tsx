"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Terminal,
  Code2,
  FolderGit2,
  FileText,
  Settings,
  Cpu,
  MessageSquare,
  LayoutDashboard,
  CheckSquare,
  PenTool,
  BarChart3,
  X,
  ChevronRight,
} from "lucide-react";

interface CommandPaletteProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}

const COMMANDS = [
  { id: "overview", title: "Dashboard Overview", category: "Navigation", icon: LayoutDashboard, href: "/dashboard" },
  { id: "chat", title: "AI Chat Console", category: "AI", icon: MessageSquare, href: "/dashboard/chat" },
  { id: "coding", title: "Coding Assistant & IDE", category: "Development", icon: Code2, href: "/dashboard/coding" },
  { id: "agents", title: "Multi-Agent Orchestrator", category: "AI", icon: Cpu, href: "/dashboard/agents" },
  { id: "projects", title: "Projects & Persistent Memory", category: "Workspace", icon: FolderGit2, href: "/dashboard/projects" },
  { id: "files", title: "Knowledge Documents", category: "Workspace", icon: FileText, href: "/dashboard/files" },
  { id: "workspace", title: "Document Templates & Writer", category: "Workspace", icon: PenTool, href: "/dashboard/workspace" },
  { id: "tasks", title: "Agent Execution History", category: "Observability", icon: CheckSquare, href: "/dashboard/tasks" },
  { id: "analytics", title: "Usage & Platform Analytics", category: "Observability", icon: BarChart3, href: "/dashboard/analytics" },
  { id: "terminal", title: "Open IDE Execution Panel", category: "Development", icon: Terminal, href: "/dashboard/coding" },
  { id: "settings", title: "Account & Agent Settings", category: "Preferences", icon: Settings, href: "/dashboard/settings" },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, onOpen, onClose }) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const router = useRouter();

  const filtered = query.trim()
    ? COMMANDS.filter(
        (cmd) =>
          cmd.title.toLowerCase().includes(query.toLowerCase()) ||
          cmd.category.toLowerCase().includes(query.toLowerCase())
      )
    : COMMANDS;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          setQuery("");
          onOpen();
        }
        return;
      }

      if (!isOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter" && filtered[selectedIndex]) {
        e.preventDefault();
        router.push(filtered[selectedIndex].href);
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onOpen, onClose, filtered, selectedIndex, router]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-20 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
          <Search className="w-4 h-4 text-[var(--text-secondary)] mr-3 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page or tool..."
            className="w-full bg-transparent text-[var(--text-primary)] placeholder-[var(--text-muted)] text-sm focus:outline-none"
            autoFocus
          />
          <button
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 hover:bg-[var(--bg-hover)] rounded text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              No matching commands for &quot;{query}&quot;
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const IconComp = cmd.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={cmd.id}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    router.push(cmd.href);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-sm transition-colors ${
                    isSelected
                      ? "bg-blue-600/15 text-[var(--text-primary)] border border-blue-500/30"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] border border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="p-1.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-blue-400">
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">{cmd.title}</div>
                      <div className="text-xs text-[var(--text-muted)]">{cmd.category}</div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>↑↓ Navigate</span>
          <span>Enter Open &bull; Esc Close</span>
        </div>
      </div>
    </div>
  );
};
