"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import { FileText, Upload, Trash2, Loader2, MessageSquare, Eye, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";

interface DocItem {
  id: number;
  filename: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

export default function FilesPage() {
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [summaryModal, setSummaryModal] = useState<{ filename: string; summary: string; provider?: string } | null>(null);
  const [loadingSummaryId, setLoadingSummaryId] = useState<number | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    try {
      const list = await api.get<DocItem[]>("/api/documents");
      setDocs(list);
    } catch (err: any) {
      toast.error(err.message || "Failed to load documents");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      await api.post("/api/documents/upload", formData);
      toast.success(`Uploaded ${file.name}`);
      await loadDocs();
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Delete "${name}"?`)) return;
    try {
      await api.delete(`/api/documents/${id}`);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      toast.success("Deleted");
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  };

  const handleViewSummary = async (doc: DocItem) => {
    setLoadingSummaryId(doc.id);
    try {
      const res = await api.get(`/api/documents/${doc.id}/summary`);
      setSummaryModal({ filename: res.filename, summary: res.summary, provider: res.provider });
    } catch (err: any) {
      toast.error(err.message || "Failed to load summary");
    } finally {
      setLoadingSummaryId(null);
    }
  };

  const fmtSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Knowledge Files</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Upload PDF, DOCX, TXT, Markdown, code, or image files to attach as context in AI Chat.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer self-start sm:self-auto">
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          <span>{uploading ? "Uploading..." : "Upload Document"}</span>
          <input type="file" onChange={handleUpload} disabled={uploading} className="hidden" />
        </label>
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          <span>Loading documents...</span>
        </div>
      ) : docs.length === 0 ? (
        <div className="p-12 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
          <FileText className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <p className="text-sm text-[var(--text-secondary)]">No knowledge documents uploaded yet.</p>
          <p className="text-xs text-[var(--text-muted)]">Upload a file above (up to 10 MB) to extract text and summarize it.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-blue-400">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[var(--text-primary)] truncate">{doc.filename}</div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">
                    {fmtSize(doc.file_size)} &bull; {new Date(doc.created_at).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2.5 border-t border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleViewSummary(doc)}
                    disabled={loadingSummaryId === doc.id}
                    className="px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center gap-1"
                  >
                    {loadingSummaryId === doc.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Eye className="w-3 h-3 text-blue-400" />
                    )}
                    <span>Summary</span>
                  </button>
                  <Link
                    href="/dashboard/chat"
                    className="px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center gap-1 text-[var(--text-secondary)]"
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>Ask in Chat</span>
                  </Link>
                </div>

                <button
                  type="button"
                  onClick={() => handleDelete(doc.id, doc.filename)}
                  className="p-1.5 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400"
                  title="Delete document"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {summaryModal && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" onClick={() => setSummaryModal(null)}>
          <div
            className="w-full max-w-2xl max-h-[80vh] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
              <span className="text-sm font-semibold truncate">{summaryModal.filename}</span>
              <button onClick={() => setSummaryModal(null)} className="p-1 rounded hover:bg-[var(--bg-hover)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto text-sm orion-markdown">
              <ReactMarkdown>{summaryModal.summary}</ReactMarkdown>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
