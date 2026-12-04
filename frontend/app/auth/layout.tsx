"use client";

import React from "react";
import Link from "next/link";
import { OrionLogo } from "../../components/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="h-14 px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between">
        <Link href="/">
          <OrionLogo size="md" />
        </Link>
        <Link
          href="/"
          className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          Back to Home
        </Link>
      </header>
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        {children}
      </main>
    </div>
  );
}
