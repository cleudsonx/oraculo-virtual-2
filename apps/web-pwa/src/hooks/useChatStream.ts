"use client";

import { useCallback, useState } from "react";
import { API_BASE, fetchConversationMessages, saveLocalWebGPUMessage } from "@/lib/api";
import { streamWebGPUSynthesis } from "@/lib/webgpuSynthesizer";
import type { ChatMessageItem, CitationItem, GemSlug, RigorMode } from "@/lib/types";

export function useChatStream(token: string | null, impersonateLevel: number | null) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversation = useCallback(
    async (convId: string) => {
      if (!token) return;
      setError(null);
      setConversationId(convId);
      const msgs = await fetchConversationMessages(token, convId, impersonateLevel);
      setMessages(msgs);
    },
    [impersonateLevel, token]
  );

  const resetConversation = useCallback(() => {
    setConversationId(null);
    setMessages([]);
    setError(null);
  }, []);

  const sendMessage = useCallback(
    async (params: {
      text: string;
      rigorMode: RigorMode;
      gemSlug: GemSlug;
      webgpuReady: boolean;
      documentIds?: string[];
      onDone?: () => void;
    }) => {
      if (!token || !params.text.trim() || streaming) return;

      setStreaming(true);
      setError(null);

      const userMsgId = `local-user-${Date.now()}`;
      const assistantMsgId = `local-assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: params.text, rigor_mode: params.rigorMode, citations: [] },
        { id: assistantMsgId, role: "assistant", content: "", rigor_mode: params.rigorMode, citations: [] },
      ]);

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        };
        if (impersonateLevel !== null) {
          headers["X-Impersonate-Level"] = String(impersonateLevel);
        }

        let latestCitations: CitationItem[] = [];
        let activeConvId: string | null = conversationId;

        const consumeChatStream = async (
          clientWebgpuReady: boolean,
          targetConvId: string | null
        ): Promise<{ system_prompt: string; context_text: string } | null> => {
          const res = await fetch(`${API_BASE}/v1/chat/stream`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              conversation_id: targetConvId,
              message: params.text,
              rigor_mode: params.rigorMode,
              gem_slug: params.gemSlug,
              client_webgpu_ready: clientWebgpuReady,
              document_ids:
                params.documentIds && params.documentIds.length > 0 ? params.documentIds : undefined,
            }),
          });

          if (!res.ok || !res.body) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.detail ?? `Erro na requisição (${res.status})`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let pendingWebgpu: { system_prompt: string; context_text: string } | null = null;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const blocks = buffer.split("\n\n");
            buffer = blocks.pop() ?? "";

            for (const block of blocks) {
              const lines = block.trim().split("\n");
              let evName = "";
              let evDataStr = "";
              for (const line of lines) {
                if (line.startsWith("event: ")) evName = line.slice(7).trim();
                else if (line.startsWith("data: ")) evDataStr = line.slice(6).trim();
              }
              if (!evName || !evDataStr) continue;

              const payload = JSON.parse(evDataStr);
              if (evName === "citations") {
                activeConvId = payload.conversation_id ?? activeConvId;
                if (activeConvId) setConversationId(activeConvId);
                latestCitations = payload.citations ?? [];
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantMsgId ? { ...m, citations: latestCitations } : m))
                );
              } else if (evName === "token") {
                const tok = String(payload.token ?? "");
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantMsgId ? { ...m, content: m.content + tok } : m))
                );
              } else if (evName === "webgpu_context") {
                activeConvId = payload.conversation_id ?? activeConvId;
                if (activeConvId) setConversationId(activeConvId);
                pendingWebgpu = {
                  system_prompt: payload.system_prompt,
                  context_text: payload.context_text,
                };
              } else if (evName === "done") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          id: payload.message_id ?? m.id,
                          engine_used: payload.engine_used ?? m.engine_used,
                        }
                      : m
                  )
                );
              }
            }
          }

          return pendingWebgpu;
        };

        const webgpuCtx = await consumeChatStream(params.webgpuReady, conversationId);

        if (webgpuCtx && activeConvId) {
          try {
            const finalText = await streamWebGPUSynthesis(
              webgpuCtx.system_prompt,
              webgpuCtx.context_text,
              params.text,
              (partial) => {
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantMsgId ? { ...m, content: partial } : m))
                );
              }
            );
            const saved = await saveLocalWebGPUMessage(
              token,
              activeConvId,
              finalText,
              latestCitations,
              impersonateLevel
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, id: saved.id, engine_used: "webgpu_local" }
                  : m
              )
            );
          } catch {
            // Fallback transparente para Workers AI / Extrativo no servidor
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: "" } : m))
            );
            await consumeChatStream(false, activeConvId);
          }
        }

        params.onDone?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao processar consulta.";
        setError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0));
      } finally {
        setStreaming(false);
      }
    },
    [conversationId, impersonateLevel, streaming, token]
  );

  return {
    conversationId,
    messages,
    streaming,
    error,
    sendMessage,
    loadConversation,
    resetConversation,
  };
}
