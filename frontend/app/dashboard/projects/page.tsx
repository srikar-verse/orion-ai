"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import { FolderGit2, Folder, FileCode, ArrowRight, Plus, Terminal } from "lucide-react";
import toast from "react-hot-toast";

interface WorkspaceFile {
  path: string;
  name: string;
  size: number;
}

export default function ProjectsPage() {
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadTree() {
      try {
        const res = await api.get("/api/workspace/tree");
        setFiles(res.files || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadTree();
  }, []);

  return (
    <div className="space-y-6 text-left">
      <div className="flex items-center justify-between border-b border-white/5 pb-4">
        <div>
          <h1 className="text-2xl font-black font-outfit text-white tracking-tight flex items-center gap-2">
            <FolderGit2 className="w-6 h-6 text-amber-400" /> Projects & Workspace Explorer
          </h1>
          <p className="text-xs text-white/40 font-semibold mt-0.5">
            Local developer workspace tree and active repository modules.
          </p>
        </div>

        <Link
          href="/dashboard/coding"
          className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all"
        >
          <Terminal className="w-4 h-4" /> Launch Code Assistant
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-panel p-5 rounded-3xl border border-white/5 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
            <FolderGit2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white font-outfit">ORION AI Repository</h3>
            <p className="text-[10px] text-white/40 font-mono mt-0.5">Root: /orion-ai</p>
          </div>
          <p className="text-xs text-white/60 leading-relaxed font-medium">
            Full-stack AI SaaS application architecture built with Next.js 14, FastAPI, SQLAlchemy, and Multi-Agent Orchestration.
          </p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-white/5 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-violet-500/10 text-violet-400 flex items-center justify-center border border-violet-500/20">
            <FileCode className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white font-outfit">Frontend Portal</h3>
            <p className="text-[10px] text-white/40 font-mono mt-0.5">Path: /frontend</p>
          </div>
          <p className="text-xs text-white/60 leading-relaxed font-medium">
            Next.js App Router with glassmorphic dark interface, SSE stream parser, and Monaco-style coding assistant layout.
          </p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-white/5 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <Terminal className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white font-outfit">Backend Core Gateway</h3>
            <p className="text-[10px] text-white/40 font-mono mt-0.5">Path: /backend</p>
          </div>
          <p className="text-xs text-white/60 leading-relaxed font-medium">
            FastAPI microservices gateway, SQLite/PostgreSQL engine, PyJWT auth, and Multi-Agent Execution service.
          </p>
        </div>
      </div>

      {/* Files Index Table */}
      <div className="glass-panel rounded-3xl p-6 border border-white/5">
        <h3 className="text-xs font-bold text-white uppercase tracking-wider font-outfit mb-4 flex items-center gap-2">
          <Folder className="w-4 h-4 text-violet-400" /> Workspace Directory File Tree ({files.length} indexed)
        </h3>

        <div className="space-y-1.5 max-h-96 overflow-y-auto pr-2">
          {files.map((file, idx) => (
            <div key={idx} className="flex items-center justify-between p-2.5 rounded-xl bg-[#0c091f] border border-white/5 text-xs font-medium">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileCode className="w-4 h-4 text-violet-400 shrink-0" />
                <span className="text-white truncate font-mono">{file.path}</span>
              </div>
              <span className="text-[10px] text-white/40 font-mono shrink-0">{(file.size / 1024).toFixed(1)} KB</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
