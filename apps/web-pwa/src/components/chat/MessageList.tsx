"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy, Flag, PanelRightOpen, Sparkles } from "lucide-react";
import type { ChatMessageItem, CitationItem } from "@/lib/types";
import { CitationChip } from "./CitationChip";
import { RichMarkdown } from "./RichMarkdown";

const ENGINE_LABELS: Record<string, string> = {
  extractive: "Extrativo • 0% Alucinação",
  semantic_cache: "Cache Semântico",
  webgpu_local: "WebGPU Local",
  workers_ai: "Workers AI",
};

const SUGGESTED_CHIPS = [
  {
    label: "Definição de passe magnético",
    prompt: "O que é o passe magnético e qual sua finalidade segundo as fontes?",
  },
  {
    label: "Comparar 2010 vs 2022",
    prompt: "Quais diferenças existem entre as diretrizes de 2010 e 2022 sobre passe magnético?",
  },
  {
    label: "Guia de Estudo",
    prompt: "Organize um guia de estudo sobre fluidoterapia com citações literais.",
  },
  {
    label: "Roteiro de Aula",
    prompt: "Estruture um roteiro de aula sobre atendimento fraterno e passe magnético.",
  },
];

export function MessageList({
  userName,
  theme = "dark",
  messages,
  streaming,
  onSuggestPrompt,
  onSelectCitation,
  onOpenStudio,
  onFlagMessage,
}: {
  userName?: string;
  theme?: "dark" | "light";
  messages: ChatMessageItem[];
  streaming: boolean;
  onSuggestPrompt: (prompt: string) => void;
  onSelectCitation: (citation: CitationItem) => void;
  onOpenStudio: (content: string) => void;
  onFlagMessage: (messageId: string) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const isLight = theme === "light";

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4">
        <h1
          className={`bg-clip-text text-center text-3xl font-semibold tracking-tight text-transparent sm:text-4xl ${
            isLight
              ? "bg-gradient-to-r from-slate-900 via-[#2563eb] to-indigo-600"
              : "bg-gradient-to-r from-white via-blue-100 to-purple-200"
          }`}
        >
          Olá{userName ? `, ${userName.split(" ")[0]}` : ""}
        </h1>
        <p
          className={`mt-2 max-w-xl text-center text-sm ${
            isLight ? "text-slate-500" : "text-gray-400"
          }`}
        >
          Explore seu acervo doutrinário com zero alucinação ou gere guias e roteiros no Estúdio.
        </p>

        <div className="mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
          {SUGGESTED_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => onSuggestPrompt(chip.prompt)}
              className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                isLight
                  ? "border-slate-200 bg-white text-slate-700 shadow-xs hover:border-[#2563eb]/50 hover:bg-slate-50"
                  : "border-white/10 bg-white/[0.04] text-gray-200 hover:border-accent-blue/50 hover:bg-white/10"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 overflow-y-auto px-2 py-6 no-scrollbar">
      {messages.map((msg, msgIdx) => (
        <div
          key={msg.id}
          className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
        >
          {msg.role === "user" ? (
            <div
              className={`max-w-xl rounded-3xl rounded-br-md px-4 py-2.5 text-sm ${
                isLight
                  ? "bg-[#2563eb] text-white shadow-sm"
                  : "bg-[#23262f] text-white"
              }`}
            >
              {msg.content}
            </div>
          ) : (
            <div
              className={`w-full space-y-3 text-sm leading-relaxed ${
                isLight ? "text-slate-800" : "text-gray-200"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-accent-blue">
                <Sparkles className="h-4 w-4" />
                <span>Oráculo Virtual</span>
                {msg.engine_used && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] ${
                      isLight
                        ? "border-slate-200 bg-slate-100 text-slate-600"
                        : "border-white/10 bg-white/5 text-gray-300"
                    }`}
                  >
                    {ENGINE_LABELS[msg.engine_used] ?? msg.engine_used}
                  </span>
                )}
              </div>

              <div className="pl-6">
                {msg.content ? (
                  <RichMarkdown
                    content={msg.content}
                    theme={theme}
                    citations={msg.citations}
                    onSelectCitation={onSelectCitation}
                  />
                ) : streaming ? (
                  <span className={isLight ? "text-slate-500" : "text-gray-400"}>
                    Consultando fontes autorizadas...
                  </span>
                ) : null}
              </div>

              {msg.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pl-6">
                  {msg.citations.map((c) => (
                    <CitationChip
                      key={c.chunk_id}
                      citation={c}
                      theme={theme}
                      onSelect={onSelectCitation}
                    />
                  ))}
                </div>
              )}

              {msg.content && (
                <div
                  className={`flex flex-wrap items-center gap-2 pl-6 text-[11px] ${
                    isLight ? "text-slate-500" : "text-gray-400"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                      isLight
                        ? "hover:bg-slate-100 hover:text-slate-800"
                        : "hover:bg-white/5 hover:text-gray-200"
                    }`}
                  >
                    {copiedId === msg.id ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedId === msg.id ? "Copiado" : "Copiar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenStudio(msg.content)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                      isLight
                        ? "hover:bg-slate-100 hover:text-slate-800"
                        : "hover:bg-white/5 hover:text-gray-200"
                    }`}
                  >
                    <PanelRightOpen className="h-3 w-3 text-accent-purple" />
                    Abrir no Studio
                  </button>
                  {!msg.id.startsWith("local-") && (
                    <button
                      type="button"
                      onClick={() => onFlagMessage(msg.id)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Flag className="h-3 w-3" />
                      Sinalizar imprecisão
                    </button>
                  )}
                </div>
              )}

              {!streaming &&
                msgIdx === messages.length - 1 &&
                msg.suggestions &&
                msg.suggestions.length > 0 && (
                  <div className="space-y-1.5 pl-6 pt-1">
                    <div
                      className={`text-[10px] font-semibold uppercase tracking-wider ${
                        isLight ? "text-slate-400" : "text-gray-500"
                      }`}
                    >
                      Aprofundar no acervo
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.suggestions.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => onSuggestPrompt(q)}
                          className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] transition ${
                            isLight
                              ? "border-slate-200 bg-white text-slate-700 hover:border-accent-blue/50 hover:bg-blue-50/70"
                              : "border-white/10 bg-white/[0.04] text-gray-300 hover:border-accent-blue/50 hover:bg-white/10"
                          }`}
                        >
                          <span>{q}</span>
                          <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
