"use client";

import React from "react";

interface LogoProps {
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  variant?: "primary" | "compact" | "auth" | "sidebar" | "mark";
  showText?: boolean;
}

export const OrionLogo: React.FC<LogoProps> = ({
  className = "",
  size = "md",
  showText = true,
}) => {
  const sizeDimensions = {
    sm: { icon: 22, font: "text-sm", gap: "gap-2" },
    md: { icon: 28, font: "text-base", gap: "gap-2.5" },
    lg: { icon: 34, font: "text-lg", gap: "gap-2.5" },
    xl: { icon: 44, font: "text-xl", gap: "gap-3" },
  }[size];

  const dim = sizeDimensions.icon;

  return (
    <div className={`inline-flex items-center ${sizeDimensions.gap} select-none ${className}`}>
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        <rect x="2" y="2" width="32" height="32" rx="8" fill="#1D4ED8" fillOpacity="0.14" stroke="#3B82F6" strokeOpacity="0.45" strokeWidth="1.25" />
        <path d="M18 8L27 25H9L18 8Z" fill="#3B82F6" fillOpacity="0.22" stroke="#60A5FA" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="18" cy="19" r="2.2" fill="#93C5FD" />
      </svg>

      {showText && (
        <div className="flex items-center gap-1.5 font-sans tracking-tight">
          <span className={`font-semibold tracking-tight text-[var(--text-primary)] ${sizeDimensions.font}`}>
            Orion
          </span>
          <span className="font-mono font-medium text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded text-[11px] border border-blue-500/25">
            AI
          </span>
        </div>
      )}
    </div>
  );
};
