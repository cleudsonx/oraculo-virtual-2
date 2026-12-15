"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchAuthorizedSources, fetchConversations } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { ConversationSummary, SourceDocument } from "@/lib/types";
import type { StudioTab } from "@/components/studio/StudioPanel";

interface WorkspaceContextValue {
  sources: SourceDocument[];
  selectedSourceIds: string[];
  setSelectedSourceIds: React.Dispatch<React.SetStateAction<string[]>>;
  toggleSource: (id: string) => void;
  toggleSourcesBatch: (ids: string[]) => void;
  selectAllSources: () => void;
  clearSources: () => void;
  pendingPrompt: string | null;
  setPendingPrompt: React.Dispatch<React.SetStateAction<string | null>>;
  theme: "dark" | "light";
  toggleTheme: () => void;
  conversations: ConversationSummary[];
  selectedConversationId: string | null;
  selectConversation: (id: string | null) => void;
  newChatCounter: number;
  triggerNewChat: () => void;
  studioOpen: boolean;
  setStudioOpen: React.Dispatch<React.SetStateAction<boolean>>;
  studioTab: StudioTab;
  setStudioTab: React.Dispatch<React.SetStateAction<StudioTab>>;
  refreshSidebarData: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { token, impersonateLevel } = useAuth();
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [newChatCounter, setNewChatCounter] = useState(0);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>("studio");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem("oraculo_theme");
    const initial: "dark" | "light" = saved === "light" ? "light" : "dark";
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
    document.documentElement.classList.toggle("light", initial === "light");
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: "dark" | "light" = prev === "dark" ? "light" : "dark";
      if (typeof window !== "undefined") {
        window.localStorage.setItem("oraculo_theme", next);
        document.documentElement.classList.toggle("dark", next === "dark");
        document.documentElement.classList.toggle("light", next === "light");
      }
      return next;
    });
  }, []);

  const refreshSidebarData = useCallback(() => {
    if (!token) return;
    fetchConversations(token, impersonateLevel).then(setConversations).catch(() => null);
    fetchAuthorizedSources(token, impersonateLevel).then(setSources).catch(() => null);
  }, [impersonateLevel, token]);

  useEffect(() => {
    refreshSidebarData();
  }, [refreshSidebarData]);

  const toggleSource = useCallback((id: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const toggleSourcesBatch = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedSourceIds((prev) => {
      const allSelected = ids.every((id) => prev.includes(id));
      if (allSelected) {
        const drop = new Set(ids);
        return prev.filter((id) => !drop.has(id));
      }
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return Array.from(next);
    });
  }, []);

  const selectAllSources = useCallback(() => {
    setSelectedSourceIds(sources.map((s) => s.id));
  }, [sources]);

  const clearSources = useCallback(() => {
    setSelectedSourceIds([]);
  }, []);

  const selectConversation = useCallback((id: string | null) => {
    setSelectedConversationId(id);
  }, []);

  const triggerNewChat = useCallback(() => {
    setSelectedConversationId(null);
    setNewChatCounter((c) => c + 1);
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        sources,
        selectedSourceIds,
        setSelectedSourceIds,
        toggleSource,
        toggleSourcesBatch,
        selectAllSources,
        clearSources,
        pendingPrompt,
        setPendingPrompt,
        theme,
        toggleTheme,
        conversations,
        selectedConversationId,
        selectConversation,
        newChatCounter,
        triggerNewChat,
        studioOpen,
        setStudioOpen,
        studioTab,
        setStudioTab,
        refreshSidebarData,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace deve ser usado dentro de WorkspaceProvider.");
  return ctx;
}
