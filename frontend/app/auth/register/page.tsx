"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import toast from "react-hot-toast";
import { User, Mail, Lock } from "lucide-react";
import { motion } from "framer-motion";

export default function RegisterPage() {
  const { register } = useAuth();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !email || !password) {
      toast.error("Please fill in all details");
      return;
    }
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    try {
      await register(email, username, password);
      toast.success("Ecosystem key registered!");
    } catch (err: any) {
      toast.error(err.message || "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8 flex flex-col items-center text-center">
      {/* Title block */}
      <div className="space-y-3 mt-6">
        <h2 className="text-2xl font-semibold tracking-tight text-white font-outfit leading-snug max-w-xs mx-auto">
          Create account to unlock Orion AI.
        </h2>
        <p className="text-sm text-white/40">
          By continuing, you agree to our <span className="underline hover:text-white/60 cursor-pointer">privacy policy</span>.
        </p>
      </div>

      {/* Inputs Form */}
      <form onSubmit={handleSubmit} className="w-full space-y-5 text-left">
        {/* Username */}
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/40 pointer-events-none">
            <User className="w-4.5 h-4.5" />
          </span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full bg-[#151518] border border-white/5 focus:border-white/20 focus:ring-1 focus:ring-white/10 rounded-xl py-3.5 pl-11 pr-4 text-sm text-white placeholder-white/30 outline-none transition-all duration-300"
            placeholder="enter your username"
            required
          />
        </div>

        {/* Email Address */}
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/40 pointer-events-none">
            <Mail className="w-4.5 h-4.5" />
          </span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full bg-[#151518] border border-white/5 focus:border-white/20 focus:ring-1 focus:ring-white/10 rounded-xl py-3.5 pl-11 pr-4 text-sm text-white placeholder-white/30 outline-none transition-all duration-300"
            placeholder="enter your mail"
            required
          />
        </div>

        {/* Password */}
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/40 pointer-events-none">
            <Lock className="w-4.5 h-4.5" />
          </span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-[#151518] border border-white/5 focus:border-white/20 focus:ring-1 focus:ring-white/10 rounded-xl py-3.5 pl-11 pr-4 text-sm text-white placeholder-white/30 outline-none transition-all duration-300"
            placeholder="enter your password"
            required
          />
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-[#1d1d21] hover:bg-[#25252a] text-white/60 hover:text-white border border-white/[0.03] font-semibold text-sm rounded-xl py-3.5 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50"
        >
          {loading ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            "Continue with details"
          )}
        </button>
      </form>

      {/* Alternative actions links */}
      <div className="w-full flex justify-center items-center text-sm text-white/40 pt-3">
        <span>Already have an account? </span>
        <Link href="/auth/login" className="hover:text-white font-bold transition-colors ml-1">
          Sign In
        </Link>
      </div>

      {/* Close button at bottom */}
      <Link
        href="/"
        className="text-sm text-white/40 hover:text-white transition-colors mt-6 block"
      >
        Close
      </Link>
    </div>
  );
}
