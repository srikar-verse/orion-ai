"use client";

import React, { useState } from "react";
import { Check, Copy, Code2 } from "lucide-react";
import toast from "react-hot-toast";

interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  className?: string;
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  language = "text",
  filename,
  className = "",
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    toast.success("Code copied");
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={`rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[#0b0e14] font-mono text-xs ${className}`}>
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#161b22] border-b border-[var(--border-subtle)] select-none">
        <div className="flex items-center gap-2 text-[#8b949e]">
          <Code2 className="w-3.5 h-3.5 text-blue-400" />
          <span className="font-medium text-[#e6edf3] text-[11px]">{filename || language}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-[#8b949e] hover:text-white hover:bg-[#21262d] rounded transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <div className="p-3.5 overflow-x-auto text-[#e6edf3] leading-relaxed max-h-[460px]">
        <pre><code>{code}</code></pre>
      </div>
    </div>
  );
};
