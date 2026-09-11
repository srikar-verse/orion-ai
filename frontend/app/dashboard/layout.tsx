"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { 
  LayoutDashboard, 
  MessageSquare, 
  Terminal, 
  FileText, 
  Settings, 
  LogOut, 
  Menu, 
  X, 
  ChevronLeft, 
  ChevronRight, 
  Moon, 
  Sun,
  User as UserIcon,
  Search,
  Bell,
  Cpu,
  CheckSquare,
  FolderGit2
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import OrionAssistant from "../../components/OrionAssistant";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const pathname = usePathname();
  const router = useRouter();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/auth/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0F0F0F] text-[#F5F5F5]">
        <div className="w-10 h-10 rounded-xl bg-[#262626] border border-[#333333] flex items-center justify-center mb-4">
          <span className="font-bold text-lg text-white">O</span>
        </div>
        <p className="text-sm text-[#A3A3A3] font-medium">Loading ORION AI...</p>
      </div>
    );
  }

  if (!user) return null;

  const mainNav = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { name: "AI Chat", href: "/dashboard/chat", icon: MessageSquare },
    { name: "Code Assistant", href: "/dashboard/coding", icon: Terminal },
    { name: "Projects", href: "/dashboard/projects", icon: FolderGit2 },
    { name: "Files", href: "/dashboard/files", icon: FileText },
    { name: "Agents", href: "/dashboard/agents", icon: Cpu },
    { name: "Tasks", href: "/dashboard/tasks", icon: CheckSquare },
  ];

  return (
    <div className="min-h-screen flex bg-[#0F0F0F] text-[#F5F5F5] font-sans select-none">
      
      {/* Sidebar - Desktop */}
      <aside 
        className={`hidden md:flex flex-col z-20 sticky top-0 h-screen border-r border-[#2A2A2A] bg-[#171717] transition-all duration-200 ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        {/* Brand header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-[#2A2A2A]">
          <Link href="/dashboard" className="flex items-center gap-3 overflow-hidden shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center">
              <svg className="w-4.5 h-4.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <span className="font-semibold text-sm tracking-tight text-[#F5F5F5]">ORION AI</span>
            )}
          </Link>
          <button 
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="text-[#A3A3A3] hover:text-white p-1.5 rounded hover:bg-[#262626] transition-colors"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 py-5 px-3 space-y-1 overflow-y-auto">
          {mainNav.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive 
                    ? "bg-[#262626] text-[#F5F5F5]" 
                    : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0 stroke-[1.75]" />
                {!sidebarCollapsed && <span>{item.name}</span>}
              </Link>
            );
          })}

          <div className="pt-4 pb-1">
            <div className="border-t border-[#2A2A2A]" />
          </div>

          {/* Settings Nav Item */}
          <Link
            href="/dashboard/settings"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              pathname.startsWith("/dashboard/settings")
                ? "bg-[#262626] text-[#F5F5F5]" 
                : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
            }`}
          >
            <Settings className="w-[18px] h-[18px] shrink-0 stroke-[1.75]" />
            {!sidebarCollapsed && <span>Settings</span>}
          </Link>
        </nav>

        {/* User Profile Footer */}
        <div className="p-4 border-t border-[#2A2A2A] flex items-center gap-3 bg-[#141414]">
          <div className="w-9 h-9 rounded-full bg-[#262626] border border-[#333333] overflow-hidden shrink-0 flex items-center justify-center">
            {user.avatar_url ? (
              <img src={user.avatar_url} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              <UserIcon className="w-4.5 h-4.5 text-[#A3A3A3]" />
            )}
          </div>
          {!sidebarCollapsed && (
            <div className="flex-1 overflow-hidden text-left min-w-0">
              <h4 className="text-sm font-medium text-[#F5F5F5] truncate leading-tight">
                {user.username}
              </h4>
              <p className="text-xs text-[#737373] truncate leading-tight mt-0.5">{user.email}</p>
            </div>
          )}
          {!sidebarCollapsed && (
            <button 
              onClick={logout}
              className="text-[#737373] hover:text-[#F5F5F5] p-2 rounded hover:bg-[#262626] transition-colors"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-30 md:hidden bg-black/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
      )}

      {/* Mobile Sidebar */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.aside 
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", bounce: 0, duration: 0.3 }}
            className="fixed top-0 bottom-0 left-0 z-40 w-64 md:hidden border-r border-[#2A2A2A] bg-[#171717] flex flex-col justify-between"
          >
            <div>
              <div className="h-16 flex items-center justify-between px-4 border-b border-[#2A2A2A]">
                <Link href="/dashboard" className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#262626] border border-[#333333] flex items-center justify-center">
                    <svg className="w-4.5 h-4.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                    </svg>
                  </div>
                  <span className="font-semibold text-sm text-[#F5F5F5]">ORION AI</span>
                </Link>
                <button 
                  onClick={() => setMobileOpen(false)}
                  className="text-[#A3A3A3] hover:text-white p-1.5 rounded hover:bg-[#262626]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="py-5 px-3 space-y-1">
                {mainNav.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        isActive ? "bg-[#262626] text-[#F5F5F5]" : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      <span>{item.name}</span>
                    </Link>
                  );
                })}

                <div className="pt-3 pb-1 border-t border-[#2A2A2A] my-2" />

                <Link
                  href="/dashboard/settings"
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    pathname.startsWith("/dashboard/settings") ? "bg-[#262626] text-[#F5F5F5]" : "text-[#A3A3A3] hover:bg-[#212121] hover:text-[#F5F5F5]"
                  }`}
                >
                  <Settings className="w-[18px] h-[18px] shrink-0" />
                  <span>Settings</span>
                </Link>
              </nav>
            </div>

            <div className="p-4 border-t border-[#2A2A2A] flex items-center gap-3 bg-[#141414]">
              <div className="w-9 h-9 rounded-full bg-[#262626] border border-[#333333] overflow-hidden flex items-center justify-center shrink-0">
                {user.avatar_url ? (
                  <img src={user.avatar_url} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  <UserIcon className="w-4.5 h-4.5 text-[#A3A3A3]" />
                )}
              </div>
              <div className="flex-1 min-w-0 text-left">
                <h4 className="text-sm font-medium text-[#F5F5F5] truncate">{user.username}</h4>
                <p className="text-xs text-[#737373] truncate">{user.email}</p>
              </div>
              <button 
                onClick={logout}
                className="text-[#737373] hover:text-[#F5F5F5] p-2 rounded"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main View Container */}
      <div className="flex-1 flex flex-col min-w-0 z-10 relative">
        {/* Top Header */}
        <header className="h-16 shrink-0 flex items-center justify-between px-6 border-b border-[#2A2A2A] bg-[#171717] sticky top-0 z-10">
          <div className="flex items-center gap-3 flex-1">
            <button 
              onClick={() => setMobileOpen(true)}
              className="md:hidden text-[#A3A3A3] hover:text-white p-2 rounded-lg hover:bg-[#262626]"
            >
              <Menu className="w-5 h-5" />
            </button>
            
            {/* Minimal Search Bar */}
            <div className="hidden sm:flex items-center relative max-w-sm w-full">
              <Search className="w-4 h-4 absolute left-3.5 text-[#737373]" />
              <input 
                type="text" 
                placeholder="Search workspace files, tools, documentation..." 
                className="w-full bg-[#0F0F0F] border border-[#2A2A2A] focus:border-[#404040] text-sm text-[#F5F5F5] placeholder-[#737373] rounded-lg py-2.5 pl-10 pr-4 outline-none transition-colors"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button className="text-[#A3A3A3] hover:text-white p-2 rounded-lg hover:bg-[#262626] transition-colors">
              <Bell className="w-[18px] h-[18px]" />
            </button>

            <div className="h-5 w-[1px] bg-[#2A2A2A] hidden md:block" />

            {/* Profile Dropdown */}
            <div className="relative">
              <button 
                onClick={() => setProfileOpen(!profileOpen)}
                className="w-9 h-9 rounded-full border border-[#333333] overflow-hidden flex items-center justify-center hover:border-[#555555] transition-colors"
              >
                {user.avatar_url ? (
                  <img src={user.avatar_url} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  <UserIcon className="w-4.5 h-4.5 text-[#A3A3A3]" />
                )}
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setProfileOpen(false)} />
                    <motion.div 
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 mt-2 w-52 rounded-xl border border-[#2A2A2A] bg-[#1C1C1C] shadow-xl py-1.5 z-20 text-left text-sm"
                    >
                      <div className="px-4 py-2.5 border-b border-[#2A2A2A]">
                        <p className="font-medium text-[#F5F5F5] truncate">{user.username}</p>
                        <p className="text-xs text-[#737373] truncate mt-0.5">{user.email}</p>
                      </div>
                      <Link
                        href="/dashboard/settings"
                        onClick={() => setProfileOpen(false)}
                        className="block px-4 py-2.5 text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#262626]"
                      >
                        Settings
                      </Link>
                      <button
                        onClick={() => {
                          toggleTheme();
                          setProfileOpen(false);
                        }}
                        className="w-full text-left px-4 py-2.5 text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#262626] flex items-center justify-between"
                      >
                        <span>Toggle Theme</span>
                        {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                      </button>

                      <button
                        onClick={() => {
                          setProfileOpen(false);
                          logout();
                        }}
                        className="w-full text-left px-4 py-2.5 text-rose-400 hover:bg-[#262626] border-t border-[#2A2A2A] mt-1"
                      >
                        Sign Out
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Main Viewport Content */}
        <main className="flex-1 overflow-y-auto p-8 relative z-0 bg-[#0F0F0F]">
          {children}
        </main>
      </div>

      {/* Floating Orion AI Assistant */}
      <OrionAssistant />
    </div>
  );
}
