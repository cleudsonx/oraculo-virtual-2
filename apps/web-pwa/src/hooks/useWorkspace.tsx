"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchAuthorizedSources, fetchConversations } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { ConversationSummary, SourceDocument } from "@/lib/types";
import type { StudioTab } from "@/components/studio/StudioPanel";

interface WorkspaceContextValue {
  sources: SourceDocument[];
  selectedSourceIds: string[];
  toggleSource: (id: string) => void;
  selectAllSources: () => void;
  clearSources: () => void;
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
        toggleSource,
        selectAllSources,
        clearSources,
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
