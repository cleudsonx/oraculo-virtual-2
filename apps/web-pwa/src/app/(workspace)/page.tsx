"use client";

import { useEffect, useState } from "react";
import { fetchKnowledgeGraph, flagMessageInaccuracy } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useChatStream } from "@/hooks/useChatStream";
import { useWebGPU } from "@/hooks/useWebGPU";
import { useWorkspace } from "@/hooks/useWorkspace";
import type { CitationItem, GemSlug, KnowledgeGraphData, RigorMode } from "@/lib/types";
import { Composer } from "@/components/chat/Composer";
import { MessageList } from "@/components/chat/MessageList";
import { StudioPanel } from "@/components/studio/StudioPanel";

export default function WorkspaceHomePage() {
  const { profile, token, impersonateLevel, refreshProfile } = useAuth();
  const webgpu = useWebGPU();
  const chat = useChatStream(token, impersonateLevel);
  const ws = useWorkspace();

  const [rigorMode, setRigorMode] = useState<RigorMode>("canonical");
  const [gemSlug, setGemSlug] = useState<GemSlug>("oraculo_literal");
  const [graphData, setGraphData] = useState<KnowledgeGraphData>({ nodes: [], edges: [] });

  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [canvasContent, setCanvasContent] = useState("");
  const [flagNotice, setFlagNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetchKnowledgeGraph(token, impersonateLevel).then(setGraphData).catch(() => null);
  }, [impersonateLevel, token]);

  // Sincroniza seleção de conversa pela sidebar esquerda
  useEffect(() => {
    if (ws.selectedConversationId && ws.selectedConversationId !== chat.conversationId) {
      chat.loadConversation(ws.selectedConversationId);
    }
  }, [chat, ws.selectedConversationId]);

  // Sincroniza botão "Nova conversa" da sidebar esquerda
  useEffect(() => {
    if (ws.newChatCounter > 0) {
      chat.resetConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.newChatCounter]);

  const sendQuery = (text: string) => {
    chat.sendMessage({
      text,
      rigorMode,
      gemSlug,
      webgpuReady: webgpu.ready,
      documentIds: ws.selectedSourceIds,
      onDone: () => {
        ws.refreshSidebarData();
        refreshProfile();
      },
    });
  };

  const handleFlagMessage = async (messageId: string) => {
    if (!token) return;
    const reason = window.prompt("Descreva a imprecisão encontrada nesta resposta:");
    if (!reason || reason.trim().length < 3) return;
    try {
      await flagMessageInaccuracy(token, messageId, reason.trim(), impersonateLevel);
      setFlagNotice("Imprecisão sinalizada para curadoria administrativa.");
      setTimeout(() => setFlagNotice(null), 4000);
    } catch (err) {
      setFlagNotice(err instanceof Error ? err.message : "Falha ao sinalizar.");
    }
  };

  const isLight = ws.theme === "light";

  return (
    <div
      className={`relative flex h-screen ${
        isLight
          ? "bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.10)_0%,_#f8fafd_65%)]"
          : "bg-[radial-gradient(ellipse_at_top,_rgba(44,68,140,0.22)_0%,_#0d0f14_65%)]"
      }`}
    >
      {/* Centro 100% limpo estilo Gemini 4 (sem barras competindo no topo) */}
      <section className="flex min-w-0 flex-1 flex-col">
        {chat.error && (
          <div className="mx-auto mt-3 w-full max-w-3xl rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {chat.error}
          </div>
        )}

        {flagNotice && (
          <div className="mx-auto mt-3 w-full max-w-3xl rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {flagNotice}
          </div>
        )}

        <MessageList
          userName={profile?.full_name ?? undefined}
          theme={ws.theme}
          messages={chat.messages}
          streaming={chat.streaming}
          onSuggestPrompt={sendQuery}
          onSelectCitation={(c) => {
            setActiveCitation(c);
            ws.setStudioTab("raiox");
            ws.setStudioOpen(true);
          }}
          onOpenStudio={(content) => {
            setCanvasContent(content);
            ws.setStudioTab("studio");
            ws.setStudioOpen(true);
          }}
          onFlagMessage={handleFlagMessage}
        />

        <div className="px-4 pb-6 pt-2">
          <Composer
            theme={ws.theme}
            gemSlug={gemSlug}
            onGemChange={setGemSlug}
            rigorMode={rigorMode}
            onRigorChange={setRigorMode}
            webgpuSupported={webgpu.supported}
            webgpuReady={webgpu.ready}
            webgpuLoading={webgpu.loading}
            webgpuProgress={webgpu.progress}
            onEnableWebGPU={webgpu.enableAndLoad}
            selectedSourcesCount={ws.selectedSourceIds.length}
            totalSourcesCount={ws.sources.length}
            onToggleSources={() => {
              ws.setStudioTab("studio");
              ws.setStudioOpen((v) => !v);
            }}
            disabled={chat.streaming}
            onSend={sendQuery}
          />
        </div>
      </section>

      {/* Painel Direito (NotebookLM Studio + Raio-X + Grafo), aberto pela sidebar, citação ou botão Studio */}
      <StudioPanel
        open={ws.studioOpen}
        activeTab={ws.studioTab}
        onTabChange={ws.setStudioTab}
        citation={activeCitation}
        canvasContent={canvasContent}
        onCanvasChange={setCanvasContent}
        onGenerateArtifact={(prompt) => {
          sendQuery(prompt);
        }}
        graphData={graphData}
        token={token}
        impersonateLevel={impersonateLevel}
        onClose={() => ws.setStudioOpen(false)}
      />
    </div>
  );
}
