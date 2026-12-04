"use client";

import React from "react";

export interface StatusIndicatorProps {
  status?: "online" | "offline" | "busy" | "passing" | "failing" | "warning";
  label?: string;
  className?: string;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({
  status = "online",
  label,
  className = "",
}) => {
  const statusColors = {
    online: "bg-emerald-400 shadow-[0_0_8px_#10b981]",
    passing: "bg-emerald-400 shadow-[0_0_8px_#10b981]",
    busy: "bg-[#00F0FF] shadow-[0_0_10px_#00F0FF] animate-pulse",
    warning: "bg-amber-400 shadow-[0_0_8px_#f59e0b]",
    failing: "bg-rose-500 shadow-[0_0_8px_#f43f5e]",
    offline: "bg-slate-600",
  };

  return (
    <div className={`inline-flex items-center gap-2 select-none font-mono ${className}`}>
      <span className="relative flex h-2.5 w-2.5">
        {(status === "online" || status === "passing" || status === "busy") && (
          <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${statusColors[status]}`} />
        )}
        <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${statusColors[status]}`} />
      </span>
      {label && <span className="text-xs font-semibold text-[#e2e8f0] font-mono">{label}</span>}
    </div>
  );
};
