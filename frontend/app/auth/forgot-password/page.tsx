"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "../../../services/api";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import toast from "react-hot-toast";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<"request" | "reset" | "done">("request");
  const [serverMessage, setServerMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleRequestToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setIsLoading(true);
    try {
      const res = await api.post("/api/auth/forgot-password", { email: email.trim() });
      setServerMessage(res.message || "Reset token generated.");
      if (res.dev_reset_token) {
        setResetToken(res.dev_reset_token);
      }
      setStep("reset");
    } catch (err: any) {
      toast.error(err.message || "Failed to request reset");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken.trim() || newPassword.length < 6) {
      toast.error("Enter a valid token and 6+ character password.");
      return;
    }
    setIsLoading(true);
    try {
      await api.post("/api/auth/reset-password", {
        token: resetToken.trim(),
        new_password: newPassword,
      });
      toast.success("Password updated");
      setStep("done");
    } catch (err: any) {
      toast.error(err.message || "Reset failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 sm:p-8 shadow-xl space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">Reset Password</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Generate a secure password reset token for your account.
        </p>
      </div>

      {step === "request" && (
        <form onSubmit={handleRequestToken} className="space-y-4">
          <div>
            <label htmlFor="reset-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Account Email
            </label>
            <input
              id="reset-email"
              type="email"
              required
              placeholder="developer@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm orion-input"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            <span>{isLoading ? "Generating..." : "Request Reset Token"}</span>
          </button>
        </form>
      )}

      {step === "reset" && (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
            {serverMessage}
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Reset Token
            </label>
            <input
              type="text"
              required
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              placeholder="Paste reset token"
              className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono orion-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              New Password (min 6 characters)
            </label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={72}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              className="w-full px-3.5 py-2.5 rounded-lg text-sm orion-input"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
          >
            {isLoading ? "Updating..." : "Update Password"}
          </button>
        </form>
      )}

      {step === "done" && (
        <div className="space-y-4 text-center py-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
          <p className="text-sm text-[var(--text-primary)]">Your password has been updated.</p>
          <button
            onClick={() => router.push("/auth/login")}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
          >
            Return to Sign In
          </button>
        </div>
      )}

      <div className="text-center text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
        <Link href="/auth/login" className="text-blue-400 hover:underline">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
