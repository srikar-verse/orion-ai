"use client";

import React from "react";
import { Loader2 } from "lucide-react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "cyan";
  size?: "sm" | "md" | "lg";
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = "primary",
  size = "md",
  isLoading = false,
  icon,
  className = "",
  disabled,
  ...props
}) => {
  const baseStyles = "inline-flex items-center justify-center font-mono font-bold rounded-md transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#00F0FF]/40 disabled:opacity-50 disabled:cursor-not-allowed select-none";

  const variants = {
    primary: "bg-gradient-to-r from-[#2563eb] to-[#00F0FF] hover:from-[#1d4ed8] hover:to-[#00d0e0] text-white shadow-[0_0_15px_rgba(0,240,255,0.3)] border border-[#00F0FF]/40 active:scale-[0.98]",
    cyan: "bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 text-[#00F0FF] border border-[#00F0FF]/40 shadow-[0_0_12px_rgba(0,240,255,0.2)] active:scale-[0.98]",
    secondary: "bg-[#071525] hover:bg-[#0b1f33] text-[#e2e8f0] border border-[#00F0FF]/20 hover:border-[#00F0FF]/50 active:scale-[0.98]",
    outline: "border border-[#00F0FF]/30 hover:border-[#00F0FF] bg-transparent text-[#00F0FF] hover:bg-[#00F0FF]/10 active:scale-[0.98]",
    ghost: "hover:bg-[#0b1f33] text-[#94a3b8] hover:text-[#00F0FF]",
    danger: "bg-rose-600 hover:bg-rose-500 text-white shadow-[0_0_12px_rgba(244,63,94,0.3)] border border-rose-400/40 active:scale-[0.98]",
  };

  const sizes = {
    sm: "px-2.5 py-1.5 text-xs gap-1.5",
    md: "px-3.5 py-2 text-xs gap-2",
    lg: "px-5 py-2.5 text-sm gap-2.5",
  };

  return (
    <button
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? <Loader2 className="w-4 h-4 animate-spin text-current shrink-0" /> : icon ? <span className="shrink-0">{icon}</span> : null}
      <span>{children}</span>
    </button>
  );
};

