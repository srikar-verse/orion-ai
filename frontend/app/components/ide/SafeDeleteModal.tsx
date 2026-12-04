"use client";

import React from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";

interface DeleteInfo {
  path: string;
  is_dir: boolean;
  line_count?: number;
  file_count?: number;
  size_bytes?: number;
}

interface SafeDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  info: DeleteInfo | null;
  isDeleting?: boolean;
}

export default function SafeDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  info,
  isDeleting = false,
}: SafeDeleteModalProps) {
  if (!isOpen || !info) return null;

  const formattedSize = info.size_bytes
    ? info.size_bytes > 1024 * 1024
      ? `${(info.size_bytes / (1024 * 1024)).toFixed(2)} MB`
      : `${(info.size_bytes / 1024).toFixed(1)} KB`
    : "0 KB";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={onClose}>
      <div
        className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-rose-400 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span>Confirm Deletion</span>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <p className="text-[var(--text-primary)]">
            Delete <span className="font-mono font-semibold text-blue-400">{info.path}</span> permanently?
          </p>

          <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg p-3 text-xs space-y-1.5 font-mono">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Type</span>
              <span className="text-[var(--text-primary)]">{info.is_dir ? "Directory" : "File"}</span>
            </div>
            {info.is_dir ? (
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Files Inside</span>
                <span className="text-amber-400">{info.file_count || 0}</span>
              </div>
            ) : (
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Lines</span>
                <span className="text-[var(--text-primary)]">{info.line_count || 0}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Size</span>
              <span className="text-[var(--text-primary)]">{formattedSize}</span>
            </div>
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            This removes the item from your project workspace and cannot be undone.
          </p>
        </div>

        <div className="px-4 py-3 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={isDeleting}
            className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={isDeleting}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isDeleting ? "Deleting..." : "Delete"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
