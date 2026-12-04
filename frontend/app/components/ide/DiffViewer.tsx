"use client";

import React from "react";
import { X, Check, AlertCircle } from "lucide-react";

interface DiffViewerProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: () => void;
  targetFile: string;
  explanation: string;
  originalCode: string;
  proposedCode: string;
  isApplying?: boolean;
}

export default function DiffViewer({
  isOpen,
  onClose,
  onApply,
  targetFile,
  explanation,
  originalCode,
  proposedCode,
  isApplying = false,
}: DiffViewerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold text-[var(--text-primary)]">Proposed Patch Review</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="font-mono text-xs text-blue-400">{targetFile}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-[var(--text-primary)] mb-0.5">Root Cause &amp; Fix Summary</div>
            <div className="text-[var(--text-secondary)] leading-relaxed">{explanation}</div>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)] overflow-hidden bg-[var(--bg-canvas)]">
          <div className="flex flex-col overflow-hidden">
            <div className="h-8 px-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] font-mono font-medium text-rose-400 flex items-center justify-between">
              <span>ORIGINAL</span>
              <span className="text-[var(--text-muted)]">{targetFile}</span>
            </div>
            <pre className="flex-1 p-3.5 font-mono text-xs text-rose-300 overflow-auto bg-rose-950/15 leading-relaxed">
              {originalCode || "// No original code captured"}
            </pre>
          </div>

          <div className="flex flex-col overflow-hidden">
            <div className="h-8 px-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] font-mono font-medium text-emerald-400 flex items-center justify-between">
              <span>PROPOSED FIX</span>
              <span className="text-[var(--text-muted)]">Backup created on apply</span>
            </div>
            <pre className="flex-1 p-3.5 font-mono text-xs text-emerald-300 overflow-auto bg-emerald-950/15 leading-relaxed">
              {proposedCode || "// No proposed patch generated"}
            </pre>
          </div>
        </div>

        <div className="px-4 py-3 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <span className="text-xs text-[var(--text-muted)]">
            A backup snapshot is saved before applying so you can undo anytime.
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={isApplying}
              className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              onClick={onApply}
              disabled={isApplying || !proposedCode}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isApplying ? "Applying..." : "Apply Patch"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
