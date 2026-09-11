"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../../services/api";
import { 
  FileText, 
  UploadCloud, 
  Trash2, 
  ChevronRight, 
  Sparkles, 
  AlertCircle,
  MessageSquare,
  File,
  FileImage,
  Loader2,
  CheckCircle2
} from "lucide-react";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";

interface DocumentItem {
  id: number;
  filename: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

interface DocSummary {
  id: number;
  filename: string;
  summary: string;
}

export default function FilesPage() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [summaryData, setSummaryData] = useState<DocSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadDocuments();
  }, []);

  const loadDocuments = async () => {
    try {
      const data = await api.get("/api/documents");
      setDocuments(data);
    } catch (err) {
      toast.error("Failed to load uploaded files list");
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    const allowedExtensions = ["pdf", "docx", "doc", "txt", "png", "jpg", "jpeg", "webp"];
    const ext = file.name.split(".").pop()?.toLowerCase() || "";

    if (!allowedExtensions.includes(ext)) {
      toast.error("Invalid file format. Please upload PDF, DOCX, TXT or images.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("File exceeds maximum 10MB limits");
      return;
    }

    setUploading(true);
    const toastId = toast.loading(`Uploading and indexing ${file.name}...`);

    try {
      const formData = new FormData();
      formData.append("file", file);
      
      const newDoc = await api.post("/api/documents/upload", formData);
      setDocuments([newDoc, ...documents]);
      setSelectedDocId(newDoc.id);
      setSummaryData(null);
      toast.success("Document segments indexed successfully!", { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Failed to upload document", { id: toastId });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDeleteDocument = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this document?")) return;

    try {
      await api.delete(`/api/documents/${id}`);
      setDocuments(documents.filter((d) => d.id !== id));
      if (selectedDocId === id) {
        setSelectedDocId(null);
        setSummaryData(null);
      }
      toast.success("Document deleted");
    } catch (err) {
      toast.error("Failed to delete document");
    }
  };

  const handleFetchSummary = async (id: number) => {
    setSelectedDocId(id);
    setSummaryLoading(true);
    setSummaryData(null);

    try {
      const summary = await api.get(`/api/documents/${id}/summary`);
      setSummaryData(summary);
    } catch (err: any) {
      toast.error("Failed to compile summary text");
    } finally {
      setSummaryLoading(false);
    }
  };

  const navigateToChat = (id: number) => {
    router.push(`/dashboard/chat`);
    toast.success("Opening chat interface. Use clip icon to attach file.");
  };

  const formatBytes = (bytes: number, decimals = 2) => {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["Bytes", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.startsWith("image/")) return FileImage;
    if (mimeType.includes("pdf")) return FileText;
    return File;
  };

  const selectedDoc = documents.find((d) => d.id === selectedDocId);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-8.5rem)]">
        
        {/* Left Side: Drag zone + Files log */}
        <div className="lg:col-span-7 bg-[#130f2c] border border-white/5 rounded-3xl p-5 flex flex-col h-full overflow-hidden">
          
          {/* Uploader drag-box */}
          <div 
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-white/10 hover:border-violet-500/50 rounded-2xl p-6 text-center cursor-pointer transition-all bg-[#0c091f]/40 hover:bg-[#0c091f]/80 flex flex-col items-center justify-center min-h-[140px] shrink-0 group"
          >
            <input 
              ref={fileInputRef}
              type="file" 
              className="hidden" 
              onChange={handleFileUpload}
              accept=".pdf,.docx,.doc,.txt,.png,.jpg,.jpeg,.webp"
            />
            
            {uploading ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="w-8 h-8 text-violet-400 animate-spin" />
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Parsing segments...</span>
              </div>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-violet-400 mb-3 group-hover:scale-105 transition-transform duration-300" />
                <h4 className="text-xs font-bold text-white mb-0.5 font-outfit">Import Reference files</h4>
                <p className="text-[9px] text-white/40 font-semibold tracking-wide">PDF, DOCX, TXT or Images up to 10MB</p>
              </>
            )}
          </div>

          <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest my-4 shrink-0">Reference Library</h3>

          {/* List indexes */}
          <div className="flex-1 overflow-y-auto space-y-2 pr-1.5">
            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
                ))}
              </div>
            ) : documents.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-xs">
                No indexed files detected. Import references to verify OCR parser nodes.
              </div>
            ) : (
              documents.map((doc) => {
                const isSelected = selectedDocId === doc.id;
                const Icon = getFileIcon(doc.mime_type);
                
                return (
                  <div
                    key={doc.id}
                    onClick={() => handleFetchSummary(doc.id)}
                    className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all duration-300 ${
                      isSelected 
                        ? "bg-[#0f0b24] border-white/10 text-white" 
                        : "border-transparent text-white/50 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="p-2 rounded-xl bg-violet-500/10 text-violet-400 shrink-0">
                        <Icon className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0 text-left">
                        <h4 className="text-xs font-bold truncate max-w-[240px] leading-none">{doc.filename}</h4>
                        <p className="text-[9px] text-white/40 font-semibold mt-1 uppercase">{formatBytes(doc.file_size)} • {doc.mime_type.split("/")[1] || "doc"}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={(e) => handleDeleteDocument(doc.id, e)}
                        className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-red-500"
                        title="Delete Document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <ChevronRight className="w-4.5 h-4.5 text-slate-400" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Document Summary Console */}
        <div className="lg:col-span-5 bg-[#130f2c] border border-white/5 rounded-3xl p-5 flex flex-col h-full overflow-hidden">
          <div className="px-1 border-b border-white/5 pb-3 mb-4 shrink-0">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider text-left">Document Summary Panel</h3>
          </div>

          <div className="flex-1 overflow-y-auto">
            {summaryLoading ? (
              <div className="h-full flex flex-col items-center justify-center text-white/40 gap-2">
                <Loader2 className="w-6 h-6 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
                <span className="text-[10px] font-bold uppercase tracking-wider">Extracting summary data...</span>
              </div>
            ) : !selectedDocId ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-[200px] mx-auto text-white/30 gap-3">
                <AlertCircle className="w-8 h-8 text-white/20" />
                <div>
                  <h4 className="text-xs font-bold text-white/60 mb-1">Select file</h4>
                  <p className="text-[9px] text-white/30 leading-normal font-semibold">
                    Select an indexed source on the left to trigger the analysis summarizing console.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-[#0f0b24] p-3 rounded-xl border border-white/5 text-left">
                  <h4 className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Active File Context
                  </h4>
                  <p className="text-xs font-bold text-white truncate">{selectedDoc?.filename}</p>
                </div>

                <div className="bg-[#0f0b24] p-4 rounded-xl border border-white/5 text-left">
                  <h4 className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 animate-spin" /> Document Synthesis Summary
                  </h4>
                  <div className="text-xs text-white/80 leading-relaxed whitespace-pre-wrap font-sans font-medium">
                    {summaryData?.summary || "No segment summary available."}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-2">
                  <button
                    onClick={() => selectedDocId && navigateToChat(selectedDocId)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white rounded-xl shadow transition-all active:scale-[0.98]"
                  >
                    <MessageSquare className="w-4 h-4" /> Open In Dialogue Chat
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
