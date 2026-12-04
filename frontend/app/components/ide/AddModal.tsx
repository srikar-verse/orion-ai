"use client";

import React, { useState } from "react";
import { X, FilePlus, FolderPlus, Upload } from "lucide-react";
import { api } from "../../../services/api";
import toast from "react-hot-toast";

export type AddModalTab = "new_file" | "new_folder" | "upload";

interface AddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (createdFilePath?: string) => void;
  currentDirectory?: string;
  projectId?: number | null;
  initialTab?: AddModalTab;
}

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
  const [isLoading, setIsLoading] = useState(false);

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={onClose}>
      <div
        className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="font-semibold text-sm text-[var(--text-primary)]">Add to Project Workspace</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs">
          {[
            { id: "new_file", label: "New File", icon: FilePlus },
            { id: "new_folder", label: "New Folder", icon: FolderPlus },
            { id: "upload", label: "Upload File", icon: Upload },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as AddModalTab)}
                className={`flex items-center gap-1.5 px-3 py-2.5 border-b-2 font-medium transition-colors ${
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
                  placeholder="e.g. src/utils.py"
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
                  placeholder="e.g. src/components"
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
        </div>
      </div>
    </div>
  );
}
