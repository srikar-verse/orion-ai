"use client";

import React, { useEffect, useState } from "react";
import { X, FilePlus, FolderPlus, Upload, FolderUp } from "lucide-react";
import { api } from "../../../services/api";
import toast from "react-hot-toast";

export type AddModalTab = "new_file" | "new_folder" | "upload" | "import_project";

interface AddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (createdFilePath?: string) => void;
  currentDirectory?: string;
  projectId?: number | null;
  initialTab?: AddModalTab;
}

const SKIP_DIRS = new Set([".git", "node_modules", ".next", "venv", ".venv", "__pycache__", "dist", "build", ".orion_backups"]);

export default function AddModal({
  isOpen,
  onClose,
  onSuccess,
  currentDirectory = ".",
  projectId = null,
  initialTab = "new_file",
}: AddModalProps) {
  const [activeTab, setActiveTab] = useState<AddModalTab>(initialTab);
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [folderName, setFolderName] = useState("");
  const [uploadTargetDir, setUploadTargetDir] = useState(currentDirectory === "." ? "" : currentDirectory);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<FileList | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const normalizeRel = (base: string, name: string) => {
    const cleanName = name.trim().replace(/^\/+/, "");
    if (!base || base === ".") return cleanName;
    return `${base.replace(/\/+$/, "")}/${cleanName}`;
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileName.trim()) return;
    setIsLoading(true);
    try {
      const targetPath = normalizeRel(currentDirectory, fileName);
      await api.post("/api/workspace/write", {
        path: targetPath,
        content: fileContent,
        project_id: projectId,
      });
      toast.success(`Created ${targetPath}`);
      setFileName("");
      setFileContent("");
      onSuccess(targetPath);
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to create file");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    setIsLoading(true);
    try {
      const targetPath = normalizeRel(currentDirectory, folderName);
      await api.post("/api/workspace/create-folder", {
        path: targetPath,
        project_id: projectId,
      });
      toast.success(`Created folder ${targetPath}`);
      setFolderName("");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to create folder");
    } finally {
      setIsLoading(false);
    }
  };

  const handleUploadFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("target_dir", uploadTargetDir.trim() || ".");
      if (projectId !== null) {
        formData.append("project_id", String(projectId));
      }

      const res = await api.post("/api/workspace/upload-file", formData);
      toast.success(`Uploaded ${res.path}`);
      setSelectedFile(null);
      onSuccess(res.path);
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleImportZip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zipFile) return;
    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", zipFile);
      if (projectId !== null) {
        formData.append("project_id", String(projectId));
      }
      const res = await api.post("/api/workspace/import-zip", formData);
      toast.success(`Imported ${res.imported_count} file(s) from archive`);
      setZipFile(null);
      onSuccess(res.files?.[0]);
      onClose();
    } catch (err: any) {
      toast.error(err.message || "ZIP import failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleImportFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderFiles || folderFiles.length === 0) return;
    setIsLoading(true);
    try {
      const items: { path: string; content: string }[] = [];
      for (let i = 0; i < folderFiles.length && items.length < 200; i++) {
        const file = folderFiles[i] as File & { webkitRelativePath?: string };
        const rawRel = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
        const segments = rawRel.split("/").filter(Boolean);
        // Strip top-level chosen folder name when importing folder contents
        const rel = segments.length > 1 ? segments.slice(1).join("/") : segments[0];
        if (!rel || segments.some((s) => SKIP_DIRS.has(s))) continue;
        if (file.size > 500 * 1024) continue;
        const text = await file.text();
        items.push({ path: rel, content: text });
      }
      if (items.length === 0) {
        toast.error("No readable source files found in selected folder.");
        setIsLoading(false);
        return;
      }
      const res = await api.post("/api/workspace/import-files", {
        project_id: projectId,
        files: items,
      });
      toast.success(`Imported ${res.imported_count} file(s) into workspace`);
      setFolderFiles(null);
      onSuccess(res.files?.[0]);
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Folder import failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={onClose}>
      <div
        className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="font-semibold text-sm text-[var(--text-primary)]">Workspace Explorer Actions</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs overflow-x-auto">
          {[
            { id: "new_file", label: "New File", icon: FilePlus },
            { id: "new_folder", label: "New Folder", icon: FolderPlus },
            { id: "upload", label: "Upload File", icon: Upload },
            { id: "import_project", label: "Import Project", icon: FolderUp },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as AddModalTab)}
                className={`flex items-center gap-1.5 px-3 py-2.5 border-b-2 font-medium whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? "border-blue-500 text-blue-400"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5">
          {activeTab === "new_file" && (
            <form onSubmit={handleCreateFile} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">File Path</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. src/main.py or index.html or Main.java"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono orion-input"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Initial Content (optional)</label>
                <textarea
                  rows={5}
                  placeholder="// Starter code..."
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-xs font-mono orion-input resize-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                  Cancel
                </button>
                <button type="submit" disabled={isLoading} className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                  {isLoading ? "Creating..." : "Create File"}
                </button>
              </div>
            </form>
          )}

          {activeTab === "new_folder" && (
            <form onSubmit={handleCreateFolder} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Folder Path</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. src/components or assets"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono orion-input"
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                  Cancel
                </button>
                <button type="submit" disabled={isLoading} className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                  {isLoading ? "Creating..." : "Create Folder"}
                </button>
              </div>
            </form>
          )}

          {activeTab === "upload" && (
            <form onSubmit={handleUploadFile} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Target Subdirectory</label>
                <input
                  type="text"
                  placeholder="Leave blank for project root (.)"
                  value={uploadTargetDir}
                  onChange={(e) => setUploadTargetDir(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono orion-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Choose File</label>
                <input
                  type="file"
                  required
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-elevated)] file:text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                  Cancel
                </button>
                <button type="submit" disabled={isLoading || !selectedFile} className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                  {isLoading ? "Uploading..." : "Upload File"}
                </button>
              </div>
            </form>
          )}

          {activeTab === "import_project" && (
            <div className="space-y-5">
              <form onSubmit={handleImportFolder} className="space-y-3 p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                    Open Existing Local Project Folder
                  </label>
                  <p className="text-[11px] text-[var(--text-muted)] mb-2">
                    Preserves folder structure (`node_modules`, `.git`, `venv` skipped automatically).
                  </p>
                  <input
                    type="file"
                    {...({ webkitdirectory: "", directory: "" } as any)}
                    multiple
                    onChange={(e) => setFolderFiles(e.target.files)}
                    className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface)] file:text-[var(--text-primary)]"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isLoading || !folderFiles || folderFiles.length === 0}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                  >
                    {isLoading ? "Importing..." : "Import Folder"}
                  </button>
                </div>
              </form>

              <form onSubmit={handleImportZip} className="space-y-3 p-3.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                    Import Project from .ZIP Archive
                  </label>
                  <input
                    type="file"
                    accept=".zip"
                    onChange={(e) => setZipFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface)] file:text-[var(--text-primary)]"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isLoading || !zipFile}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {isLoading ? "Extracting..." : "Import ZIP"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
