"use client";

import React, { useState, useEffect, useRef, Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import {
  Play,
  Square,
  Trash2,
  Copy,
  Check,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  Terminal as TerminalIcon,
  FileCode2,
  Folder,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  X,
  Save,
  RotateCcw,
  Wrench,
  Sparkles,
  Pin,
  ShieldCheck,
  Edit3,
  Files,
  Loader2,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";
import AddModal, { AddModalTab } from "../../components/ide/AddModal";
import SafeDeleteModal from "../../components/ide/SafeDeleteModal";
import DiffViewer from "../../components/ide/DiffViewer";

interface ProjectItem {
  id: number;
  name: string;
  language?: string;
}

interface WorkspaceEntry {
  path: string;
  name: string;
  ext?: string;
  size?: number;
  lines?: number;
  is_dir: boolean;
}

interface TreeNode {
  name: string;
  path: string;
  is_dir: boolean;
  children: TreeNode[];
  entry?: WorkspaceEntry;
}

const LANGUAGES = [
  "Python",
  "C",
  "C++",
  "Java",
  "JavaScript",
  "TypeScript",
  "HTML",
  "CSS",
  "SQL",
  "JSON",
  "Markdown",
];

const CODE_ACTIONS = [
  "Generate",
  "Explain",
  "Debug",
  "Refactor",
  "Optimize",
  "Review",
  "Generate Tests",
  "Explain Error",
  "Convert",
];

function buildHierarchy(entries: WorkspaceEntry[]): TreeNode[] {
  const root: Record<string, TreeNode> = {};
  const sorted = [...entries].sort((a, b) => {
    if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  const roots: TreeNode[] = [];
  for (const item of sorted) {
    const parts = item.path.split("/").filter(Boolean);
    let currentPath = "";
    let parentChildren = roots;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isLeaf = i === parts.length - 1;
      let node = root[currentPath];
      if (!node) {
        node = {
          name: part,
          path: currentPath,
          is_dir: isLeaf ? item.is_dir : true,
          children: [],
          entry: isLeaf ? item : undefined,
        };
        root[currentPath] = node;
        parentChildren.push(node);
      }
      parentChildren = node.children;
    }
  }
  return roots;
}

function CodingIdeInner() {
  const searchParams = useSearchParams();
  const initialProjectParam = searchParams.get("project");

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [fileTree, setFileTree] = useState<WorkspaceEntry[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[] | null>(null);

  const [openTabs, setOpenTabs] = useState<{ path: string; isModified: boolean }[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [savedCode, setSavedCode] = useState<string>("");
  const [codeState, setCodeState] = useState<
    "saved" | "unsaved" | "generated" | "static_valid" | "executed_ok" | "executed_fail" | "sandbox_disabled"
  >("saved");
  const [isSaving, setIsSaving] = useState(false);

  // Mobile/Tablet Pane Visibility
  const [showExplorer, setShowExplorer] = useState(true);
  const [showAssistant, setShowAssistant] = useState(true);

  // Bottom Execution & Diagnostics
  const [bottomTab, setBottomTab] = useState<"execution" | "diagnostics" | "tools" | "changes">("execution");
  const [sandboxStatus, setSandboxStatus] = useState<any>(null);
  const [execResult, setExecResult] = useState<any>(null);
  const [staticResult, setStaticResult] = useState<any>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [systemLangInfo, setSystemLangInfo] = useState<any>(null);
  const [recentChanges, setRecentChanges] = useState<any[]>([]);

  // AI Coding Assistant
  const [selectedLang, setSelectedLang] = useState("Python");
  const [selectedAction, setSelectedAction] = useState("Explain");
  const [targetConvertLang, setTargetConvertLang] = useState("TypeScript");
  const [assistantNotes, setAssistantNotes] = useState("");
  const [doubleVerify, setDoubleVerify] = useState(false);
  const [aiResponse, setAiResponse] = useState("");
  const [aiVerification, setAiVerification] = useState<any>(null);
  const [isAiStreaming, setIsAiStreaming] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<AddModalTab>("new_file");
  const [deleteInfo, setDeleteInfo] = useState<any>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [debugProposal, setDebugProposal] = useState<any>(null);
  const [isDiffOpen, setIsDiffOpen] = useState(false);
  const [isApplyingFix, setIsApplyingFix] = useState(false);

  useEffect(() => {
    initProjects();
    api.get("/api/workspace/sandbox-status").then(setSandboxStatus).catch(() => {});
  }, []);

  const initProjects = async () => {
    try {
      const list = await api.get<ProjectItem[]>("/api/projects");
      setProjects(list);
      const paramId = initialProjectParam ? Number(initialProjectParam) : null;
      const chosen = paramId && list.some((p) => p.id === paramId) ? paramId : list[0]?.id ?? null;
      if (chosen !== null) {
        await switchProject(chosen);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load projects");
    }
  };

  const switchProject = async (pid: number) => {
    setProjectId(pid);
    setOpenTabs([]);
    setActiveFilePath("");
    setCode("");
    setSavedCode("");
    setExecResult(null);
    setStaticResult(null);
    setSearchResults(null);
    const files = await loadTree(pid);
    await loadProjectMeta(pid);
    const firstFile = files.find((f) => !f.is_dir);
    if (firstFile) {
      await openFile(firstFile.path, pid);
    }
  };

  const loadTree = async (pid = projectId): Promise<WorkspaceEntry[]> => {
    if (pid === null) return [];
    try {
      const res = await api.get(`/api/workspace/tree?project_id=${pid}`);
      const list: WorkspaceEntry[] = res.files || [];
      setFileTree(list);
      return list;
    } catch {
      return [];
    }
  };

  const loadProjectMeta = async (pid = projectId) => {
    if (pid === null) return;
    try {
      const [langRes, chgRes] = await Promise.all([
        api.get(`/api/workspace/languages?project_id=${pid}`).catch(() => null),
        api.get("/api/workspace/recent-changes").catch(() => ({ changes: [] })),
      ]);
      if (langRes) setSystemLangInfo(langRes);
      setRecentChanges(chgRes.changes || []);
    } catch {}
  };

  const openFile = async (filePath: string, pid = projectId) => {
    if (pid === null) return;
    setActiveFilePath(filePath);
    setOpenTabs((prev) => (prev.some((t) => t.path === filePath) ? prev : [...prev, { path: filePath, isModified: false }]));
    try {
      const res = await api.post("/api/workspace/read", { path: filePath, project_id: pid });
      setCode(res.content);
      setSavedCode(res.content);
      setCodeState("saved");
      if (res.language?.language && LANGUAGES.includes(res.language.language)) {
        setSelectedLang(res.language.language);
      }
    } catch (err: any) {
      toast.error(err.message || `Failed to read ${filePath}`);
    }
  };

  const handleCloseTab = (pathToClose: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t.path !== pathToClose);
    setOpenTabs(remaining);
    if (activeFilePath === pathToClose) {
      if (remaining.length > 0) {
        openFile(remaining[remaining.length - 1].path);
      } else {
        setActiveFilePath("");
        setCode("");
        setSavedCode("");
      }
    }
  };

  const handleEditorChange = (val: string) => {
    setCode(val);
    const modified = val !== savedCode;
    setCodeState(modified ? "unsaved" : "saved");
    setOpenTabs((prev) =>
      prev.map((t) => (t.path === activeFilePath ? { ...t, isModified: modified } : t))
    );
  };

  const handleSave = async () => {
    if (!activeFilePath || projectId === null) return;
    setIsSaving(true);
    try {
      const res = await api.post("/api/workspace/write", {
        path: activeFilePath,
        content: code,
        project_id: projectId,
      });
      setSavedCode(code);
      setOpenTabs((prev) =>
        prev.map((t) => (t.path === activeFilePath ? { ...t, isModified: false } : t))
      );
      if (res.static_check) {
        setStaticResult(res.static_check);
        setCodeState(res.static_check.valid ? "static_valid" : "unsaved");
      } else {
        setCodeState("saved");
      }
      await loadProjectMeta();
      toast.success(`Saved ${activeFilePath}`);
    } catch (err: any) {
      toast.error(err.message || "Save failed");
    } finally {
      setIsSaving(false);
    }
  };

  const handleStaticCheck = async () => {
    if (!activeFilePath || projectId === null) return;
    if (code !== savedCode) await handleSave();
    try {
      const res = await api.post("/api/workspace/static-check", {
        path: activeFilePath,
        project_id: projectId,
      });
      setStaticResult(res);
      setCodeState(res.valid ? "static_valid" : "unsaved");
      setBottomTab("execution");
      if (res.valid) toast.success(res.details);
      else toast.error(res.details);
    } catch (err: any) {
      toast.error(err.message || "Static check failed");
    }
  };

  const handleRunInSandbox = async () => {
    if (!activeFilePath || projectId === null) return;
    if (code !== savedCode) await handleSave();
    setIsRunning(true);
    setBottomTab("execution");
    try {
      const res = await api.post("/api/workspace/run-command", {
        file_path: activeFilePath,
        language: selectedLang.toLowerCase(),
        project_id: projectId,
      });
      setExecResult(res);
      if (res.status === "SUCCESS") setCodeState("executed_ok");
      else if (res.status === "DISABLED") setCodeState("sandbox_disabled");
      else setCodeState("executed_fail");
    } catch (err: any) {
      toast.error(err.message || "Execution request failed");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() || projectId === null) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await api.post("/api/workspace/search", {
        query: searchQuery.trim(),
        project_id: projectId,
      });
      setSearchResults(res.results || []);
    } catch (err: any) {
      toast.error(err.message || "Search failed");
    }
  };

  const handlePinToMemory = async (path: string) => {
    if (projectId === null) return;
    try {
      await api.post("/api/context/add", { path, project_id: projectId });
      toast.success(`Pinned ${path} to project memory`);
    } catch (err: any) {
      toast.error(err.message || "Pin failed");
    }
  };

  const handleRenamePath = async (oldPath: string) => {
    const newPath = prompt(`Rename "${oldPath}" to:`, oldPath);
    if (!newPath || newPath.trim() === oldPath || projectId === null) return;
    try {
      await api.post("/api/workspace/rename", {
        old_path: oldPath,
        new_path: newPath.trim(),
        project_id: projectId,
      });
      toast.success("Renamed");
      await loadTree();
      if (activeFilePath === oldPath) {
        await openFile(newPath.trim());
      }
    } catch (err: any) {
      toast.error(err.message || "Rename failed");
    }
  };

  const handleDuplicatePath = async (path: string) => {
    if (projectId === null) return;
    try {
      const res = await api.post("/api/workspace/duplicate", { path, project_id: projectId });
      toast.success(`Duplicated -> ${res.duplicate}`);
      await loadTree();
    } catch (err: any) {
      toast.error(err.message || "Duplicate failed");
    }
  };

  const handleRequestDelete = async (path: string) => {
    if (projectId === null) return;
    try {
      const info = await api.post("/api/workspace/delete-info", { path, project_id: projectId });
      setDeleteInfo(info);
      setIsDeleteModalOpen(true);
    } catch (err: any) {
      toast.error(err.message || "Cannot inspect file");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteInfo || projectId === null) return;
    setIsDeleting(true);
    try {
      await api.post("/api/workspace/delete", { path: deleteInfo.path, project_id: projectId });
      toast.success(`Deleted ${deleteInfo.path}`);
      setIsDeleteModalOpen(false);
      setDeleteInfo(null);
      setOpenTabs((prev) => prev.filter((t) => t.path !== deleteInfo.path));
      if (activeFilePath === deleteInfo.path) {
        setActiveFilePath("");
        setCode("");
      }
      await loadTree();
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRunDebug = async () => {
    if (projectId === null) return;
    const outputLog = execResult?.stderr || staticResult?.details || assistantNotes || "";
    try {
      const proposal = await api.post("/api/workspace/debug", {
        project_id: projectId,
        prompt: assistantNotes.trim() || `Debug ${activeFilePath || "project"}`,
        output: outputLog,
        target_file: activeFilePath || null,
      });
      setDebugProposal(proposal);
      setBottomTab("diagnostics");
      if (proposal.proposed_code) {
        setIsDiffOpen(true);
      } else {
        toast.success("Diagnostic analysis updated");
      }
    } catch (err: any) {
      toast.error(err.message || "Debug failed");
    }
  };

  const handleApplyFix = async () => {
    if (!debugProposal?.target_file || !debugProposal?.proposed_code || projectId === null) return;
    setIsApplyingFix(true);
    try {
      const res = await api.post("/api/workspace/apply-fix", {
        target_file: debugProposal.target_file,
        fixed_code: debugProposal.proposed_code,
        original_code: debugProposal.original_code || "",
        project_id: projectId,
      });
      toast.success(res.status === "SUCCESS" ? "Patch applied & checked" : "Patch applied with warnings");
      setIsDiffOpen(false);
      await openFile(debugProposal.target_file);
      await loadProjectMeta();
    } catch (err: any) {
      toast.error(err.message || "Failed to apply fix");
    } finally {
      setIsApplyingFix(false);
    }
  };

  const handleUndoFix = async () => {
    if (!activeFilePath || projectId === null) return;
    try {
      const res = await api.post("/api/workspace/undo-fix", {
        target_file: activeFilePath,
        project_id: projectId,
      });
      toast.success(res.message);
      await openFile(activeFilePath);
    } catch (err: any) {
      toast.error(err.message || "No backup found");
    }
  };

  const handleRunCodeAction = async () => {
    const payloadCode = code.trim() || assistantNotes.trim();
    if (!payloadCode || isAiStreaming) {
      toast.error("Provide code in the editor or instructions in the prompt box.");
      return;
    }

    setIsAiStreaming(true);
    setAiResponse("");
    setAiVerification(null);
    const controller = new AbortController();
    aiAbortRef.current = controller;

    let acc = "";
    await api.streamSSE(
      "/api/chat/code/stream",
      {
        language: selectedLang,
        action: selectedAction,
        code: payloadCode,
        target_language: selectedAction === "Convert" ? targetConvertLang : undefined,
        instructions: assistantNotes.trim() || undefined,
        double_verify: doubleVerify,
        project_id: projectId,
      },
      {
        signal: controller.signal,
        onChunk: (chunk) => {
          acc += chunk;
          setAiResponse(acc);
        },
        onEvent: (ev) => {
          if (ev.verification) setAiVerification(ev.verification);
        },
        onDone: () => {
          setIsAiStreaming(false);
          aiAbortRef.current = null;
        },
        onError: (err) => {
          setIsAiStreaming(false);
          aiAbortRef.current = null;
          toast.error(err.message);
        },
      }
    );
  };

  const applyGeneratedCodeToEditor = () => {
    const match = aiResponse.match(/```(?:\w+)?\n([\s\S]*?)```/);
    if (!match) {
      toast.error("No code block found in AI response.");
      return;
    }
    setCode(match[1]);
    setCodeState("generated");
    setOpenTabs((prev) =>
      prev.map((t) => (t.path === activeFilePath ? { ...t, isModified: true } : t))
    );
    toast.success("Loaded generated code into editor (unsaved — click Save to persist)");
  };

  const treeNodes = useMemo(() => buildHierarchy(fileTree), [fileTree]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const renderTree = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      const isExpanded = expandedFolders[node.path] ?? depth === 0;
      if (node.is_dir) {
        return (
          <div key={node.path}>
            <div
              onClick={() => toggleFolder(node.path)}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="group flex items-center justify-between py-1.5 pr-2 rounded hover:bg-[var(--bg-hover)] cursor-pointer text-xs text-[var(--text-secondary)]"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                {isExpanded ? <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" /> : <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                <span className="truncate font-medium">{node.name}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRequestDelete(node.path);
                }}
                className="hidden group-hover:block p-0.5 text-[var(--text-muted)] hover:text-rose-400"
                title="Delete folder"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
            {isExpanded && renderTree(node.children, depth + 1)}
          </div>
        );
      }

      const isActive = activeFilePath === node.path;
      return (
        <div
          key={node.path}
          onClick={() => openFile(node.path)}
          style={{ paddingLeft: `${22 + depth * 12}px` }}
          className={`group flex items-center justify-between py-1.5 pr-2 rounded cursor-pointer text-xs ${
            isActive
              ? "bg-blue-600/15 text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="truncate font-mono">{node.name}</span>
          </div>
          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePinToMemory(node.path);
              }}
              title="Pin file to memory"
              className="p-0.5 text-[var(--text-muted)] hover:text-blue-400"
            >
              <Pin className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRenamePath(node.path);
              }}
              title="Rename"
              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Edit3 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDuplicatePath(node.path);
              }}
              title="Duplicate"
              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Files className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRequestDelete(node.path);
              }}
              title="Delete"
              className="p-0.5 text-[var(--text-muted)] hover:text-rose-400"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    });

  const codeStateBadge: Record<string, { label: string; cls: string }> = {
    saved: { label: "Saved", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    unsaved: { label: "Unsaved Edits", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
    generated: { label: "Generated (Unsaved)", cls: "bg-blue-500/10 text-blue-400 border-blue-500/25" },
    static_valid: { label: "Static Check Passed", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    executed_ok: { label: "Executed OK", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    executed_fail: { label: "Execution Failed", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
    sandbox_disabled: { label: "Sandbox Unavailable", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
  };

  const badge = codeStateBadge[codeState];
  const lineCount = Math.max(1, code.split("\n").length);

  return (
    <div className="flex flex-col h-[calc(100vh-3.25rem)] overflow-hidden bg-[var(--bg-canvas)]">
      {/* Top IDE Toolbar */}
      <div className="min-h-11 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExplorer((v) => !v)}
            className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            title="Toggle Explorer"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <select
            value={projectId ?? ""}
            onChange={(e) => switchProject(Number(e.target.value))}
            className="px-2.5 py-1 rounded-md text-xs font-medium orion-input"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${badge.cls}`}>
            {badge.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSave}
            disabled={!activeFilePath || isSaving}
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-blue-400" />
            <span>{isSaving ? "Saving..." : "Save"}</span>
          </button>

          <button
            type="button"
            onClick={handleStaticCheck}
            disabled={!activeFilePath}
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Validate Syntax</span>
          </button>

          <button
            type="button"
            onClick={handleRunInSandbox}
            disabled={!activeFilePath || isRunning}
            className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Run Sandbox</span>
          </button>

          <button
            type="button"
            onClick={handleRunDebug}
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5"
          >
            <Wrench className="w-3.5 h-3.5 text-amber-400" />
            <span>Debug</span>
          </button>

          <button
            type="button"
            onClick={handleUndoFix}
            disabled={!activeFilePath}
            title="Restore last backup snapshot"
            className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowAssistant((v) => !v)}
            className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            title="Toggle AI Coding Assistant"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main 3-Pane IDE Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Explorer */}
        {showExplorer && (
          <aside className="w-56 md:w-60 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col">
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Explorer
              </span>
              <button
                type="button"
                onClick={() => {
                  setAddModalTab("new_file");
                  setIsAddModalOpen(true);
                }}
                className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                title="Add file or folder"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <form onSubmit={handleSearch} className="p-2 border-b border-[var(--border-subtle)]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder="Search files (Enter)..."
                  className="w-full pl-7 pr-2 py-1 rounded text-xs orion-input"
                />
              </div>
            </form>

            <div className="flex-1 overflow-y-auto p-1.5">
              {searchResults !== null ? (
                <div className="space-y-1">
                  <div className="px-2 py-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>{searchResults.length} match(es)</span>
                    <button type="button" onClick={() => setSearchResults(null)} className="text-blue-400">
                      Clear
                    </button>
                  </div>
                  {searchResults.map((r) => (
                    <button
                      key={r.path}
                      type="button"
                      onClick={() => openFile(r.path)}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-[var(--bg-hover)] text-xs font-mono truncate"
                    >
                      {r.path}
                    </button>
                  ))}
                </div>
              ) : treeNodes.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--text-muted)]">Empty workspace</div>
              ) : (
                renderTree(treeNodes)
              )}
            </div>
          </aside>
        )}

        {/* Center Editor + Bottom Output */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Open File Tabs */}
          <div className="h-9 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center overflow-x-auto shrink-0">
            {openTabs.map((tab) => (
              <div
                key={tab.path}
                onClick={() => openFile(tab.path)}
                className={`h-full px-3 flex items-center gap-2 text-xs font-mono cursor-pointer border-r border-[var(--border-subtle)] shrink-0 ${
                  activeFilePath === tab.path
                    ? "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-t-2 border-t-blue-500"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span>{tab.path.split("/").pop()}</span>
                {tab.isModified && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                <button
                  type="button"
                  onClick={(e) => handleCloseTab(tab.path, e)}
                  className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* Code Editor */}
          <div className="flex-1 flex min-h-0 bg-[#0b0e14] overflow-hidden">
            <div className="w-11 py-3 bg-[#0d1117] border-r border-[var(--border-subtle)] text-right pr-2.5 font-mono text-xs text-[#6e7681] select-none overflow-hidden">
              {Array.from({ length: Math.min(lineCount, 300) }, (_, i) => (
                <div key={i + 1} className="leading-6">
                  {i + 1}
                </div>
              ))}
            </div>
            <textarea
              value={code}
              onChange={(e) => handleEditorChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  handleSave();
                }
              }}
              spellCheck={false}
              placeholder={activeFilePath ? "" : "Select or create a file to start coding..."}
              className="flex-1 p-3 bg-[#0b0e14] text-[#e6edf3] font-mono text-xs leading-6 focus:outline-none resize-none overflow-auto"
            />
          </div>

          {/* Bottom Execution / Diagnostics Panel */}
          <div className="h-52 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col">
            <div className="h-9 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center gap-4 text-xs">
              {[
                { id: "execution", label: "Execution & Sandbox" },
                { id: "diagnostics", label: "Diagnostics" },
                { id: "tools", label: "Languages & Tools" },
                { id: "changes", label: "Change Log" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBottomTab(tab.id as any)}
                  className={`h-full border-b-2 font-medium transition-colors ${
                    bottomTab === tab.id
                      ? "border-blue-500 text-blue-400"
                      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2.5">
              {bottomTab === "execution" && (
                <>
                  {sandboxStatus && !sandboxStatus.execution_enabled && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Isolated Sandbox Execution Disabled</div>
                        <div className="text-[11px] opacity-90">{sandboxStatus.reason}</div>
                      </div>
                    </div>
                  )}

                  {staticResult && (
                    <div
                      className={`p-2.5 rounded-lg border ${
                        staticResult.valid
                          ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                          : "bg-rose-500/10 border-rose-500/25 text-rose-300"
                      }`}
                    >
                      <span className="font-semibold">[{staticResult.status}]</span> {staticResult.details}
                    </div>
                  )}

                  {execResult ? (
                    <div className="space-y-2 font-mono">
                      <div className="flex items-center gap-3">
                        <span className="font-semibold">Status: {execResult.status}</span>
                        {execResult.exit_code !== null && <span>Exit Code: {execResult.exit_code}</span>}
                        <span>Time: {execResult.execution_time_seconds}s</span>
                      </div>
                      {execResult.stdout && (
                        <div>
                          <div className="text-[11px] text-emerald-400 mb-1">STDOUT</div>
                          <pre className="p-2 rounded bg-[#0b0e14] border border-[var(--border-subtle)] text-[#e6edf3] overflow-x-auto">
                            {execResult.stdout}
                          </pre>
                        </div>
                      )}
                      {execResult.stderr && (
                        <div>
                          <div className="text-[11px] text-rose-400 mb-1">STDERR</div>
                          <pre className="p-2 rounded bg-[#0b0e14] border border-rose-500/30 text-rose-300 overflow-x-auto">
                            {execResult.stderr}
                          </pre>
                        </div>
                      )}
                    </div>
                  ) : (
                    !staticResult && (
                      <div className="text-[var(--text-muted)]">
                        Click <strong>Validate Syntax</strong> for non-executing AST/syntax checks or{" "}
                        <strong>Run Sandbox</strong> to execute in an isolated container.
                      </div>
                    )
                  )}
                </>
              )}

              {bottomTab === "diagnostics" && (
                <div>
                  {debugProposal ? (
                    <div className="space-y-2">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {debugProposal.classification?.category} ({debugProposal.classification?.severity})
                      </div>
                      <p className="text-[var(--text-secondary)]">{debugProposal.explanation}</p>
                      {debugProposal.proposed_code && (
                        <button
                          type="button"
                          onClick={() => setIsDiffOpen(true)}
                          className="px-3 py-1.5 rounded bg-blue-600 text-white font-medium"
                        >
                          Review &amp; Apply Proposed Fix
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-[var(--text-muted)]">Click Debug in the toolbar to inspect issues.</div>
                  )}
                </div>
              )}

              {bottomTab === "tools" && (
                <div className="space-y-2">
                  <div className="text-[var(--text-secondary)]">
                    Languages Detected:{" "}
                    {systemLangInfo?.languages_detected
                      ? Object.entries(systemLangInfo.languages_detected)
                          .map(([k, v]) => `${k} (${v})`)
                          .join(", ") || "None"
                      : "—"}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {systemLangInfo?.system_tools &&
                      Object.entries(systemLangInfo.system_tools).map(([tool, ok]: any) => (
                        <span
                          key={tool}
                          className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                            ok
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                              : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                          }`}
                        >
                          {tool}: {ok ? "ok" : "absent"}
                        </span>
                      ))}
                  </div>
                </div>
              )}

              {bottomTab === "changes" && (
                <div className="space-y-1">
                  {recentChanges.length === 0 ? (
                    <div className="text-[var(--text-muted)]">No edits recorded in this session yet.</div>
                  ) : (
                    recentChanges.map((c, i) => (
                      <div key={i} className="flex items-center justify-between py-1 border-b border-[var(--border-subtle)] font-mono">
                        <span>
                          <strong className="text-blue-400">{c.action}</strong> {c.path}
                        </span>
                        <span className="text-[var(--text-muted)]">{c.timestamp}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right AI Coding Assistant Panel */}
        {showAssistant && (
          <aside className="w-80 lg:w-96 shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col">
            <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Sparkles className="w-4 h-4 text-blue-400" />
                <span>AI Coding Assistant</span>
              </div>
              <button
                type="button"
                onClick={() => setDoubleVerify((v) => !v)}
                className={`px-2 py-0.5 rounded border text-[11px] flex items-center gap-1 ${
                  doubleVerify
                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                    : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Verify</span>
              </button>
            </div>

            <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">Language</label>
                  <select
                    value={selectedLang}
                    onChange={(e) => setSelectedLang(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md text-xs orion-input"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">Action</label>
                  <select
                    value={selectedAction}
                    onChange={(e) => setSelectedAction(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md text-xs orion-input"
                  >
                    {CODE_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedAction === "Convert" && (
                <div>
                  <label className="block text-[11px] text-[var(--text-muted)] mb-1">Target Language</label>
                  <select
                    value={targetConvertLang}
                    onChange={(e) => setTargetConvertLang(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md text-xs orion-input"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <textarea
                rows={2}
                value={assistantNotes}
                onChange={(e) => setAssistantNotes(e.target.value)}
                placeholder="Optional instructions, spec, or error log..."
                className="w-full px-2.5 py-1.5 rounded-md text-xs orion-input resize-none"
              />

              <div className="flex gap-2">
                {isAiStreaming ? (
                  <button
                    type="button"
                    onClick={() => {
                      aiAbortRef.current?.abort();
                      setIsAiStreaming(false);
                    }}
                    className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium flex items-center justify-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRunCodeAction}
                    className="flex-1 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
                  >
                    Run {selectedAction}
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
              {!aiResponse ? (
                <div className="py-10 text-center text-[var(--text-muted)]">
                  Select an action and click Run to analyze, generate, refactor, test, or convert code.
                </div>
              ) : (
                <>
                  <div className="orion-markdown">
                    <ReactMarkdown>{aiResponse}</ReactMarkdown>
                  </div>

                  {aiVerification && (
                    <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1">
                      <div className="font-semibold">
                        Verification:{" "}
                        {aiVerification.verified ? `Verified (${aiVerification.secondary_provider})` : "Single-Engine Only"}
                      </div>
                      <p className="text-[var(--text-secondary)]">{aiVerification.notes}</p>
                    </div>
                  )}

                  {!isAiStreaming && (
                    <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={applyGeneratedCodeToEditor}
                        className="flex-1 py-1.5 px-2.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] font-medium"
                      >
                        Load Code into Editor
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(aiResponse);
                          toast.success("Copied response");
                        }}
                        className="p-1.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                        title="Copy output"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      <AddModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={async (created) => {
          await loadTree();
          if (created) await openFile(created);
        }}
        projectId={projectId}
        initialTab={addModalTab}
      />

      <SafeDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        info={deleteInfo}
        isDeleting={isDeleting}
      />

      <DiffViewer
        isOpen={isDiffOpen}
        onClose={() => setIsDiffOpen(false)}
        onApply={handleApplyFix}
        targetFile={debugProposal?.target_file || activeFilePath}
        explanation={debugProposal?.explanation || ""}
        originalCode={debugProposal?.original_code || ""}
        proposedCode={debugProposal?.proposed_code || ""}
        isApplying={isApplyingFix}
      />
    </div>
  );
}

export default function CodeAssistantPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[var(--text-muted)]">Loading IDE...</div>}>
      <CodingIdeInner />
    </Suspense>
  );
}
