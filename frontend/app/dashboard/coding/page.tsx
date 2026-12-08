"use client";

import React, { useState, useEffect, useRef, Suspense, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import {
  Play,
  Square,
  Hammer,
  Trash2,
  Plus,
  Search,
  CheckCircle2,
  Folder,
  FolderOpen,
  FolderUp,
  ChevronDown,
  ChevronRight,
  X,
  Save,
  FilePlus2,
  RotateCcw,
  Wrench,
  Pin,
  Edit3,
  Files,
  PanelLeft,
  PanelRight,
  Globe,
} from "lucide-react";
import toast from "react-hot-toast";
import AddModal, { AddModalTab } from "../../components/ide/AddModal";
import SafeDeleteModal from "../../components/ide/SafeDeleteModal";
import DiffViewer from "../../components/ide/DiffViewer";
import MonacoCodeEditor, {
  EditorProblem,
  EditorSelection,
  MonacoCodeEditorHandle,
} from "../../../components/ide/MonacoCodeEditor";
import HtmlPreviewPane from "../../../components/ide/HtmlPreviewPane";
import IdeBottomPanel, {
  BottomPanelTab,
  CompilerLogItem,
  LiveExecSessionState,
} from "../../../components/ide/IdeBottomPanel";
import IdeAiChatPanel, {
  IdeAiChatPanelHandle,
} from "../../../components/ide/IdeAiChatPanel";
import {
  ALL_LANGUAGE_SPECS,
  detectFileLanguage,
  getLanguageSpecById,
  LanguageSpec,
} from "../../../lib/languageDetection";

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

  const editorRef = useRef<MonacoCodeEditorHandle | null>(null);
  const aiChatRef = useRef<IdeAiChatPanelHandle | null>(null);
  const execStreamAbortRef = useRef<AbortController | null>(null);

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [fileTree, setFileTree] = useState<WorkspaceEntry[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[] | null>(null);

  // Multi-tab editor state (cache content per tab so unsaved edits persist while switching tabs)
  const [openTabs, setOpenTabs] = useState<{ path: string; isModified: boolean }[]>([]);
  const [tabBuffers, setTabBuffers] = useState<Record<string, { content: string; saved: string }>>({});
  const [activeFilePath, setActiveFilePath] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [savedCode, setSavedCode] = useState<string>("");
  const [codeState, setCodeState] = useState<
    | "saved"
    | "unsaved"
    | "generated"
    | "static_valid"
    | "running"
    | "executed_ok"
    | "executed_fail"
    | "compilation_error"
    | "runtime_error"
    | "timeout"
    | "network_error"
    | "preview_live"
    | "disabled"
  >("saved");
  const [isSaving, setIsSaving] = useState(false);

  // Language & Cursor Status
  const [detectedSpec, setDetectedSpec] = useState<LanguageSpec>(() => detectFileLanguage(""));
  const [manualLangOverride, setManualLangOverride] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; column: number }>({ line: 1, column: 1 });
  const [selection, setSelection] = useState<EditorSelection | null>(null);

  // Layout Panes
  const [showExplorer, setShowExplorer] = useState(true);
  const [showAssistant, setShowAssistant] = useState(true);
  const [mobilePane, setMobilePane] = useState<"files" | "editor" | "ai">("editor");

  // HTML Live Preview
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewEntryFile, setPreviewEntryFile] = useState<string>("index.html");
  const [previewRefreshKey, setPreviewRefreshKey] = useState<number>(1);

  // Bottom 5-Tab Execution & Diagnostics
  const [bottomTab, setBottomTab] = useState<BottomPanelTab>("output");
  const [runConfig, setRunConfig] = useState<any>(null);
  const [selectedNpmScript, setSelectedNpmScript] = useState<string>("");
  const [execResult, setExecResult] = useState<any>(null);
  const [staticResult, setStaticResult] = useState<any>(null);
  const [liveSession, setLiveSession] = useState<LiveExecSessionState | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [programStdin, setProgramStdin] = useState<string>("");
  const [problems, setProblems] = useState<EditorProblem[]>([]);
  const [compilerLogs, setCompilerLogs] = useState<CompilerLogItem[]>([]);
  const [debugConsoleLines, setDebugConsoleLines] = useState<string[]>([]);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<AddModalTab>("new_file");
  const [deleteInfo, setDeleteInfo] = useState<any>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [debugProposal, setDebugProposal] = useState<any>(null);
  const [isDiffOpen, setIsDiffOpen] = useState(false);
  const [isApplyingFix, setIsApplyingFix] = useState(false);

  const effectiveSpec = useMemo(
    () => (manualLangOverride ? getLanguageSpecById(manualLangOverride) : detectedSpec),
    [manualLangOverride, detectedSpec]
  );

  const loadRunConfig = useCallback(async (pid: number | null, activePath: string) => {
    if (pid === null) return;
    try {
      const qs = new URLSearchParams({ project_id: String(pid) });
      if (activePath) qs.set("active_file", activePath);
      const cfg = await api.get(`/api/workspace/run-config?${qs.toString()}`);
      setRunConfig(cfg);
      const scripts = cfg?.package_scripts ? Object.keys(cfg.package_scripts) : [];
      setSelectedNpmScript((prev) => (prev && scripts.includes(prev) ? prev : scripts[0] || ""));
    } catch { }
  }, []);

  const loadTree = useCallback(async (pid: number | null): Promise<WorkspaceEntry[]> => {
    if (pid === null) return [];
    try {
      const res = await api.get(`/api/workspace/tree?project_id=${pid}`);
      const list: WorkspaceEntry[] = res.files || [];
      setFileTree(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const openFile = useCallback(
    async (filePath: string, pid: number | null = projectId, forceReload = false) => {
      if (pid === null || !filePath) return;

      // Save current open tab's unsaved buffer before switching
      if (activeFilePath && activeFilePath !== filePath) {
        setTabBuffers((prev) => ({
          ...prev,
          [activeFilePath]: { content: code, saved: savedCode },
        }));
      }

      setActiveFilePath(filePath);
      setManualLangOverride(null);
      setOpenTabs((prev) => (prev.some((t) => t.path === filePath) ? prev : [...prev, { path: filePath, isModified: false }]));

      const cached = !forceReload ? tabBuffers[filePath] : undefined;
      if (cached && cached.content !== cached.saved) {
        setCode(cached.content);
        setSavedCode(cached.saved);
        setCodeState("unsaved");
        setDetectedSpec(detectFileLanguage(filePath, cached.content));
        loadRunConfig(pid, filePath);
        return;
      }

      try {
        const res = await api.post("/api/workspace/read", { path: filePath, project_id: pid });
        const content = res.content ?? "";
        setCode(content);
        setSavedCode(content);
        setTabBuffers((prev) => ({ ...prev, [filePath]: { content, saved: content } }));
        setCodeState("saved");
        const detected = res.language?.id
          ? getLanguageSpecById(res.language.id)
          : detectFileLanguage(filePath, content);
        setDetectedSpec(detected);
        loadRunConfig(pid, filePath);
        setMobilePane("editor");
      } catch (err: any) {
        toast.error(err.message || `Failed to read ${filePath}`);
      }
    },
    [projectId, activeFilePath, code, savedCode, tabBuffers, loadRunConfig]
  );

  const switchProject = useCallback(
    async (pid: number) => {
      setProjectId(pid);
      setOpenTabs([]);
      setTabBuffers({});
      setActiveFilePath("");
      setCode("");
      setSavedCode("");
      setPreviewUrl(null);
      setExecResult(null);
      setStaticResult(null);
      setLiveSession(null);
      setProblems([]);
      setCompilerLogs([]);
      setDebugConsoleLines([]);
      setSearchResults(null);
      setManualLangOverride(null);

      const files = await loadTree(pid);
      const firstFile = files.find((f) => !f.is_dir);
      if (firstFile) {
        await openFile(firstFile.path, pid, true);
      } else {
        await loadRunConfig(pid, "");
      }
    },
    [loadTree, openFile, loadRunConfig]
  );

  useEffect(() => {
    const init = async () => {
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
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCloseTab = (pathToClose: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t.path !== pathToClose);
    setOpenTabs(remaining);
    setTabBuffers((prev) => {
      const copy = { ...prev };
      delete copy[pathToClose];
      return copy;
    });
    if (activeFilePath === pathToClose) {
      if (remaining.length > 0) {
        openFile(remaining[remaining.length - 1].path);
      } else {
        setActiveFilePath("");
        setCode("");
        setSavedCode("");
        loadRunConfig(projectId, "");
      }
    }
  };

  const handleEditorChange = (val: string) => {
    setCode(val);
    const modified = val !== savedCode;
    setCodeState(modified ? "unsaved" : "saved");
    setOpenTabs((prev) => prev.map((t) => (t.path === activeFilePath ? { ...t, isModified: modified } : t)));
    if (activeFilePath) {
      setTabBuffers((prev) => ({ ...prev, [activeFilePath]: { content: val, saved: savedCode } }));
      if (!manualLangOverride) {
        setDetectedSpec(detectFileLanguage(activeFilePath, val));
      }
    }
  };

  const handleSave = async (targetPathOverride?: string): Promise<boolean> => {
    const savePath = targetPathOverride || activeFilePath;
    if (!savePath || projectId === null) return false;
    setIsSaving(true);
    try {
      const res = await api.post("/api/workspace/write", {
        path: savePath,
        content: code,
        project_id: projectId,
      });
      setSavedCode(code);
      setTabBuffers((prev) => ({ ...prev, [savePath]: { content: code, saved: code } }));
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.path === savePath);
        const updated = exists ? prev : [...prev, { path: savePath, isModified: false }];
        return updated.map((t) => (t.path === savePath ? { ...t, isModified: false } : t));
      });
      if (targetPathOverride) {
        setActiveFilePath(savePath);
        await loadTree(projectId);
      }
      if (res.static_check) {
        setStaticResult(res.static_check);
        if (res.static_check.valid) {
          setCodeState("static_valid");
          setProblems((prev) => prev.filter((p) => p.file !== savePath));
        } else {
          setCodeState("unsaved");
          setProblems([
            {
              file: savePath,
              line: res.static_check.line || 1,
              column: 1,
              severity: "error",
              message: res.static_check.details,
              source: "static",
            },
          ]);
        }
      } else {
        setCodeState("saved");
      }

      // Auto-refresh HTML preview if already open
      if (previewUrl) {
        setPreviewRefreshKey((k) => k + 1);
      }

      toast.success(`Saved ${savePath}`);
      return true;
    } catch (err: any) {
      toast.error(err.message || "Save failed");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAs = async () => {
    if (!activeFilePath || projectId === null) return;
    const nextPath = prompt("Save file as (relative path in project):", activeFilePath);
    if (!nextPath || !nextPath.trim()) return;
    await handleSave(nextPath.trim());
  };

  const openHtmlPreview = async (entryOverride?: string) => {
    if (projectId === null) return;
    if (code !== savedCode) await handleSave();
    const targetEntry = entryOverride || runConfig?.html_entry || "index.html";
    try {
      const res = await api.post("/api/workspace/preview-token", {
        project_id: projectId,
        entry_file: targetEntry,
      });
      const baseUrl = api.getBaseUrl();
      setPreviewEntryFile(res.entry_file);
      setPreviewUrl(`${baseUrl}${res.preview_path}`);
      setPreviewRefreshKey((k) => k + 1);
      setCodeState("preview_live");
      setCompilerLogs((prev) => [
        ...prev,
        {
          timestamp: new Date().toISOString().slice(11, 19) + "Z",
          stage: "preview",
          level: "info",
          message: `Live HTML preview started for ${res.entry_file}`,
        },
      ]);
    } catch (err: any) {
      toast.error(err.message || "Failed to start HTML preview");
    }
  };

  const handleBuildOrRun = async (buildOnly = false, npmScriptOverride?: string) => {
    if (projectId === null) return;
    if (!npmScriptOverride && !activeFilePath) {
      toast.error("Open a file or select an npm script first.");
      return;
    }
    if (activeFilePath && code !== savedCode) {
      await handleSave();
    }

    // Scenario A / CSS preview detection when Run (not Build) on HTML or CSS
    if (!buildOnly && !npmScriptOverride && (effectiveSpec.id === "html" || effectiveSpec.id === "css")) {
      const entry =
        effectiveSpec.id === "html" ? activeFilePath : runConfig?.html_entry;
      if (entry) {
        await openHtmlPreview(entry);
        return;
      }
      toast.error("No HTML entry file found in project to preview this stylesheet.");
      return;
    }

    setIsRunning(true);
    setStaticResult(null);
    setProblems([]);

    const capMode = runConfig?.capability?.mode;
    const useJudge0Endpoint =
      !npmScriptOverride &&
      effectiveSpec.id !== "sql" &&
      (capMode === "judge0_sandbox" ||
        (runConfig?.capability?.judge0_configured && capMode !== "local_trusted" && capMode !== "docker_sandbox"));

    if (useJudge0Endpoint) {
      setBottomTab("output");
      setCodeState("running");
      setExecResult(null);
      try {
        const res = await api.post("/api/code/execute", {
          source_code: code,
          language: effectiveSpec.id,
          stdin: programStdin,
          project_id: projectId,
          file_path: activeFilePath,
          build_only: buildOnly,
        });

        setActiveRunId(res.submission_id || res.run_id || null);
        setExecResult(res);
        if (Array.isArray(res.compiler_logs)) {
          setCompilerLogs((prev) => [...prev.slice(-40), ...res.compiler_logs]);
        }
        if (Array.isArray(res.problems)) {
          setProblems(res.problems);
        }

        if (res.status === "PREVIEW_READY") {
          await openHtmlPreview(res.html_entry || activeFilePath);
        } else if (res.status === "SUCCESS") {
          setCodeState("executed_ok");
        } else if (res.status === "COMPILATION_ERROR") {
          setCodeState("compilation_error");
        } else if (res.status === "TIMEOUT") {
          setCodeState("timeout");
        } else if (res.status === "DISABLED") {
          setCodeState("disabled");
        } else {
          setCodeState("runtime_error");
        }
      } catch (err: any) {
        const msg = err?.message || "Failed to reach code execution service.";
        setExecResult({
          status: "NETWORK_ERROR",
          execution_mode: "judge0_sandbox",
          compiler_used: effectiveSpec.label,
          stdout: "",
          stderr: msg,
          duration_ms: 0,
          problems: [],
        });
        setCodeState("network_error");
        toast.error(msg);
      } finally {
        setIsRunning(false);
        setActiveRunId(null);
        loadRunConfig(projectId, activeFilePath);
      }
      return;
    }

    if (buildOnly || effectiveSpec.id === "sql") {
      setBottomTab("output");
      setCodeState("running");
      try {
        const endpoint = buildOnly ? "/api/workspace/build" : "/api/workspace/run";
        const res = await api.post(endpoint, {
          project_id: projectId,
          file_path: npmScriptOverride ? undefined : activeFilePath,
          language: npmScriptOverride ? undefined : effectiveSpec.id,
          npm_script: npmScriptOverride || undefined,
          build_only: buildOnly,
          stdin: programStdin,
          timeout_seconds: 30,
        });

        setActiveRunId(res.run_id || null);
        setExecResult(res);
        if (Array.isArray(res.compiler_logs)) {
          setCompilerLogs((prev) => [...prev.slice(-40), ...res.compiler_logs]);
        }
        if (Array.isArray(res.problems)) {
          setProblems(res.problems);
          if (res.problems.length > 0 && res.status !== "SUCCESS") {
            setBottomTab("problems");
          }
        }
        if (res.status === "SUCCESS") setCodeState("executed_ok");
        else if (res.status === "DISABLED") setCodeState("disabled");
        else setCodeState("executed_fail");
      } catch (err: any) {
        toast.error(err.message || "Build failed");
        setCodeState("executed_fail");
      } finally {
        setIsRunning(false);
        setActiveRunId(null);
        loadRunConfig(projectId, activeFilePath);
      }
      return;
    }

    // Live interactive execution (persistent stdin / stdout / stderr)
    execStreamAbortRef.current?.abort();
    const streamCtrl = new AbortController();
    execStreamAbortRef.current = streamCtrl;

    try {
      const startRes = await api.post("/api/workspace/exec/start", {
        project_id: projectId,
        file_path: npmScriptOverride ? undefined : activeFilePath,
        language: npmScriptOverride ? undefined : effectiveSpec.id,
        npm_script: npmScriptOverride || undefined,
        timeout_seconds: 180,
      });

      if (Array.isArray(startRes.compiler_logs)) {
        setCompilerLogs((prev) => [...prev.slice(-40), ...startRes.compiler_logs]);
      }
      if (Array.isArray(startRes.problems) && startRes.problems.length > 0) {
        setProblems(startRes.problems);
      }

      if (startRes.status !== "RUNNING") {
        setExecResult(startRes);
        if (startRes.status === "PREVIEW_READY") {
          await openHtmlPreview(startRes.html_entry || activeFilePath);
        } else if (startRes.status === "COMPILATION_ERROR") {
          setCodeState("executed_fail");
          setBottomTab("problems");
        } else if (startRes.status === "DISABLED") {
          setCodeState("disabled");
          setBottomTab("output");
        } else if (startRes.status === "MISSING_TOOLCHAIN") {
          setCodeState("executed_fail");
          setBottomTab("output");
          toast.error(startRes.stderr || "Required compiler/runtime not installed");
        } else {
          setCodeState(startRes.status === "SUCCESS" ? "executed_ok" : "executed_fail");
          setBottomTab("output");
        }
        setIsRunning(false);
        return;
      }

      const sessionId = startRes.session_id;
      setActiveRunId(sessionId);
      setLiveSession({
        sessionId,
        filePath: startRes.file_path || activeFilePath,
        language: startRes.language || effectiveSpec.label,
        status: "RUNNING",
        exitCode: null,
        chunks: [],
      });
      setBottomTab("terminal");

      let accStdout = "";
      let accStderr = "";

      await api.streamSSE(
        `/api/workspace/exec/${sessionId}/stream?since=0`,
        undefined,
        {
          signal: streamCtrl.signal,
          onEvent: (ev: any) => {
            if (ev.type === "chunk") {
              if (ev.stream === "stdout") accStdout += ev.text || "";
              if (ev.stream === "stderr") accStderr += ev.text || "";
              setLiveSession((prev) => {
                if (!prev || prev.sessionId !== sessionId) return prev;
                if (prev.chunks.some((c) => c.seq === ev.seq)) return prev;
                return {
                  ...prev,
                  chunks: [...prev.chunks, { seq: ev.seq, stream: ev.stream, text: ev.text || "" }],
                };
              });
            } else if (ev.type === "exit") {
              const exitStatus = ev.status || (ev.exit_code === 0 ? "SUCCESS" : "FAILED");
              setLiveSession((prev) =>
                prev && prev.sessionId === sessionId
                  ? { ...prev, status: exitStatus, exitCode: ev.exit_code ?? null, durationMs: ev.duration_ms }
                  : prev
              );
              setExecResult({
                session_id: sessionId,
                status: exitStatus,
                compiler_used: startRes.compiler_used,
                execution_mode: startRes.execution_mode,
                exit_code: ev.exit_code ?? null,
                duration_ms: ev.duration_ms,
                stdout: accStdout,
                stderr: accStderr,
              });
              if (Array.isArray(ev.compiler_logs)) {
                setCompilerLogs((prev) => [...prev.slice(-40), ...ev.compiler_logs]);
              }
              if (Array.isArray(ev.problems) && ev.problems.length > 0) {
                setProblems(ev.problems);
              }
              setCodeState(exitStatus === "SUCCESS" ? "executed_ok" : "executed_fail");
            }
          },
          onDone: () => {
            setIsRunning(false);
            setActiveRunId(null);
            loadRunConfig(projectId, activeFilePath);
          },
          onError: (err) => {
            setIsRunning(false);
            setActiveRunId(null);
            toast.error(err.message || "Execution stream interrupted");
          },
        },
        undefined,
        undefined,
        undefined,
        "GET"
      );
    } catch (err: any) {
      toast.error(err.message || "Execution failed");
      setCodeState("executed_fail");
      setIsRunning(false);
      setActiveRunId(null);
    }
  };

  const handleSendStdin = async (inputText: string, eof = false) => {
    if (!liveSession || liveSession.status !== "RUNNING") return;
    try {
      await api.post(`/api/workspace/exec/${liveSession.sessionId}/input`, {
        data: inputText,
        append_newline: !eof,
        eof,
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to deliver stdin");
    }
  };

  const handleStopRun = async () => {
    try {
      if (liveSession && liveSession.status === "RUNNING") {
        await api.post(`/api/workspace/exec/${liveSession.sessionId}/stop`, {});
      } else {
        await api.post("/api/workspace/stop", { run_id: activeRunId });
      }
      toast.success("Stop signal sent");
    } catch { }
    setIsRunning(false);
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
      setExecResult(null);
      setCodeState(res.valid ? "static_valid" : "unsaved");
      setBottomTab(res.valid ? "output" : "problems");
      if (!res.valid) {
        setProblems([
          {
            file: activeFilePath,
            line: res.line || 1,
            column: 1,
            severity: "error",
            message: res.details,
            source: "static",
          },
        ]);
        toast.error(res.details);
      } else {
        setProblems([]);
        toast.success(res.details);
      }
    } catch (err: any) {
      toast.error(err.message || "Static check failed");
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
      await loadTree(projectId);
      if (activeFilePath === oldPath) {
        await openFile(newPath.trim(), projectId, true);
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
      await loadTree(projectId);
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
      await loadTree(projectId);
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRunDebug = async () => {
    if (projectId === null) return;
    const outputLog =
      execResult?.stderr ||
      problems.map((p) => `${p.file || activeFilePath}:${p.line}: ${p.message}`).join("\n") ||
      staticResult?.details ||
      "";
    try {
      const proposal = await api.post("/api/workspace/debug", {
        project_id: projectId,
        prompt: `Debug ${activeFilePath || "project"}`,
        output: outputLog,
        target_file: activeFilePath || null,
      });
      setDebugProposal(proposal);
      setBottomTab("debug");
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
      await openFile(debugProposal.target_file, projectId, true);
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
      await openFile(activeFilePath, projectId, true);
    } catch (err: any) {
      toast.error(err.message || "No backup found");
    }
  };

  const handleInsertAiCode = (snippet: string) => {
    if (!activeFilePath) {
      toast.error("Open a file first to insert code.");
      return;
    }
    editorRef.current?.insertAtCursor(snippet);
    toast.success("Inserted into editor");
  };

  const handleCreateFileFromAi = async (suggestedPath: string, newContent: string) => {
    if (projectId === null) return;
    const chosen = prompt("Create new file in workspace:", suggestedPath || "new_file.txt");
    if (!chosen || !chosen.trim()) return;
    try {
      await api.post("/api/workspace/write", {
        path: chosen.trim(),
        content: newContent,
        project_id: projectId,
      });
      toast.success(`Created ${chosen.trim()}`);
      await loadTree(projectId);
      await openFile(chosen.trim(), projectId, true);
    } catch (err: any) {
      toast.error(err.message || "Failed to create file");
    }
  };

  const handleReviewApplyDiffFromAi = async (targetFile: string, proposedCode: string, explanation?: string) => {
    if (projectId === null) return;
    const resolvedTarget = targetFile || activeFilePath;
    if (!resolvedTarget) {
      toast.error("No target file specified.");
      return;
    }

    let orig = "";
    if (resolvedTarget === activeFilePath) {
      orig = code;
    } else if (tabBuffers[resolvedTarget]) {
      orig = tabBuffers[resolvedTarget].content;
    } else {
      try {
        const res = await api.post("/api/workspace/read", { path: resolvedTarget, project_id: projectId });
        orig = res.content ?? "";
      } catch {
        orig = "";
      }
    }

    setDebugProposal({
      target_file: resolvedTarget,
      original_code: orig,
      proposed_code: proposedCode,
      explanation: explanation || `Review proposed changes for ${resolvedTarget}`,
    });
    setIsDiffOpen(true);
  };

  const triggerAiErrorAction = (fixMode: boolean) => {
    setShowAssistant(true);
    setMobilePane("ai");
    const promptText = fixMode
      ? `Fix this error in ${activeFilePath || "the active file"} and provide the complete corrected file so I can review the diff.`
      : `Explain the current compiler/runtime error in plain language and why it occurred.`;
    setTimeout(() => {
      aiChatRef.current?.sendPrompt(promptText, "debug");
    }, 50);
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
      const spec = detectFileLanguage(node.path);
      return (
        <div
          key={node.path}
          onClick={() => openFile(node.path)}
          style={{ paddingLeft: `${18 + depth * 12}px` }}
          className={`group flex items-center justify-between py-1.5 pr-2 rounded cursor-pointer text-xs ${isActive
            ? "bg-blue-600/15 text-[var(--text-primary)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`font-mono text-[9px] font-bold w-7 shrink-0 ${spec.colorClass}`}>
              {spec.shortTag}
            </span>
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
    saved: { label: "Ready", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    unsaved: { label: "Unsaved", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
    generated: { label: "AI Draft", cls: "bg-blue-500/10 text-blue-400 border-blue-500/25" },
    static_valid: { label: "Valid", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    running: { label: "Running", cls: "bg-blue-500/10 text-blue-400 border-blue-500/25" },
    executed_ok: { label: "Successful", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    executed_fail: { label: "Runtime Error", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
    compilation_error: { label: "Compilation Error", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
    runtime_error: { label: "Runtime Error", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
    timeout: { label: "Timeout", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
    network_error: { label: "Network Error", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
    preview_live: { label: "Preview Live", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
    disabled: { label: "Execution Disabled", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
  };

  const badge = codeStateBadge[codeState];
  const pkgScripts = runConfig?.package_scripts || {};
  const npmScriptNames = Object.keys(pkgScripts);
  const smartRunLabel =
    effectiveSpec.id === "html" || effectiveSpec.id === "css"
      ? "Preview"
      : effectiveSpec.compiled
        ? "Build & Run"
        : "Run";

  return (
    <div className="flex flex-col h-[calc(100dvh-3.25rem)] overflow-hidden bg-[var(--bg-canvas)]">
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
            onClick={() => handleSave()}
            disabled={!activeFilePath || isSaving}
            title="Save (Ctrl+S)"
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-blue-400" />
            <span>{isSaving ? "Saving..." : "Save"}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAs}
            disabled={!activeFilePath}
            title="Save As..."
            className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-40"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => editorRef.current?.openFind()}
            disabled={!activeFilePath}
            title="Find & Replace (Ctrl+F / Ctrl+H)"
            className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-40"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleStaticCheck}
            disabled={!activeFilePath}
            title="Static Syntax Check"
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Check</span>
          </button>

          <button
            type="button"
            onClick={() => handleBuildOrRun(true)}
            disabled={!activeFilePath || isRunning}
            title="Build / Compile Only (Ctrl+Shift+B)"
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <Hammer className="w-3.5 h-3.5 text-sky-400" />
            <span>Build</span>
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={handleStopRun}
              className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleBuildOrRun(false)}
              disabled={!activeFilePath && npmScriptNames.length === 0}
              title="Intelligent Run (Ctrl+Shift+R)"
              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
            >
              {effectiveSpec.id === "html" || effectiveSpec.id === "css" ? (
                <Globe className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>{smartRunLabel}</span>
            </button>
          )}

          {npmScriptNames.length > 0 && (
            <div className="flex items-center gap-1">
              <select
                value={selectedNpmScript}
                onChange={(e) => setSelectedNpmScript(e.target.value)}
                className="px-2 py-1 rounded-md text-xs font-mono orion-input"
                title="package.json script"
              >
                {npmScriptNames.map((sc) => (
                  <option key={sc} value={sc}>
                    npm: {sc}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleBuildOrRun(false, selectedNpmScript)}
                disabled={isRunning || !selectedNpmScript}
                title="Run selected npm script"
                className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-emerald-400 disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {runConfig?.html_entry && (
            <button
              type="button"
              onClick={() => openHtmlPreview(runConfig.html_entry)}
              title={`Preview ${runConfig.html_entry}`}
              className="px-2 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1 text-emerald-400"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Preview</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRunDebug}
            title="AI 8-Step Debugger"
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium flex items-center gap-1.5"
          >
            <Wrench className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Debug</span>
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

      {/* Mobile IDE Pane Switcher (keeps Editor/Files/AI Chat clean on phones) */}
      <div className="flex md:hidden border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs shrink-0">
        {([
          { id: "files", label: "Files" },
          { id: "editor", label: "Code Editor" },
          { id: "ai", label: "AI Chat" },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePane(tab.id)}
            className={`flex-1 py-2 font-medium border-b-2 transition-colors ${mobilePane === tab.id
                ? "border-blue-500 text-blue-400 bg-blue-500/5"
                : "border-transparent text-[var(--text-secondary)]"
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Honest Cloud Sandbox Notice when server-side remote execution is disabled */}
      {runConfig?.capability && runConfig.capability.execution_enabled === false && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-300 flex items-center justify-between gap-2 shrink-0">
          <span>
            Public Cloud Mode: Remote OS compiler/terminal execution is disabled for security. File editing, AST syntax checks, live HTML/CSS/JS Preview, and AI Coding Assistant remain active.
          </span>
        </div>
      )}

      {/* Main 3-Pane IDE Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Explorer */}
        {(showExplorer || mobilePane === "files") && (
          <aside
            className={`${mobilePane === "files" ? "flex w-full" : "hidden"} ${showExplorer ? "md:flex md:w-48 lg:w-52" : "md:hidden"
              } shrink-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] flex-col`}
          >
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Explorer
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalTab("import_project");
                    setIsAddModalOpen(true);
                  }}
                  className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                  title="Import project folder or ZIP"
                >
                  <FolderUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddModalTab("new_file");
                    setIsAddModalOpen(true);
                  }}
                  className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                  title="New file / folder / upload"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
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

        {/* Center Editor + Split Preview + Bottom 5-Tab Panel */}
        <div className={`${mobilePane === "editor" ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0`}>
          {/* Open File Tabs */}
          <div className="h-9 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center overflow-x-auto shrink-0">
            {openTabs.map((tab) => {
              const tabSpec = detectFileLanguage(tab.path);
              return (
                <div
                  key={tab.path}
                  onClick={() => openFile(tab.path)}
                  className={`h-full px-3 flex items-center gap-2 text-xs font-mono cursor-pointer border-r border-[var(--border-subtle)] shrink-0 ${activeFilePath === tab.path
                    ? "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-t-2 border-t-blue-500"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                >
                  <span className={`text-[9px] font-bold ${tabSpec.colorClass}`}>{tabSpec.shortTag}</span>
                  <span>{tab.path.split("/").pop()}</span>
                  {tab.isModified && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Unsaved changes" />}
                  <button
                    type="button"
                    onClick={(e) => handleCloseTab(tab.path, e)}
                    className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setAddModalTab("new_file");
                setIsAddModalOpen(true);
              }}
              title="Create New File"
              className="h-full px-2.5 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Monaco Code Editor + Optional Live HTML Preview */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <MonacoCodeEditor
              ref={editorRef}
              filePath={activeFilePath}
              value={code}
              language={effectiveSpec.monaco}
              problems={problems}
              onChange={handleEditorChange}
              onSave={() => handleSave()}
              onRun={() => handleBuildOrRun(false)}
              onBuild={() => handleBuildOrRun(true)}
              onCursorChange={(line, column) => setCursorPos({ line, column })}
              onSelectionChange={setSelection}
            />

            {previewUrl && (
              <HtmlPreviewPane
                previewUrl={previewUrl}
                entryFile={previewEntryFile}
                refreshKey={previewRefreshKey}
                onRefresh={() => setPreviewRefreshKey((k) => k + 1)}
                onClose={() => {
                  setPreviewUrl(null);
                  setCodeState("saved");
                }}
                onRuntimeError={(err) => {
                  setDebugConsoleLines((prev) => [
                    ...prev.slice(-29),
                    `[${err.source}] Ln ${err.line}: ${err.message}`,
                  ]);
                  setProblems((prev) => [
                    ...prev.slice(-29),
                    {
                      file: previewEntryFile,
                      line: err.line,
                      column: err.column,
                      severity: "error",
                      message: err.message,
                      source: err.source,
                    },
                  ]);
                }}
              />
            )}
          </div>

          {/* Editor Status Bar (Ln/Col + Language Detection & Manual Override + Execution Policy) */}
          <div className="h-6 px-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-mono text-[var(--text-muted)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 truncate">
              <span>{activeFilePath || "No file selected"}</span>
              <span>
                Ln {cursorPos.line}, Col {cursorPos.column}
              </span>
              <span>UTF-8</span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {runConfig?.capability && (
                <span className="hidden md:inline text-[10px] text-[var(--text-secondary)]">
                  Runner: {runConfig.capability.mode}
                </span>
              )}
              <select
                value={effectiveSpec.id}
                onChange={(e) => setManualLangOverride(e.target.value)}
                title="Detected language (click to override)"
                className="bg-transparent text-[var(--text-primary)] font-sans text-[11px] outline-none cursor-pointer"
              >
                {ALL_LANGUAGE_SPECS.map((spec) => (
                  <option key={spec.id} value={spec.id} className="bg-[#161b22] text-white">
                    {spec.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Bottom 5-Tab Development Panel */}
          <IdeBottomPanel
            activeTab={bottomTab}
            onTabChange={setBottomTab}
            projectId={projectId}
            execResult={execResult}
            staticResult={staticResult}
            liveSession={liveSession}
            onSendStdin={handleSendStdin}
            onClearLiveSession={() => setLiveSession(null)}
            isRunning={isRunning}
            onStopRun={handleStopRun}
            onClearOutput={() => {
              setExecResult(null);
              setStaticResult(null);
              setProblems([]);
              setCompilerLogs([]);
              setDebugConsoleLines([]);
            }}
            problems={problems}
            onJumpToProblem={async (prob) => {
              if (prob.file && prob.file !== activeFilePath) {
                await openFile(prob.file);
              }
              setTimeout(() => {
                editorRef.current?.jumpTo(prob.line || 1, prob.column || 1);
              }, 80);
            }}
            compilerLogs={compilerLogs}
            toolchain={runConfig?.toolchain || {}}
            debugConsoleLines={debugConsoleLines}
            debugProposal={debugProposal}
            onRunDebugger={handleRunDebug}
            onOpenDiffModal={() => setIsDiffOpen(true)}
            packageScripts={pkgScripts}
            onRunNpmScript={(sc) => handleBuildOrRun(false, sc)}
            onExplainError={() => triggerAiErrorAction(false)}
            onFixWithAi={() => triggerAiErrorAction(true)}
            stdinValue={programStdin}
            onStdinChange={setProgramStdin}
            executionMode={runConfig?.capability?.mode}
          />
        </div>

        {/* Right Context-Aware Resizable AI Coding Assistant */}
        {(showAssistant || mobilePane === "ai") && (
          <div className={`${mobilePane === "ai" ? "flex w-full" : "hidden"} ${showAssistant ? "md:flex md:w-auto" : "md:hidden"} min-h-0`}>
            <IdeAiChatPanel
              ref={aiChatRef}
              projectId={projectId}
              activeFilePath={activeFilePath}
              languageLabel={effectiveSpec.label}
              code={code}
              selection={selection}
              cursorPos={cursorPos}
              openTabs={openTabs.map((t) => t.path)}
              execResult={execResult}
              problems={problems}
              onInsertCode={handleInsertAiCode}
              onCreateNewFile={handleCreateFileFromAi}
              onReviewApplyDiff={handleReviewApplyDiffFromAi}
            />
          </div>
        )}
      </div>

      <AddModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={async (created) => {
          await loadTree(projectId);
          if (created) await openFile(created, projectId, true);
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
