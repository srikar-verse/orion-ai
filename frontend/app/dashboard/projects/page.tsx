"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import {
  FolderGit2,
  Plus,
  Trash2,
  Edit3,
  Code2,
  Database,
  Loader2,
  FileCode2,
  X,
  Check,
} from "lucide-react";
import toast from "react-hot-toast";

interface ProjectItem {
  id: number;
  name: string;
  description?: string;
  language?: string;
  updated_at: string;
}

interface MemoryItem {
  id: number;
  project_id?: number | null;
  category: string;
  title: string;
  content: string;
  source: string;
  updated_at: string;
}

interface PinnedFile {
  id: number;
  path: string;
  estimated_tokens: number;
}

export default function ProjectsAndMemoryPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [projectFiles, setProjectFiles] = useState<any[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [pinnedFiles, setPinnedFiles] = useState<PinnedFile[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [projName, setProjName] = useState("");
  const [projLang, setProjLang] = useState("python");
  const [projDesc, setProjDesc] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");

  const [memTitle, setMemTitle] = useState("");
  const [memCategory, setMemCategory] = useState("decision");
  const [memContent, setMemContent] = useState("");
  const [memProjectScoped, setMemProjectScoped] = useState(true);
  const [savingMem, setSavingMem] = useState(false);

  const loadAll = async (selectedId?: number | null) => {
    setLoading(true);
    try {
      const list = await api.get<ProjectItem[]>("/api/projects");
      setProjects(list);
      const targetId = selectedId && list.some((p) => p.id === selectedId) ? selectedId : list[0]?.id ?? null;
      setActiveProjectId(targetId);

      if (targetId !== null) {
        const [treeRes, ctxRes] = await Promise.all([
          api.get(`/api/workspace/tree?project_id=${targetId}`).catch(() => ({ files: [] })),
          api.get(`/api/context/?project_id=${targetId}`).catch(() => ({ files: [], memories: [] })),
        ]);
        setProjectFiles((treeRes.files || []).filter((f: any) => !f.is_dir));
        setPinnedFiles(ctxRes.files || []);
        setMemories(ctxRes.memories || []);
      } else {
        setProjectFiles([]);
        setPinnedFiles([]);
        setMemories([]);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load projects");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSelectProject = async (id: number) => {
    setActiveProjectId(id);
    try {
      const [treeRes, ctxRes] = await Promise.all([
        api.get(`/api/workspace/tree?project_id=${id}`),
        api.get(`/api/context/?project_id=${id}`),
      ]);
      setProjectFiles((treeRes.files || []).filter((f: any) => !f.is_dir));
      setPinnedFiles(ctxRes.files || []);
      setMemories(ctxRes.memories || []);
    } catch (err: any) {
      toast.error(err.message || "Failed to load project workspace");
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim()) return;
    try {
      const created = await api.post<ProjectItem>("/api/projects", {
        name: projName.trim(),
        language: projLang,
        description: projDesc.trim(),
        initialize_starter: true,
      });
      toast.success(`Project "${created.name}" created`);
      setProjName("");
      setProjDesc("");
      setShowCreateModal(false);
      await loadAll(created.id);
    } catch (err: any) {
      toast.error(err.message || "Create project failed");
    }
  };

  const handleRenameProject = async (id: number) => {
    const trimmed = renameText.trim();
    setRenamingId(null);
    if (!trimmed) return;
    try {
      const updated = await api.put<ProjectItem>(`/api/projects/${id}`, { name: trimmed });
      setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
      toast.success("Project renamed");
    } catch (err: any) {
      toast.error(err.message || "Rename failed");
    }
  };

  const handleDeleteProject = async (proj: ProjectItem) => {
    if (!confirm(`Delete project "${proj.name}" and all its workspace files?`)) return;
    try {
      await api.delete(`/api/projects/${proj.id}`);
      toast.success("Project deleted");
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || "Delete project failed");
    }
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim()) return;
    setSavingMem(true);
    try {
      await api.post("/api/context/memories", {
        title: memTitle.trim(),
        content: memContent.trim(),
        category: memCategory,
        project_id: memProjectScoped ? activeProjectId : null,
      });
      setMemTitle("");
      setMemContent("");
      toast.success("Memory saved");
      if (activeProjectId !== null) await handleSelectProject(activeProjectId);
    } catch (err: any) {
      toast.error(err.message || "Failed to save memory");
    } finally {
      setSavingMem(false);
    }
  };

  const handleDeleteMemory = async (id: number) => {
    try {
      await api.delete(`/api/context/memories/${id}`);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      toast.success("Memory removed");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete memory");
    }
  };

  const handleUnpinFile = async (path: string) => {
    try {
      await api.post("/api/context/remove", { path, project_id: activeProjectId });
      setPinnedFiles((prev) => prev.filter((f) => f.path !== path));
      toast.success(`Unpinned ${path}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to unpin file");
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Projects &amp; Persistent Memory</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Manage isolated project workspaces and persistent architectural decisions injected into Orion AI.
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </button>
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          <span>Loading projects...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Projects List */}
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Your Projects ({projects.length})
            </h2>
            <div className="space-y-2.5">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => handleSelectProject(p.id)}
                  className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                    activeProjectId === p.id
                      ? "bg-[var(--bg-surface)] border-blue-500/50"
                      : "bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <FolderGit2 className="w-4 h-4 text-blue-400 shrink-0" />
                      {renamingId === p.id ? (
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          onBlur={() => handleRenameProject(p.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameProject(p.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="px-2 py-0.5 rounded text-sm orion-input flex-1"
                          autoFocus
                        />
                      ) : (
                        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{p.name}</span>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-secondary)] shrink-0">
                      {p.language || "python"}
                    </span>
                  </div>

                  {p.description && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1.5 line-clamp-2">{p.description}</p>
                  )}

                  <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                    <Link
                      href={`/dashboard/coding?project=${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs text-blue-400 hover:underline flex items-center gap-1"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Open in IDE</span>
                    </Link>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(p.id);
                          setRenameText(p.name);
                        }}
                        title="Rename project"
                        className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteProject(p);
                        }}
                        title="Delete project"
                        className="p-1 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Project Files & Persistent Memory */}
          <div className="lg:col-span-7 space-y-6">
            {/* Project Files Preview */}
            <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
              <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Files in {activeProject?.name || "Workspace"} ({projectFiles.length})
                </span>
                {activeProject && (
                  <Link
                    href={`/dashboard/coding?project=${activeProject.id}`}
                    className="text-xs text-blue-400 hover:underline"
                  >
                    Manage in IDE
                  </Link>
                )}
              </div>
              <div className="p-3 max-h-48 overflow-y-auto space-y-1">
                {projectFiles.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-4 text-center">No files in this project yet.</div>
                ) : (
                  projectFiles.map((f) => (
                    <div key={f.path} className="flex items-center justify-between px-2.5 py-1.5 rounded hover:bg-[var(--bg-hover)] text-xs">
                      <span className="flex items-center gap-2 font-mono text-[var(--text-primary)] truncate">
                        <FileCode2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">{f.path}</span>
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">{f.lines ?? 0} lines</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Persistent Memory System */}
            <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-400" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Persistent Memory &amp; Context</h2>
              </div>

              <form onSubmit={handleSaveMemory} className="space-y-3 p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    placeholder="Memory title (e.g. Auth Strategy)"
                    value={memTitle}
                    onChange={(e) => setMemTitle(e.target.value)}
                    className="sm:col-span-2 px-3 py-1.5 rounded-lg text-xs orion-input"
                  />
                  <select
                    value={memCategory}
                    onChange={(e) => setMemCategory(e.target.value)}
                    className="px-3 py-1.5 rounded-lg text-xs orion-input"
                  >
                    <option value="decision">Decision</option>
                    <option value="requirement">Requirement</option>
                    <option value="preference">Preference</option>
                    <option value="context">Context</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  required
                  placeholder="Describe architectural decisions, coding standards, or user preferences to remember..."
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-xs orion-input resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memProjectScoped}
                      onChange={(e) => setMemProjectScoped(e.target.checked)}
                    />
                    <span>Associate with {activeProject?.name || "current project"}</span>
                  </label>
                  <button
                    type="submit"
                    disabled={savingMem}
                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
                  >
                    {savingMem ? "Saving..." : "Save Memory"}
                  </button>
                </div>
              </form>

              {pinnedFiles.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Pinned Context Files</div>
                  <div className="flex flex-wrap gap-2">
                    {pinnedFiles.map((pf) => (
                      <div
                        key={pf.id}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono"
                      >
                        <span>{pf.path}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">~{pf.estimated_tokens}t</span>
                        <button
                          type="button"
                          onClick={() => handleUnpinFile(pf.path)}
                          className="text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {memories.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-2">No saved memories yet.</p>
                ) : (
                  memories.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[10px] font-mono uppercase text-blue-400">
                            {m.category}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{m.title}</span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">{m.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMemory(m.id)}
                        className="p-1 rounded hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400 shrink-0"
                        title="Delete memory"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" onClick={() => setShowCreateModal(false)}>
          <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-sm font-semibold">New Project</span>
              <button onClick={() => setShowCreateModal(false)} className="p-1 rounded hover:bg-[var(--bg-hover)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="e.g. Payment Gateway API"
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Language</label>
                <select
                  value={projLang}
                  onChange={(e) => setProjLang(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input"
                >
                  <option value="python">Python</option>
                  <option value="html">HTML / CSS / JS Website</option>
                  <option value="javascript">JavaScript (Node.js)</option>
                  <option value="typescript">TypeScript</option>
                  <option value="java">Java</option>
                  <option value="c">C</option>
                  <option value="cpp">C++</option>
                  <option value="go">Go</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={projDesc}
                  onChange={(e) => setProjDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm orion-input resize-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreateModal(false)} className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)]">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white">
                  Create Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
