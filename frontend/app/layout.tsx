import type { Metadata } from "next";
import { ThemeProvider } from "../context/ThemeContext";
import { AuthProvider } from "../context/AuthContext";
import { Toaster } from "react-hot-toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orion AI - Advanced Intelligence Workspace",
  description: "Billion-dollar level AI assistant workspace. High-fidelity streaming, document parsing, OCR scanners, and billing systems.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
      </head>
      <body className="antialiased min-h-screen relative selection:bg-blue-500/30">
        <ThemeProvider>
          <AuthProvider>
            <Toaster 
              position="top-right" 
              toastOptions={{
                className: "glass-premium border-slate-200/50 dark:border-slate-800/80 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl",
                style: {
                  background: "var(--glass-bg)",
                  backdropFilter: "blur(20px)",
                  boxShadow: "var(--glass-shadow)"
                }
              }} 
            />
            
            {/* Master Aurora Background */}
            <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-[#040209]">
              <div className="aurora-bg">
                <div className="aurora-orb aurora-orb-1" />
                <div className="aurora-orb aurora-orb-2" />
                <div className="aurora-orb aurora-orb-3" />
              </div>
              
              {/* Subtle tech grid line grid overlays */}
              <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.015)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.015)_1px,transparent_1px)] bg-[size:3rem_3rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_50%,#000_70%,transparent_100%)] opacity-40" />
            </div>

            {/* Client App Content */}
            <div className="relative z-10 min-h-screen">
              {children}
            </div>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
