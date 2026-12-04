"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { api } from "../../../services/api";
import { Check, Zap, AlertCircle, Loader2 } from "lucide-react";
import toast from "react-hot-toast";

export default function UpgradePage() {
  const { user, refreshUser, fetchUsage } = useAuth();
  const [billingStatus, setBillingStatus] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  const loadBilling = async () => {
    setLoading(true);
    try {
      const [statusRes, usageRes] = await Promise.all([
        api.get("/api/stripe/status"),
        fetchUsage().catch(() => null),
      ]);
      setBillingStatus(statusRes);
      setUsage(usageRes);
    } catch (err: any) {
      toast.error(err.message || "Failed to load billing status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBilling();
  }, []);

  const handleCheckout = async () => {
    setActionLoading(true);
    try {
      const res = await api.post("/api/stripe/checkout", { plan: "pro" });
      if (res.mode === "stripe" && res.url) {
        window.location.href = res.url;
        return;
      }
      if (res.mode === "development_simulation") {
        const upg = await api.post("/api/stripe/upgrade", {});
        toast.success(upg.message || "Development simulation upgrade complete");
        await refreshUser();
        await loadBilling();
      }
    } catch (err: any) {
      toast.error(err.message || "Checkout unavailable");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDevDowngrade = async () => {
    setActionLoading(true);
    try {
      const res = await api.post("/api/stripe/downgrade", {});
      toast.success(res.message);
      await refreshUser();
      await loadBilling();
    } catch (err: any) {
      toast.error(err.message || "Downgrade failed");
    } finally {
      setActionLoading(false);
    }
  };

  const isPro = user?.tier === "pro";
  const mode = billingStatus?.mode || "unavailable";

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="pb-4 border-b border-[var(--border-subtle)]">
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">Subscription &amp; Billing</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Current plan: <span className="font-mono uppercase text-blue-400">{user?.tier || "free"}</span>
          {usage ? ` • Today's usage: ${usage.chat_count} chats, ${usage.upload_count} uploads` : ""}
        </p>
      </div>

      {!loading && mode === "unavailable" && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Stripe Billing Not Configured</div>
            <p className="mt-0.5 opacity-90">
              Live payments are currently unavailable because `STRIPE_API_KEY` and `STRIPE_PRICE_ID` are not configured on the backend.
            </p>
          </div>
        </div>
      )}

      {!loading && mode === "development_simulation" && (
        <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Development Simulation Mode</div>
            <p className="mt-0.5 opacity-90">
              Stripe keys are not configured; development-only tier simulation is enabled (`ALLOW_DEV_BILLING=true`). Real payment charges are disabled.
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Free Plan</h2>
                {!isPro && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-medium">
                    Current Plan
                  </span>
                )}
              </div>
              <div className="text-2xl font-bold">$0 <span className="text-xs font-normal text-[var(--text-muted)]">/ month</span></div>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-emerald-400" /> 20 AI requests per day</li>
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-emerald-400" /> 5 document uploads per day</li>
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-emerald-400" /> Project workspaces &amp; memory</li>
              </ul>
            </div>

            {isPro && mode === "development_simulation" && (
              <button
                type="button"
                onClick={handleDevDowngrade}
                disabled={actionLoading}
                className="w-full py-2 rounded-lg border border-[var(--border-subtle)] text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                Revert to Free (Dev Simulation)
              </button>
            )}
          </div>

          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-blue-500/40 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-blue-400" />
                  <span>Orion Pro</span>
                </h2>
                {isPro && (
                  <span className="px-2 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-400 text-[11px] font-medium">
                    Active
                  </span>
                )}
              </div>
              <div className="text-2xl font-bold">$29 <span className="text-xs font-normal text-[var(--text-muted)]">/ month</span></div>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> Unlimited AI chats &amp; agent runs</li>
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> Unlimited document uploads</li>
                <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> Double-engine verification support</li>
              </ul>
            </div>

            {!isPro && (
              <button
                type="button"
                onClick={handleCheckout}
                disabled={actionLoading || mode === "unavailable"}
                className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
              >
                {actionLoading
                  ? "Processing..."
                  : mode === "stripe"
                  ? "Upgrade via Stripe Checkout"
                  : mode === "development_simulation"
                  ? "Simulate Pro Upgrade (Dev Only)"
                  : "Billing Unavailable"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
