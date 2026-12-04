"use client";

import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  hoverable?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  className = "",
  hoverable = false,
  ...props
}) => {
  return (
    <div
      className={`bg-[#0b1f33]/80 backdrop-blur-md border border-[#00F0FF]/20 rounded-xl p-5 shadow-lg transition-all duration-200 ${
        hoverable ? "hover:border-[#00F0FF]/50 hover:shadow-[0_0_20px_rgba(0,240,255,0.15)]" : ""
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

