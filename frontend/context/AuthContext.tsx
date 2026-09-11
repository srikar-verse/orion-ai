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
  updateProfileState: (username: string, avatarUrl?: string | null) => void;
  upgradeToProState: () => void;
  fetchUsage: () => Promise<UserUsage>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const router = useRouter();

  // Validate existing session on mount
  useEffect(() => {
    async function loadUser() {
      const token = localStorage.getItem("orion_token");
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const userData = await api.get("/api/user/me");
        setUser(userData);
      } catch (err) {
        console.error("Token verification failed, logging out", err);
        localStorage.removeItem("orion_token");
        setUser(null);
      } finally {
        setLoading(false);
      }
    }
    loadUser();
  }, []);

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const response = await api.post("/api/auth/login", { email, password });
      localStorage.setItem("orion_token", response.access_token);
      setUser(response.user);
      router.push("/dashboard");
    } catch (err) {
      setLoading(false);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const register = async (email: string, username: string, password: string) => {
    setLoading(true);
    try {
      const response = await api.post("/api/auth/register", { email, username, password });
      localStorage.setItem("orion_token", response.access_token);
      setUser(response.user);
      router.push("/dashboard");
    } catch (err) {
      setLoading(false);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const googleLogin = async (credential: string) => {
    setLoading(true);
    try {
      const response = await api.post("/api/auth/google", { credential });
      localStorage.setItem("orion_token", response.access_token);
      setUser(response.user);
      router.push("/dashboard");
    } catch (err) {
      setLoading(false);
      throw err;
    } finally {
      setLoading(false);
    }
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
      setUser({
        ...user,
        tier: "pro",
      });
    }
  };

  const fetchUsage = async (): Promise<UserUsage> => {
    return api.get("/api/user/usage");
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
