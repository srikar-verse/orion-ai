"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../../../context/AuthContext";
import toast from "react-hot-toast";
import { Mail, Lock } from "lucide-react";

export default function LoginPage() {
  const { login, googleLogin, isAuthenticated, loading: authLoading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);

  React.useEffect(() => {
    if (!authLoading && isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isAuthenticated, authLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error("Please provide credentials");
      return;
    }
    
    setLoading(true);
    const toastId = toast.loading("Signing you in...");
    try {
      await login(email, password);
      toast.success("Authentication successful", { id: toastId });
      router.push("/dashboard");
    } catch (err: any) {
      toast.error(err.message || "Unable to sign in. Please try again.", { id: toastId });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    const toastId = toast.loading("Signing you in with Google...");
    
    try {
      const mockCredential = JSON.stringify({
        email: "guest.developer@gmail.com",
        name: "Developer Guest",
        picture: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80"
      });
      
      await googleLogin(mockCredential);
      toast.success("Authentication successful", { id: toastId });
      router.push("/dashboard");
    } catch (err: any) {
      toast.error(err.message || "Unable to sign in with Google. Please try again.", { id: toastId });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAppleLogin = () => {
    setAppleLoading(true);
    const toastId = toast.loading("Initializing Apple authentication...");
    setTimeout(() => {
      setAppleLoading(false);
      toast.error("Apple SSO simulated. Use Google OAuth for testing.", { id: toastId });
    }, 1000);
  };

  return (
    <div className="space-y-7 flex flex-col items-center text-center max-w-sm mx-auto font-sans">
      <div className="space-y-3 mt-6">
        <h2 className="text-2xl font-semibold tracking-tight text-[#F5F5F5]">
          Sign in to ORION AI
        </h2>
        <p className="text-sm text-[#737373]">
          Enter your credentials to access your developer workspace.
        </p>
      </div>

      <div className="w-full space-y-3">
        <button
          onClick={handleAppleLogin}
          disabled={loading || googleLoading || appleLoading}
          className="w-full bg-[#1C1C1C] hover:bg-[#262626] border border-[#2A2A2A] text-[#F5F5F5] font-medium text-sm rounded-xl py-3 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
        >
          {appleLoading ? (
            <div className="w-4 h-4 border-2 border-[#737373] border-t-white rounded-full animate-spin" />
          ) : (
            <>
              <svg className="w-4.5 h-4.5 shrink-0 fill-current" viewBox="0 0 24 24">
                <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.029-3.91 1.183-4.961 3.014-2.117 3.675-.54 9.103 1.51 12.06 1.005 1.45 2.19 3.07 3.766 3.01 1.524-.06 2.098-.98 3.937-.98 1.829 0 2.356.98 3.937.95 1.62-.03 2.66-1.46 3.655-2.92 1.158-1.7 1.637-3.34 1.663-3.42-.038-.02-3.194-1.22-3.226-4.84-.028-3.04 2.5-4.49 2.529-4.51-1.43-2.09-3.66-2.32-4.44-2.38-2.062-.16-4.01 1.25-5.07 1.25zM15.987 3.82c.84-1.01 1.4-2.42 1.25-3.82-1.2.05-2.66.8-3.52 1.8-1.01 1.17-1.4 2.61-1.2 3.99 1.34.1 2.7-.68 3.47-1.97z" />
              </svg>
              Continue with Apple
            </>
          )}
        </button>

        <button
          onClick={handleGoogleLogin}
          disabled={loading || googleLoading || appleLoading}
          className="w-full bg-[#1C1C1C] hover:bg-[#262626] border border-[#2A2A2A] text-[#F5F5F5] font-medium text-sm rounded-xl py-3 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
        >
          {googleLoading ? (
            <div className="w-4 h-4 border-2 border-[#737373] border-t-white rounded-full animate-spin" />
          ) : (
            <>
              <svg className="w-4.5 h-4.5 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#FFFFFF"
                  d="M12.24 10.285V14.4h6.887c-.648 2.41-2.519 4.114-5.136 4.114-3.478 0-6.3-2.822-6.3-6.3 0-3.478 2.822-6.3 6.3-6.3 1.516 0 2.899.54 3.978 1.43l3.11-3.11C18.99 2.215 15.83 1 12.24 1 5.76 1 .5 6.26.5 12.74S5.76 24.48 12.24 24.48c6.12 0 11.66-4.32 11.66-11.66 0-.825-.075-1.635-.225-2.535H12.24z"
                />
              </svg>
              Continue with Google
            </>
          )}
        </button>
      </div>

      <div className="w-full flex items-center my-3">
        <div className="flex-grow border-t border-[#2A2A2A]"></div>
        <span className="flex-shrink mx-4 text-xs text-[#737373] font-semibold uppercase tracking-wider">OR</span>
        <div className="flex-grow border-t border-[#2A2A2A]"></div>
      </div>

      <form onSubmit={handleSubmit} className="w-full space-y-5 text-left">
        <div>
          <label className="block text-sm text-[#A3A3A3] mb-2 font-medium">Email address</label>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#737373]">
              <Mail className="w-4.5 h-4.5" />
            </span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#171717] border border-[#2A2A2A] focus:border-[#404040] rounded-xl py-3 pl-10 pr-4 text-sm text-[#F5F5F5] placeholder-[#737373] outline-none transition-colors"
              placeholder="name@example.com"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-sm text-[#A3A3A3] mb-2 font-medium">Password</label>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#737373]">
              <Lock className="w-4.5 h-4.5" />
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[#171717] border border-[#2A2A2A] focus:border-[#404040] rounded-xl py-3 pl-10 pr-4 text-sm text-[#F5F5F5] placeholder-[#737373] outline-none transition-colors"
              placeholder="••••••••"
              required
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || googleLoading || appleLoading}
          className="w-full bg-[#F5F5F5] hover:bg-white text-black font-semibold text-sm rounded-xl py-3 flex items-center justify-center gap-2 transition-colors disabled:opacity-50 mt-3"
        >
          {loading ? (
            <div className="w-4 h-4 border-2 border-[#737373] border-t-black rounded-full animate-spin" />
          ) : (
            "Continue with Email"
          )}
        </button>
      </form>

      <div className="w-full flex justify-between items-center text-sm text-[#737373] pt-3">
        <Link href="/auth/register" className="hover:text-white transition-colors">
          Create account
        </Link>
        <Link href="/auth/forgot-password" className="hover:text-white transition-colors">
          Forgot password?
        </Link>
      </div>
    </div>
  );
}
