"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function CodeAssistantRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/dashboard/coding");
  }, [router]);

  return (
    <div className="min-h-screen bg-[#07050f] text-white flex flex-col items-center justify-center">
      <div className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center mb-4 animate-pulse">
        <span className="font-extrabold text-lg font-outfit">O</span>
      </div>
      <p className="text-xs text-white/40 font-semibold tracking-wider uppercase">Opening Code Assistant Workspace...</p>
    </div>
  );
}
