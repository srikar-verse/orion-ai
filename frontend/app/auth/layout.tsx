"use client";

import React from "react";
import { motion } from "framer-motion";
import { 
  Plus, 
  Compass, 
  FileText, 
  LayoutGrid, 
  LineChart, 
  MoreHorizontal, 
  User 
} from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen w-full flex bg-[#000000] text-white overflow-hidden select-none">
      {/* Left Sidebar Strip - Replicating Image 1 */}
      <div className="w-[70px] shrink-0 border-r border-white/5 flex flex-col justify-between py-6 items-center bg-[#070708]/80 backdrop-blur-md z-20">
        <div className="flex flex-col items-center gap-6 w-full">
          {/* Logo Glyph */}
          <div className="w-10 h-10 flex items-center justify-center cursor-pointer">
            <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          
          {/* Plus button in square */}
          <button className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center transition-colors">
            <Plus className="w-4 h-4 text-white" />
          </button>
          
          {/* Menu Icons */}
          <div className="flex flex-col items-center gap-5 w-full mt-4">
            <button className="text-white/40 hover:text-white transition-colors p-2 rounded-lg">
              <FileText className="w-4 h-4" />
            </button>
            <button className="text-white/40 hover:text-white transition-colors p-2 rounded-lg">
              <Compass className="w-4 h-4" />
            </button>
            <button className="text-white/40 hover:text-white transition-colors p-2 rounded-lg">
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button className="text-white/40 hover:text-white transition-colors p-2 rounded-lg">
              <LineChart className="w-4 h-4" />
            </button>
            <button className="text-white/40 hover:text-white transition-colors p-2 rounded-lg">
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
        
        {/* Bottom Profile Glyph */}
        <div className="w-10 h-10 rounded-xl border border-white/10 bg-white/5 flex items-center justify-center cursor-pointer">
          <User className="w-4.5 h-4.5 text-white/60" />
        </div>
      </div>

      {/* Main Form Center Area */}
      <div className="flex-1 relative flex flex-col items-center justify-center p-6 md:p-12">
        {/* Spotlight light beam coming down */}
        <div className="spotlight-beam" />
        
        <motion.div 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[420px] z-10"
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}
