"use client";

import React, { useState } from "react";
import Link from "next/link";
import { api } from "../../../services/api";
import toast from "react-hot-toast";
import { ArrowLeft, Mail, CheckCircle } from "lucide-react";
import { motion } from "framer-motion";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.error("Please enter email address");
      return;
    }

    setLoading(true);
    try {
      await api.post("/api/auth/forgot-password", { email });
      setSubmitted(true);
      toast.success("Recovery instructions sent!");
    } catch (err: any) {
      toast.error(err.message || "Request failed");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="text-center py-4 space-y-4">
        <motion.div 
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto"
        >
          <CheckCircle className="w-6 h-6" />
        </motion.div>
        <h3 className="text-base font-semibold text-white font-outfit">Email Dispatched</h3>
        <p className="text-[11px] text-white/40 leading-relaxed max-w-xs mx-auto">
          We have dispatched security instructions to <span className="text-white font-semibold">{email}</span>. Please review your folders.
        </p>
        <div className="pt-2">
          <Link
            href="/auth/login"
            className="inline-flex items-center gap-2 text-xs text-white/60 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7 flex flex-col items-center text-center">
      {/* Title block */}
      <div className="space-y-2 mt-4">
        <h2 className="text-xl md:text-2xl font-semibold tracking-tight text-white font-outfit leading-snug max-w-xs mx-auto">
          Recover your control credentials.
        </h2>
        <p className="text-[11px] text-white/40">
          Enter your email to verify configuration state and initiate password reset sequence.
        </p>
      </div>

      {/* Inputs Form */}
      <form onSubmit={handleSubmit} className="w-full space-y-3.5 text-left">
        {/* Email Address */}
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/40 pointer-events-none">
            <Mail className="w-4 h-4" />
          </span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full bg-[#151518] border border-white/5 focus:border-white/20 focus:ring-1 focus:ring-white/10 rounded-xl py-3 pl-11 pr-4 text-xs text-white placeholder-white/30 outline-none transition-all duration-300"
            placeholder="enter your mail"
            required
          />
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-[#1d1d21] hover:bg-[#25252a] text-white/60 hover:text-white border border-white/[0.03] font-semibold text-xs rounded-xl py-3 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50"
        >
          {loading ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            "Send Reset Link"
          )}
        </button>
      </form>

      {/* Back link */}
      <div className="w-full flex justify-center items-center text-[10px] text-white/40 pt-1">
        <Link href="/auth/login" className="inline-flex items-center gap-1 hover:text-white transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Sign In
        </Link>
      </div>

      {/* Close button at bottom */}
      <Link
        href="/"
        className="text-xs text-white/40 hover:text-white transition-colors mt-4 block"
      >
        Close
      </Link>
    </div>
  );
}
