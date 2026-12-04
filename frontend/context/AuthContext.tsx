"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../services/api";

export interface User {
  id: number;
  email: string;
  username: string;
  avatar_url: string | null;
  tier: "free" | "pro";
  created_at: string;
}

export interface UserUsage {
  chat_count: number;
  upload_count: number;
  chat_limit: number;
  upload_limit: number;
  tier: "free" | "pro";
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => void;
  googleLogin: (credential: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfileState: (username: string, avatarUrl?: string | null) => void;
  upgradeToProState: () => void;
  fetchUsage: () => Promise<UserUsage>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const router = useRouter();

  const refreshUser = async () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("orion_token") : null;
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const userData = await api.get<User>("/api/user/me");
      setUser(userData);
    } catch {
      localStorage.removeItem("orion_token");
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
    const onUnauth = () => {
      setUser(null);
      router.push("/auth/login");
    };
    window.addEventListener("orion:unauthorized", onUnauth);
    return () => window.removeEventListener("orion:unauthorized", onUnauth);
  }, []);

  const login = async (email: string, password: string) => {
    const response = await api.post("/api/auth/login", { email, password });
    localStorage.setItem("orion_token", response.access_token);
    setUser(response.user);
    router.push("/dashboard");
  };

  const register = async (email: string, username: string, password: string) => {
    const response = await api.post("/api/auth/register", { email, username, password });
    localStorage.setItem("orion_token", response.access_token);
    setUser(response.user);
    router.push("/dashboard");
  };

  const googleLogin = async (credential: string) => {
    const response = await api.post("/api/auth/google", { credential });
    localStorage.setItem("orion_token", response.access_token);
    setUser(response.user);
    router.push("/dashboard");
  };

  const logout = () => {
    localStorage.removeItem("orion_token");
    setUser(null);
    router.push("/auth/login");
  };

  const updateProfileState = (username: string, avatarUrl?: string | null) => {
    if (user) {
      setUser({
        ...user,
        username,
        avatar_url: avatarUrl !== undefined ? avatarUrl : user.avatar_url,
      });
    }
  };

  const upgradeToProState = () => {
    if (user) {
      setUser({ ...user, tier: "pro" });
    }
  };

  const fetchUsage = async (): Promise<UserUsage> => {
    return api.get<UserUsage>("/api/user/usage");
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: !!user,
        login,
        register,
        logout,
        googleLogin,
        refreshUser,
        updateProfileState,
        upgradeToProState,
        fetchUsage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
