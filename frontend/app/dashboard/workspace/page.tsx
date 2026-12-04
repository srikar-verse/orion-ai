"use client";

import React, { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import {
  PenTool,
  Save,
  Trash2,
  Plus,
  Square,
  Sparkles,
  Download,
  Eye,
  Edit3,
  Loader2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";

interface SavedDoc {
  id: number;
  title: string;
  content: string;
  type: string;
  created_at: string;
}

const TEMPLATES = [
  { id: "note", label: "Notes" },
  { id: "report", label: "Technical Report" },
  { id: "email", label: "Email" },
  { id: "idea", label: "Project Idea" },
  { id: "resume", label: "Resume" },
];

function WorkspaceDocsInner() {
  const searchParams = useSearchParams();
  const initialId = searchParams.get("id");

  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDocId, setActiveDocId] = useState<number | null>(null);

  const [title, setTitle] = useState("Untitled Document");
  const [docType, setDocType] = useState("note");
  const [content, setContent] = useState("");
  const [previewMode, setPreviewMode] = useState(false);

  const [topic, setTopic] = useState("");
  const [details, setDetails] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    try {
      const list = await api.get<SavedDoc[]>("/api/workspace/documents");
      setDocs(list);
      if (initialId) {
        const found = list.find((d) => d.id === Number(initialId));
        if (found) selectDoc(found);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load documents");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const selectDoc = (doc: SavedDoc) => {
    setActiveDocId(doc.id);
    setTitle(doc.title);
    setDocType(doc.type);
    setContent(doc.content);
  };

  const handleNewDoc = () => {
    setActiveDocId(null);
    setTitle("Untitled Document");
    setDocType("note");
    setContent("");
    setTopic("");
    setDetails("");
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || isGenerating) return;

    setIsGenerating(true);
    if (!title || title === "Untitled Document") {
      setTitle(topic.trim());
    }
    setContent("");
    const controller = new AbortController();
    abortRef.current = controller;

    let acc = "";
    await api.streamSSE(
      "/api/workspace/generate",
      {
        template_type: docType,
        inputs: {
          topic: topic.trim(),
          details: details.trim(),
        },
      },
      {
        signal: controller.signal,
        onChunk: (chunk) => {
          acc += chunk;
          setContent(acc);
        },
        onDone: () => {
          setIsGenerating(false);
          abortRef.current = null;
        },
        onError: (err) => {
          setIsGenerating(false);
          abortRef.current = null;
          toast.error(err.message);
        },
      }
    );
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Please enter a document title.");
      return;
    }
    setIsSaving(true);
    try {
      if (activeDocId) {
        const updated = await api.put<SavedDoc>(`/api/workspace/documents/${activeDocId}`, {
          title: title.trim(),
          content,
          type: docType,
        });
        setDocs((prev) => prev.map((d) => (d.id === activeDocId ? updated : d)));
        toast.success("Document updated");
      } else {
        const created = await api.post<SavedDoc>("/api/workspace/documents", {
          title: title.trim(),
          content,
          type: docType,
        });
        setDocs((prev) => [created, ...prev]);
        setActiveDocId(created.id);
        toast.success("Document saved");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save document");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this saved document?")) return;
    try {
      await api.delete(`/api/workspace/documents/${id}`);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      if (activeDocId === id) handleNewDoc();
      toast.success("Deleted");
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  };

  const handleExportMd = () => {
    const blob = new Blob([`# ${title}\n\n${content}`], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "document"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Workspace Documents</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Generate, edit, preview, and persist notes, reports, emails, ideas, and resumes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewDoc}
          className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Document</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Documents Sidebar */}
        <div className="lg:col-span-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[600px]">
          <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-xs font-semibold">
            Saved Documents ({docs.length})
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {loading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">Loading...</div>
            ) : docs.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">No saved documents yet.</div>
            ) : (
              docs.map((d) => (
                <div
                  key={d.id}
                  onClick={() => selectDoc(d)}
                  className={`p-3 rounded-lg cursor-pointer flex items-center justify-between gap-2 text-xs transition-colors ${
                    activeDocId === d.id
                      ? "bg-blue-600/15 border border-blue-500/30 text-[var(--text-primary)]"
                      : "bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-transparent text-[var(--text-secondary)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate text-[var(--text-primary)]">{d.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 uppercase font-mono">
                      {d.type} &bull; {new Date(d.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(d.id);
                    }}
                    className="p-1 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Editor & AI Generator */}
        <div className="lg:col-span-8 space-y-4">
          <form
            onSubmit={handleGenerate}
            className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Sparkles className="w-4 h-4 text-blue-400" />
              <span>AI Template Generator</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="px-3 py-2 rounded-lg text-xs orion-input"
              >
                {TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Topic / Goal..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-lg text-xs orion-input"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                placeholder="Optional key points, audience, or constraints..."
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg text-xs orion-input"
              />
              {isGenerating ? (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    setIsGenerating(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!topic.trim()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
                >
                  Generate Draft
                </button>
              )}
            </div>
          </form>

          <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="bg-transparent text-sm font-semibold text-[var(--text-primary)] focus:outline-none min-w-[200px] flex-1"
                placeholder="Document title..."
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewMode((v) => !v)}
                  className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] text-xs flex items-center gap-1 hover:bg-[var(--bg-hover)]"
                >
                  {previewMode ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{previewMode ? "Edit" : "Preview"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportMd}
                  className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] text-xs flex items-center gap-1 hover:bg-[var(--bg-hover)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.md</span>
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save</span>
                </button>
              </div>
            </div>

            {previewMode ? (
              <div className="p-5 min-h-[340px] max-h-[520px] overflow-y-auto text-sm orion-markdown">
                {content ? <ReactMarkdown>{content}</ReactMarkdown> : <span className="text-[var(--text-muted)]">Nothing to preview.</span>}
              </div>
            ) : (
              <textarea
                rows={16}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write or generate document content in Markdown..."
                className="w-full p-4 bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] font-mono focus:outline-none resize-y"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[var(--text-muted)]">Loading documents...</div>}>
      <WorkspaceDocsInner />
    </Suspense>
  );
}
