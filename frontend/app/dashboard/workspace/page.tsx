"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../services/api";
import { 
  FileText, 
  Mail, 
  User, 
  Lightbulb, 
  BookOpen, 
  Save, 
  Copy, 
  Trash2, 
  Plus, 
  PenTool, 
  Sparkles, 
  Check, 
  FolderOpen,
  Loader2
} from "lucide-react";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";

interface SavedDoc {
  id: number;
  title: string;
  content: string;
  type: string;
  created_at: string;
}

export default function WorkspacePage() {
  const searchParams = useSearchParams();
  const docIdParam = searchParams.get("id");

  const [activeTemplate, setActiveTemplate] = useState("report");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  
  // Editor state
  const [editorTitle, setEditorTitle] = useState("Untitled Document");
  const [editorContent, setEditorContent] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeSavedDocId, setActiveSavedDocId] = useState<number | null>(null);

  // Saved docs list
  const [savedDocs, setSavedDocs] = useState<SavedDoc[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);

  const templates = [
    { type: "report", name: "Business Report", icon: FileText, desc: "Create structural corporate reviews", fields: [
        { key: "topic", label: "Report Focus", placeholder: "e.g. Q3 Sales performance & growth factors" },
        { key: "audience", label: "Target Audience", placeholder: "e.g. Board of directors, investors" },
        { key: "keywords", label: "Core Keywords", placeholder: "e.g. revenue, sales funnel, conversion" }
      ]
    },
    { type: "email", name: "Client Email", icon: Mail, desc: "Format professional letters", fields: [
        { key: "title", label: "Email Subject Line", placeholder: "e.g. Project Milestone Update Notification" },
        { key: "topic", label: "Core Announcement / Topic", placeholder: "e.g. Completed beta UI integration, testing feedback needed" },
        { key: "audience", label: "Recipient Name / Team", placeholder: "e.g. Product Manager, client team" }
      ]
    },
    { type: "resume", name: "Resume Draft", icon: User, desc: "Generate professional profile drafts", fields: [
        { key: "name", label: "Candidate Full Name", placeholder: "e.g. Srikar" },
        { key: "role", label: "Target Professional Title", placeholder: "e.g. Senior Software Engineer" },
        { key: "skills", label: "Core Technical Skills", placeholder: "e.g. Python, Next.js, FastAPI, Docker" },
        { key: "experience", label: "Years of Experience", placeholder: "e.g. 5 years" }
      ]
    },
    { type: "idea", name: "Project Idea", icon: Lightbulb, desc: "Ideate system proposals", fields: [
        { key: "title", label: "Project Title / Focus", placeholder: "e.g. Smart Telemetry Hub" },
        { key: "topic", label: "Industry Sector / Problem", placeholder: "e.g. Multi-cloud cost tracking & cluster sizing predictions" },
        { key: "audience", label: "End User Audience", placeholder: "e.g. DevOps engineers, finance departments" }
      ]
    },
    { type: "note", name: "Technical Docs", icon: BookOpen, desc: "Compile module guides", fields: [
        { key: "title", label: "Documentation Title", placeholder: "e.g. Setup guide for JWT endpoints" },
        { key: "topic", label: "Module Specifications", placeholder: "e.g. FastAPI security module, OAuth2 password scopes" },
        { key: "audience", label: "Developer Audience", placeholder: "e.g. Core backend engineering developers" }
      ]
    }
  ];

  useEffect(() => {
    loadSavedDocs();
  }, []);

  useEffect(() => {
    if (docIdParam && savedDocs.length > 0) {
      const docId = parseInt(docIdParam);
      const doc = savedDocs.find(d => d.id === docId);
      if (doc) {
        handleLoadDocument(doc);
      }
    }
  }, [docIdParam, savedDocs]);

  const loadSavedDocs = async () => {
    try {
      const data = await api.get("/api/workspace/documents");
      setSavedDocs(data);
    } catch (err) {
      toast.error("Failed to load saved templates");
    } finally {
      setDocsLoading(false);
    }
  };

  const handleInputChange = (key: string, value: string) => {
    setInputs({
      ...inputs,
      [key]: value
    });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const template = templates.find((t) => t.type === activeTemplate);
    if (!template) return;

    const missing = template.fields.find(f => !inputs[f.key]?.trim());
    if (missing) {
      toast.error(`Please specify '${missing.label}'`);
      return;
    }

    setIsGenerating(true);
    setEditorContent("");
    setActiveSavedDocId(null);
    
    const computedTitle = inputs.title || inputs.topic || `${template.name} Draft`;
    setEditorTitle(computedTitle);

    try {
      await api.streamSSE(
        "/api/workspace/generate",
        {
          template_type: activeTemplate,
          inputs
        },
        (chunk) => {
          setEditorContent((prev) => prev + chunk);
        },
        () => {
          setIsGenerating(false);
          toast.success("Workspace compilation completed");
        },
        (error) => {
          toast.error(error.message || "Failed to generate template text");
          setIsGenerating(false);
        }
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to establish template generator stream");
      setIsGenerating(false);
    }
  };

  const handleSaveDocument = async () => {
    if (!editorContent.trim()) {
      toast.error("No text content available to save");
      return;
    }

    try {
      const payload = {
        title: editorTitle,
        content: editorContent,
        type: activeTemplate
      };

      if (activeSavedDocId) {
        const updated = await api.put(`/api/workspace/documents/${activeSavedDocId}`, payload);
        setSavedDocs(savedDocs.map(d => d.id === activeSavedDocId ? updated : d));
        toast.success("Workspace document modified");
      } else {
        const saved = await api.post("/api/workspace/documents", payload);
        setSavedDocs([saved, ...savedDocs]);
        setActiveSavedDocId(saved.id);
        toast.success("Workspace document saved");
      }
    } catch (err) {
      toast.error("Failed to save document");
    }
  };

  const handleDeleteDocument = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this document?")) return;

    try {
      await api.delete(`/api/workspace/documents/${id}`);
      setSavedDocs(savedDocs.filter(d => d.id !== id));
      if (activeSavedDocId === id) {
        setActiveSavedDocId(null);
        setEditorTitle("Untitled Document");
        setEditorContent("");
      }
      toast.success("Document deleted");
    } catch (err) {
      toast.error("Failed to delete document");
    }
  };

  const handleLoadDocument = (doc: SavedDoc) => {
    setActiveSavedDocId(doc.id);
    setEditorTitle(doc.title);
    setEditorContent(doc.content);
    setActiveTemplate(doc.type);
    setInputs({
      topic: doc.title,
      title: doc.title
    });
    toast.success(`Loaded "${doc.title}"`);
  };

  const copyText = () => {
    navigator.clipboard.writeText(editorContent);
    setCopied(true);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  const currentTemplate = templates.find((t) => t.type === activeTemplate) || templates[0];

  return (
    <div className="space-y-6">
      {/* Template tabs */}
      <div className="glass-panel p-3 rounded-3xl flex flex-wrap gap-2">
        {templates.map((t) => {
          const TabIcon = t.icon;
          const isActive = activeTemplate === t.type;
          return (
            <button
              key={t.type}
              onClick={() => {
                setActiveTemplate(t.type);
                setInputs({});
                setActiveSavedDocId(null);
              }}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                isActive 
                  ? "bg-violet-600 text-white shadow shadow-violet-500/20" 
                  : "text-white/50 hover:bg-white/5"
              }`}
            >
              <TabIcon className="w-4 h-4" />
              <span>{t.name}</span>
            </button>
          );
        })}
      </div>

      {/* Inputs / Editor view split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-14rem)]">
        
        {/* Left Side: Parameters Form */}
        <div className="lg:col-span-4 glass-panel rounded-3xl p-5 flex flex-col h-full overflow-hidden">
          <div className="px-1 border-b border-slate-100 dark:border-slate-800/40 pb-3 mb-4 shrink-0">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">{currentTemplate.name} Setup</h3>
          </div>

          <form onSubmit={handleGenerate} className="flex-1 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <p className="text-[10px] text-slate-400 leading-normal font-semibold">{currentTemplate.desc}</p>
              
              {currentTemplate.fields.map((field) => (
                <div key={field.key} className="space-y-1.5">
                  <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wide">
                    {field.label}
                  </label>
                  <input
                    type="text"
                    value={inputs[field.key] || ""}
                    onChange={(e) => handleInputChange(field.key, e.target.value)}
                    className="w-full bg-[#0c091f] border border-white/5 focus:border-violet-500/40 focus:ring-1 focus:ring-violet-500/20 rounded-xl py-2 px-3 text-xs text-white placeholder-white/20 outline-none transition-all duration-300"
                    placeholder={field.placeholder}
                    required
                  />
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={isGenerating}
              className="w-full mt-4 bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white font-bold text-xs rounded-xl py-3 flex items-center justify-center gap-2 shadow-md active:scale-[0.98] disabled:opacity-50 shrink-0"
            >
              <Sparkles className="w-4 h-4 fill-white/20 animate-pulse" /> Stream Workspace Document
            </button>
          </form>
        </div>

        {/* Right Side: Text Editor Area */}
        <div className="lg:col-span-8 bg-[#130f2c] border border-white/5 rounded-3xl flex flex-col overflow-hidden h-full">
          <div className="px-4 py-2.5 border-b border-white/5 bg-[#0f0b24] flex items-center justify-between">
            <input
              type="text"
              value={editorTitle}
              onChange={(e) => setEditorTitle(e.target.value)}
              className="bg-transparent text-xs font-bold text-white outline-none border-b border-transparent focus:border-violet-500 w-64"
            />
            
            <div className="flex items-center gap-1.5">
              {editorContent && (
                <>
                  <button
                    onClick={copyText}
                    className="p-1.5 rounded-lg hover:bg-white/5 text-white/40 hover:text-white"
                    title="Copy Document Text"
                  >
                    {copied ? <Check className="w-4.5 h-4.5 text-emerald-400" /> : <Copy className="w-4.5 h-4.5" />}
                  </button>
                  <button
                    onClick={handleSaveDocument}
                    className="p-1.5 rounded-lg hover:bg-white/5 text-white/40 hover:text-violet-400"
                    title="Save File to Database"
                  >
                    <Save className="w-4.5 h-4.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            value={editorContent}
            onChange={(e) => setEditorContent(e.target.value)}
            className="flex-1 w-full bg-slate-50/10 dark:bg-slate-950/20 p-6 font-mono text-xs text-slate-700 dark:text-slate-200 resize-none outline-none leading-relaxed overflow-y-auto"
            placeholder="# System template compiler ready...\nSpecify parameters on the left and click Stream Workspace Document."
          />
        </div>
      </div>

      {/* Saved drafts section */}
      <div className="glass-panel p-5 rounded-3xl">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-1.5">
          <FolderOpen className="w-4.5 h-4.5 text-slate-400" /> Saved Workspace Files
        </h3>

        {docsLoading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-10 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            ))}
          </div>
        ) : savedDocs.length === 0 ? (
          <div className="text-center py-6 border border-dashed border-slate-200/50 dark:border-slate-800/80 rounded-2xl">
            <p className="text-xs text-slate-500 font-semibold">No saved documents detected. Click Save inside editor to archive templates.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800/40 text-[9px] font-bold text-slate-400 uppercase">
                  <th className="py-2.5">Document Title</th>
                  <th className="py-2.5">Template Class</th>
                  <th className="py-2.5">Saved Date</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/40 text-xs">
                {savedDocs.map((doc) => (
                  <tr 
                    key={doc.id}
                    onClick={() => handleLoadDocument(doc)}
                    className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20 cursor-pointer transition-colors"
                  >
                    <td className="py-3 font-bold text-slate-800 dark:text-slate-200">{doc.title}</td>
                    <td className="py-3 capitalize text-slate-500 dark:text-slate-400">{doc.type}</td>
                    <td className="py-3 text-slate-400">{new Date(doc.created_at).toLocaleDateString()}</td>
                    <td className="py-3 text-right">
                      <button
                        onClick={(e) => handleDeleteDocument(doc.id, e)}
                        className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
