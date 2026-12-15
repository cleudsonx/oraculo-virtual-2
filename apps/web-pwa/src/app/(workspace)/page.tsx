"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckSquare, Folder, Square, X } from "lucide-react";
import { fetchKnowledgeGraph, flagMessageInaccuracy } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useChatStream } from "@/hooks/useChatStream";
import { useWebGPU } from "@/hooks/useWebGPU";
import { useWorkspace } from "@/hooks/useWorkspace";
import type { CitationItem, GemSlug, KnowledgeGraphData, RigorMode, SourceDocument } from "@/lib/types";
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
  const [flagModalMsgId, setFlagModalMsgId] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [sourcesPopoverOpen, setSourcesPopoverOpen] = useState(false);

  const isLight = ws.theme === "light";

  useEffect(() => {
    if (!token) return;
    fetchKnowledgeGraph(token, impersonateLevel).then(setGraphData).catch(() => null);
  }, [impersonateLevel, token]);

  const { loadConversation, resetConversation, conversationId, sendMessage } = chat;
  const { pendingPrompt, setPendingPrompt, selectedSourceIds, refreshSidebarData, setStudioTab, setStudioOpen } = ws;

  // Sincroniza seleção de conversa pela sidebar esquerda
  useEffect(() => {
    if (ws.selectedConversationId && ws.selectedConversationId !== conversationId) {
      loadConversation(ws.selectedConversationId).catch(() => null);
    }
  }, [conversationId, loadConversation, ws.selectedConversationId]);

  // Sincroniza botão "Nova conversa" da sidebar esquerda
  useEffect(() => {
    if (ws.newChatCounter > 0) {
      resetConversation();
    }
  }, [resetConversation, ws.newChatCounter]);

  // Executa consulta disparada a partir do Grafo Vivo ("Consultar este conceito no Chat")
  useEffect(() => {
    if (!pendingPrompt || !token) return;
    const promptToRun = pendingPrompt;
    setPendingPrompt(null);
    sendMessage({
      text: promptToRun,
      rigorMode,
      gemSlug,
      webgpuReady: webgpu.ready,
      documentIds: selectedSourceIds,
      onDone: () => {
        refreshSidebarData();
        refreshProfile();
      },
    });
  }, [
    gemSlug,
    pendingPrompt,
    refreshProfile,
    refreshSidebarData,
    rigorMode,
    selectedSourceIds,
    sendMessage,
    setPendingPrompt,
    token,
    webgpu.ready,
  ]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, SourceDocument[]>();
    for (const doc of ws.sources) {
      const key = doc.folder_name?.trim() || "Acervo";
      const list = map.get(key) ?? [];
      list.push(doc);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [ws.sources]);

  const sendQuery = (text: string, captureToStudio = false) => {
    setSourcesPopoverOpen(false);
    sendMessage({
      text,
      rigorMode,
      gemSlug,
      webgpuReady: webgpu.ready,
      documentIds: ws.selectedSourceIds,
      onDone: (finalText) => {
        if (captureToStudio && finalText && finalText.trim()) {
          setCanvasContent(finalText);
          ws.setStudioTab("studio");
          ws.setStudioOpen(true);
        }
        ws.refreshSidebarData();
        refreshProfile();
      },
    });
  };

  const submitFlagModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !flagModalMsgId || flagReason.trim().length < 3) return;
    try {
      await flagMessageInaccuracy(token, flagModalMsgId, flagReason.trim(), impersonateLevel);
      setFlagModalMsgId(null);
      setFlagReason("");
      setFlagNotice("Imprecisão sinalizada para curadoria administrativa.");
      setTimeout(() => setFlagNotice(null), 4000);
    } catch (err) {
      setFlagNotice(err instanceof Error ? err.message : "Falha ao sinalizar.");
    }
  };

  const sourcesPopover = sourcesPopoverOpen ? (
    <div
      className={`mb-2 w-full rounded-2xl border p-3 shadow-2xl ${
        isLight
          ? "border-slate-200 bg-white text-slate-800"
          : "border-white/15 bg-[#1a1d24] text-gray-200"
      }`}
    >
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold">Filtrar Fontes da Consulta</span>
        <div className="flex items-center gap-2">
          {ws.selectedSourceIds.length > 0 && (
            <button
              type="button"
              onClick={ws.clearSources}
              className="text-[11px] text-accent-blue hover:underline"
            >
              Usar todas ({ws.sources.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setSourcesPopoverOpen(false)}
            className={isLight ? "text-slate-400 hover:text-slate-700" : "text-gray-400 hover:text-white"}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {groupedFolders.length === 0 ? (
        <p className={`text-xs ${isLight ? "text-slate-500" : "text-gray-400"}`}>
          Nenhuma fonte autorizada disponível.
        </p>
      ) : (
        <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2 no-scrollbar">
          {groupedFolders.map(([folderName, folderDocs]) => {
            const ids = folderDocs.map((d) => d.id);
            const selectedCount = ids.filter((id) => ws.selectedSourceIds.includes(id)).length;
            const allSelected = selectedCount > 0 && selectedCount === ids.length;
            return (
              <button
                key={folderName}
                type="button"
                onClick={() => ws.toggleSourcesBatch(ids)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                  allSelected
                    ? "border-accent-blue/50 bg-accent-blue/10 text-accent-blue"
                    : isLight
                      ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      : "border-white/10 bg-white/5 text-gray-200 hover:bg-white/10"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {allSelected ? (
                    <CheckSquare className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                  ) : (
                    <Square className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  )}
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="truncate font-medium">{folderName}</span>
                </span>
                <span className="shrink-0 text-[10px] opacity-70">{folderDocs.length}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  return (
    <div
      className={`relative flex h-full ${
        isLight
          ? "bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.10)_0%,_#f8fafd_65%)]"
          : "bg-[radial-gradient(ellipse_at_top,_rgba(44,68,140,0.22)_0%,_#0d0f14_65%)]"
      }`}
    >
      <section className="flex min-w-0 flex-1 flex-col">
        {chat.error && (
          <div
            className={`mx-auto mt-3 w-full max-w-3xl rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs ${
              isLight ? "text-red-700" : "text-red-300"
            }`}
          >
            {chat.error}
          </div>
        )}

        {flagNotice && (
          <div
            className={`mx-auto mt-3 w-full max-w-3xl rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs ${
              isLight ? "text-emerald-800" : "text-emerald-200"
            }`}
          >
            {flagNotice}
          </div>
        )}

        <MessageList
          userName={profile?.full_name ?? undefined}
          theme={ws.theme}
          messages={chat.messages}
          streaming={chat.streaming}
          onSuggestPrompt={(p) => sendQuery(p)}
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
          onFlagMessage={(messageId) => {
            setFlagModalMsgId(messageId);
            setFlagReason("");
          }}
        />

        <div className="px-3 pb-4 pt-2 sm:px-4 sm:pb-6">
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
            onToggleSources={() => setSourcesPopoverOpen((v) => !v)}
            sourcesMenu={sourcesPopover}
            disabled={chat.streaming}
            onSend={(t) => sendQuery(t)}
          />
        </div>
      </section>

      <StudioPanel
        open={ws.studioOpen}
        activeTab={ws.studioTab}
        onTabChange={ws.setStudioTab}
        citation={activeCitation}
        canvasContent={canvasContent}
        onCanvasChange={setCanvasContent}
        onGenerateArtifact={(prompt) => sendQuery(prompt, true)}
        onSelectCitation={(c) => {
          setActiveCitation(c);
          ws.setStudioTab("raiox");
          ws.setStudioOpen(true);
        }}
        graphData={graphData}
        token={token}
        impersonateLevel={impersonateLevel}
        theme={ws.theme}
        streaming={chat.streaming}
        onClose={() => ws.setStudioOpen(false)}
      />

      {flagModalMsgId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={submitFlagModal}
            className={`w-full max-w-md space-y-3 rounded-2xl border p-4 shadow-2xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-900"
                : "border-white/15 bg-bg-secondary text-white"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Sinalizar imprecisão na resposta</h3>
              <button
                type="button"
                onClick={() => setFlagModalMsgId(null)}
                className={isLight ? "text-slate-400 hover:text-slate-700" : "text-gray-400 hover:text-white"}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              minLength={3}
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              placeholder="Descreva o trecho incorreto ou qual fonte deveria prevalecer..."
              className={`w-full rounded-xl border p-2.5 text-xs focus:border-accent-blue focus:outline-none ${
                isLight
                  ? "border-slate-200 bg-slate-50 text-slate-900 placeholder-slate-400"
                  : "border-white/10 bg-bg-primary text-gray-100 placeholder-gray-500"
              }`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFlagModalMsgId(null)}
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  isLight ? "border-slate-200 text-slate-600" : "border-white/10 text-gray-300"
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={flagReason.trim().length < 3}
                className="rounded-lg bg-accent-blue px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                Enviar para Curadoria
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
