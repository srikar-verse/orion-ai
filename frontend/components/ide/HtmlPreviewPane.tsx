"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw, ExternalLink, Monitor, Smartphone, X, Globe, AlertCircle } from "lucide-react";

interface PreviewErrorEvent {
  line: number;
  column: number;
  message: string;
  source: string;
}

interface HtmlPreviewPaneProps {
  previewUrl: string | null;
  entryFile: string;
  refreshKey: number;
  onRefresh: () => void;
  onClose: () => void;
  onRuntimeError?: (err: PreviewErrorEvent) => void;
}

export default function HtmlPreviewPane({
  previewUrl,
  entryFile,
  refreshKey,
  onRefresh,
  onClose,
  onRuntimeError,
}: HtmlPreviewPaneProps) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [jsErrors, setJsErrors] = useState<string[]>([]);

  useEffect(() => {
    setJsErrors([]);
  }, [refreshKey, previewUrl]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== "orion-preview") return;
      const msg = `${data.type}: ${data.message}`;
      setJsErrors((prev) => [...prev.slice(-19), msg]);
      onRuntimeError?.({
        line: Number(data.line) || 1,
        column: Number(data.column) || 1,
        message: String(data.message || "Preview error"),
        source: `browser (${data.type || "error"})`,
      });
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [onRuntimeError]);

  if (!previewUrl) return null;

  const fullUrl = `${previewUrl}${previewUrl.includes("?") ? "&" : "?"}v=${refreshKey}`;

  return (
    <div className="w-full md:w-[44%] shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col min-h-0">
      {/* Preview Toolbar */}
      <div className="h-9 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-xs font-medium truncate" title={entryFile}>
            Preview: {entryFile}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setViewport("desktop")}
            title="Desktop Viewport"
            className={`p-1 rounded ${viewport === "desktop" ? "bg-blue-600/20 text-blue-400" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewport("mobile")}
            title="Mobile Viewport (390px)"
            className={`p-1 rounded ${viewport === "mobile" ? "bg-blue-600/20 text-blue-400" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh Preview"
            className="p-1 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.open(fullUrl, "_blank", "noopener,noreferrer")}
            title="Open Preview in External Browser"
            className="p-1 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Preview"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sandboxed Iframe Container */}
      <div className="flex-1 min-h-0 bg-[#11141a] p-2 flex items-center justify-center overflow-auto">
        <iframe
          key={`${previewUrl}-${refreshKey}`}
          src={fullUrl}
          title={`Orion Live Preview - ${entryFile}`}
          sandbox="allow-scripts allow-forms allow-modals"
          className={`h-full bg-white rounded border border-[var(--border-subtle)] shadow-sm transition-all ${
            viewport === "mobile" ? "w-[390px] max-w-full" : "w-full"
          }`}
        />
      </div>

      {jsErrors.length > 0 && (
        <div className="max-h-24 overflow-y-auto px-3 py-1.5 bg-rose-950/40 border-t border-rose-500/30 text-[11px] font-mono text-rose-300 space-y-0.5 shrink-0">
          {jsErrors.map((err, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
              <span className="break-all">{err}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
