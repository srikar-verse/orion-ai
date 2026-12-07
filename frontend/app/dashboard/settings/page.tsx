"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { useTheme } from "../../../context/ThemeContext";
import { api } from "../../../services/api";
import { Save, Shield, User as UserIcon, KeyRound, Sun, Moon, Loader2, Activity, CheckCircle2, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";

export default function SettingsPage() {
  const { user, updateProfileState } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [username, setUsername] = useState(user?.username || "");
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [agentSettings, setAgentSettings] = useState({
    allow_file_modification: true,
    allow_command_execution: true,
    allow_package_installation: true,
    require_confirmation_changes: true,
    require_confirmation_commands: true,
    preferred_provider: "auto",
    double_verify_default: false,
  });
  const [savingAgent, setSavingAgent] = useState(false);

  const [providerSummary, setProviderSummary] = useState<any>(null);
  const [providerTestResults, setProviderTestResults] = useState<Record<string, any> | null>(null);
  const [testingProviders, setTestingProviders] = useState(false);

  useEffect(() => {
    if (user) {
      setUsername(user.username);
      setAvatarUrl(user.avatar_url || "");
    }
    api.get("/api/agents/settings")
      .then((res) => setAgentSettings(res))
      .catch(() => {});
    api.get("/api/user/providers")
      .then((res) => setProviderSummary(res))
      .catch(() => {});
  }, [user]);

  const handleTestProviders = async () => {
    setTestingProviders(true);
    try {
      const res = await api.post("/api/user/providers/test", { provider: "all" });
      setProviderTestResults(res.results || null);
      if (res.summary) {
        setProviderSummary((prev: any) => ({ ...(prev || {}), providers: res.summary }));
      }
      const gOk = res.results?.gemini?.ok;
      const oOk = res.results?.openai?.ok;
      if (gOk || oOk) {
        toast.success("Provider check completed");
      } else {
        toast.error("All live AI provider checks failed — inspect diagnostics below");
      }
    } catch (err: any) {
      toast.error(err.message || "Connectivity check failed");
    } finally {
      setTestingProviders(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await api.put("/api/user/profile", {
        username: username.trim(),
        avatar_url: avatarUrl.trim() || null,
      });
      updateProfileState(updated.username, updated.avatar_url);
      toast.success("Profile updated");
    } catch (err: any) {
      toast.error(err.message || "Profile update failed");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error("New password must be at least 6 characters.");
      return;
    }
    setSavingPassword(true);
    try {
      await api.put("/api/user/password", {
        old_password: oldPassword,
        new_password: newPassword,
      });
      setOldPassword("");
      setNewPassword("");
      toast.success("Password updated");
    } catch (err: any) {
      toast.error(err.message || "Password change failed");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveAgentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
      const res = await api.put("/api/agents/settings", agentSettings);
      setAgentSettings(res);
      toast.success("Agent & AI preferences saved");
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings");
    } finally {
      setSavingAgent(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Account &amp; Agent Settings</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Manage profile details, security credentials, appearance, and agent execution policies.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium flex items-center gap-2"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
        </button>
      </div>

      {/* Profile */}
      <form onSubmit={handleSaveProfile} className="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <UserIcon className="w-4 h-4 text-blue-400" />
          <span>Profile</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm orion-input"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Avatar URL (optional)</label>
            <input
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg text-sm orion-input"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {savingProfile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>Save Profile</span>
        </button>
      </form>

      {/* Agent & AI Permissions */}
      <form onSubmit={handleSaveAgentSettings} className="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Shield className="w-4 h-4 text-blue-400" />
          <span>Agent Permissions &amp; AI Preferences</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {[
            { key: "allow_file_modification", label: "Allow Coding Agent file patches" },
            { key: "require_confirmation_changes", label: "Require confirmation before writing changes" },
            { key: "allow_command_execution", label: "Allow isolated sandbox execution" },
            { key: "require_confirmation_commands", label: "Require confirmation before running commands" },
            { key: "allow_package_installation", label: "Allow manifest dependency updates" },
            { key: "double_verify_default", label: "Enable Double-Engine Verification by default" },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2.5 p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean((agentSettings as any)[item.key])}
                onChange={(e) =>
                  setAgentSettings((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        <div className="max-w-xs">
          <label className="block text-xs text-[var(--text-secondary)] mb-1">Preferred AI Provider</label>
          <select
            value={agentSettings.preferred_provider}
            onChange={(e) => setAgentSettings((prev) => ({ ...prev, preferred_provider: e.target.value }))}
            className="w-full px-3 py-2 rounded-lg text-xs orion-input"
          >
            <option value="auto">Auto (Gemini primary, OpenAI fallback)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={savingAgent}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {savingAgent ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>Save Preferences</span>
        </button>
      </form>

      {/* AI Provider & API Key Diagnostics */}
      <div className="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="w-4 h-4 text-blue-400" />
            <span>API Key &amp; Model Connectivity</span>
          </div>
          <button
            type="button"
            onClick={handleTestProviders}
            disabled={testingProviders}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {testingProviders ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{testingProviders ? "Testing..." : "Test Connectivity"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {(["gemini", "openai"] as const).map((provKey) => {
            const pInfo = providerSummary?.providers?.[provKey];
            const liveRes = providerTestResults?.[provKey];
            const diag = liveRes || pInfo?.diagnostic;
            const isHealthy = liveRes ? liveRes.ok : diag?.status === "healthy";
            return (
              <div key={provKey} className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wide">{provKey}</span>
                  {isHealthy ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5" /> {diag?.status || (pInfo?.configured ? "Unchecked" : "Missing Key")}
                    </span>
                  )}
                </div>
                <div className="text-[var(--text-secondary)]">
                  Key: <span className="font-mono">{pInfo?.key_hint || "Not configured"}</span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  Model: <span className="font-mono">{liveRes?.model || pInfo?.primary_model || pInfo?.model || "—"}</span>
                  {liveRes?.latency_ms ? ` (${liveRes.latency_ms}ms)` : ""}
                </div>
                {diag?.message && (
                  <p className="text-[11px] text-[var(--text-secondary)] break-words pt-0.5">
                    {diag.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Password */}
      <form onSubmit={handleChangePassword} className="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="w-4 h-4 text-blue-400" />
          <span>Change Password</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Current Password</label>
            <input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm orion-input"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">New Password (min 6 chars)</label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={72}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm orion-input"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingPassword}
          className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium disabled:opacity-50"
        >
          {savingPassword ? "Updating..." : "Update Password"}
        </button>
      </form>
    </div>
  );
}
