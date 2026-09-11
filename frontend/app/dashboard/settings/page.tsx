"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import { useTheme } from "../../../context/ThemeContext";
import { api } from "../../../services/api";
import { 
  User, 
  Lock, 
  Sun, 
  Moon, 
  ShieldCheck, 
  Camera,
  LogOut,
  Sliders,
  Cpu,
  CheckSquare,
  Key,
  ShieldAlert
} from "lucide-react";
import toast from "react-hot-toast";

export default function SettingsPage() {
  const { user, updateProfileState, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  // Profile state
  const [username, setUsername] = useState(user?.username || "");
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || "");
  const [profileLoading, setProfileLoading] = useState(false);

  // Password state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passLoading, setPassLoading] = useState(false);

  // AI settings
  const [selectedProvider, setSelectedProvider] = useState("gemini");
  const [aiTemperature, setAiTemperature] = useState(0.7);

  // Agent Permissions state (Default Safe Mode)
  const [allowFileModification, setAllowFileModification] = useState(true);
  const [allowCommandExecution, setAllowCommandExecution] = useState(true);
  const [allowPackageInstallation, setAllowPackageInstallation] = useState(true);
  const [requireConfirmationChanges, setRequireConfirmationChanges] = useState(true);
  const [requireConfirmationCommands, setRequireConfirmationCommands] = useState(true);
  const [settingsLoading, setSettingsLoading] = useState(false);

  useEffect(() => {
    async function loadAgentSettings() {
      try {
        const res = await api.get("/api/agents/settings");
        setAllowFileModification(res.allow_file_modification);
        setAllowCommandExecution(res.allow_command_execution);
        setAllowPackageInstallation(res.allow_package_installation);
        setRequireConfirmationChanges(res.require_confirmation_changes);
        setRequireConfirmationCommands(res.require_confirmation_commands);
      } catch (err) {}
    }
    loadAgentSettings();
  }, []);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      toast.error("Username cannot be empty");
      return;
    }

    setProfileLoading(true);
    try {
      const updated = await api.put("/api/user/profile", {
        username,
        avatar_url: avatarUrl || null
      });
      updateProfileState(updated.username, updated.avatar_url);
      toast.success("Profile credentials updated successfully");
    } catch (err: any) {
      toast.error(err.message || "Failed to update profile");
    } finally {
      setProfileLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword || !confirmPassword) {
      toast.error("Please fill in all security fields");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match");
      return;
    }

    setPassLoading(true);
    try {
      await api.put("/api/user/password", {
        old_password: oldPassword,
        new_password: newPassword
      });
      toast.success("Password modified successfully");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      toast.error(err.message || "Failed to modify password");
    } finally {
      setPassLoading(false);
    }
  };

  const handleSaveAgentPermissions = async () => {
    setSettingsLoading(true);
    try {
      await api.put("/api/agents/settings", {
        allow_file_modification: allowFileModification,
        allow_command_execution: allowCommandExecution,
        allow_package_installation: allowPackageInstallation,
        require_confirmation_changes: requireConfirmationChanges,
        require_confirmation_commands: requireConfirmationCommands
      });
      toast.success("Agent permission policies updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update agent permissions");
    } finally {
      setSettingsLoading(false);
    }
  };

  return (
    <div className="space-y-8 text-left max-w-4xl">
      <div>
        <h1 className="text-2xl font-black font-outfit text-white tracking-tight">System Configuration & Settings</h1>
        <p className="text-xs text-white/40 mt-1 font-semibold">Manage profile credentials, appearance, AI models, and agent security permissions.</p>
      </div>

      {/* Grid Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* 1. Profile Settings */}
        <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-5">
          <div className="flex items-center gap-2 text-white font-outfit font-bold text-sm">
            <User className="w-4.5 h-4.5 text-violet-400" />
            <span>Profile Settings</span>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-4 text-xs">
            <div>
              <label className="block text-white/60 font-semibold mb-1">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40"
                required
              />
            </div>

            <div>
              <label className="block text-white/60 font-semibold mb-1">Profile Avatar URL</label>
              <input
                type="text"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40 font-mono text-[10px]"
              />
            </div>

            <button
              type="submit"
              disabled={profileLoading}
              className="w-full py-2.5 bg-violet-600 hover:bg-violet-500 text-white font-bold rounded-xl shadow-sm transition-all"
            >
              {profileLoading ? "Updating Profile..." : "Save Profile Details"}
            </button>
          </form>
        </div>

        {/* 2. Authentication & Security */}
        <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-5">
          <div className="flex items-center gap-2 text-white font-outfit font-bold text-sm">
            <Lock className="w-4.5 h-4.5 text-rose-400" />
            <span>Authentication & Security</span>
          </div>

          <form onSubmit={handleUpdatePassword} className="space-y-4 text-xs">
            <div>
              <label className="block text-white/60 font-semibold mb-1">Current Password</label>
              <input
                type="password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40"
              />
            </div>

            <div>
              <label className="block text-white/60 font-semibold mb-1">New Password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40"
              />
            </div>

            <div>
              <label className="block text-white/60 font-semibold mb-1">Confirm New Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40"
              />
            </div>

            <button
              type="submit"
              disabled={passLoading}
              className="w-full py-2.5 bg-[#151033] hover:bg-[#1f1947] text-white border border-white/5 font-bold rounded-xl shadow-sm transition-all"
            >
              {passLoading ? "Updating..." : "Update Password Credentials"}
            </button>
          </form>
        </div>

        {/* 3. AI Settings & Appearance */}
        <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-5">
          <div className="flex items-center gap-2 text-white font-outfit font-bold text-sm">
            <Sliders className="w-4.5 h-4.5 text-amber-400" />
            <span>AI Model & Appearance</span>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="block text-white/60 font-semibold mb-1">Preferred AI Provider Chain</label>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value)}
                className="w-full bg-[#0c091f] border border-white/5 rounded-xl p-3 text-white outline-none focus:border-violet-500/40 font-bold"
              >
                <option value="gemini">Google Gemini 1.5 Flash (Primary)</option>
                <option value="openai">OpenAI GPT-4o Mini (Secondary)</option>
                <option value="local">Local Orion Engine (Offline Fallback)</option>
              </select>
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-[#0c091f] border border-white/5">
              <div>
                <span className="font-bold text-white block font-outfit">Interface Theme Mode</span>
                <span className="text-[10px] text-white/40 block">Toggle dark developer mode</span>
              </div>
              <button
                onClick={toggleTheme}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white transition-colors"
              >
                {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
              </button>
            </div>
          </div>
        </div>

        {/* 4. Agent Permissions (SAFE Mode Default) */}
        <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-5 md:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-white font-outfit font-bold text-sm">
              <Cpu className="w-4.5 h-4.5 text-emerald-400" />
              <span>Agent Permissions & Security Controls</span>
            </div>
            <span className="text-[9px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              SAFE MODE ACTIVE
            </span>
          </div>

          <div className="space-y-3">
            {[
              { label: "Allow File Modification", desc: "Allows Coder Agent to generate and apply code patches to workspace files.", state: allowFileModification, setter: setAllowFileModification },
              { label: "Allow Command Execution", desc: "Allows Terminal Agent to execute development commands (npm, pytest, uvicorn).", state: allowCommandExecution, setter: setAllowCommandExecution },
              { label: "Allow Package Installation", desc: "Allows package managers (npm install, pip install) to be triggered.", state: allowPackageInstallation, setter: setAllowPackageInstallation },
              { label: "Require Confirmation Before Changes", desc: "Requires developer diff review ([Apply Changes] / [Reject]) before modifying files.", state: requireConfirmationChanges, setter: setRequireConfirmationChanges },
              { label: "Require Confirmation Before Terminal Commands", desc: "Requests confirmation ([Allow] / [Cancel]) before running process commands.", state: requireConfirmationCommands, setter: setRequireConfirmationCommands }
            ].map((perm, idx) => (
              <label key={idx} className="flex items-start justify-between p-3.5 rounded-2xl bg-[#0c091f] border border-white/5 cursor-pointer hover:bg-white/5 transition-colors">
                <div className="pr-4">
                  <span className="text-xs font-bold text-white font-outfit block">{perm.label}</span>
                  <span className="text-[10px] text-white/40 block mt-0.5">{perm.desc}</span>
                </div>
                <input
                  type="checkbox"
                  checked={perm.state}
                  onChange={(e) => perm.setter(e.target.checked)}
                  className="w-4 h-4 accent-violet-600 rounded cursor-pointer mt-1"
                />
              </label>
            ))}
          </div>

          <button
            onClick={handleSaveAgentPermissions}
            disabled={settingsLoading}
            className="px-6 py-2.5 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-xl shadow-md transition-all"
          >
            {settingsLoading ? "Saving Permissions..." : "Save Agent Security Policies"}
          </button>
        </div>

      </div>
    </div>
  );
}
