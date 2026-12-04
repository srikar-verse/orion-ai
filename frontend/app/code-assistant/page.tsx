"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { OrionLogo } from "../../components/Logo";

export default function CodeAssistantRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/dashboard/coding");
  }, [router]);

  return (
    <div className="min-h-screen bg-[#030712] text-[#f8fafc] flex flex-col items-center justify-center font-mono">
      <OrionLogo size="lg" showText={false} />
      <div className="flex items-center gap-2 mt-4">
        <div className="w-3.5 h-3.5 border-2 border-[#00F0FF] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#00F0FF] font-mono tracking-widest uppercase font-bold animate-pulse">Opening Code Workstation...</p>
      </div>
    </div>
  );
}
