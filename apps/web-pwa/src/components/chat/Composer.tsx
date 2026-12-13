"use client";

import { useState } from "react";
import { ArrowUp, Cpu, Plus, ShieldCheck, Sparkles } from "lucide-react";
import type { GemSlug, RigorMode } from "@/lib/types";

export function Composer({
  gemSlug,
  onGemChange,
  rigorMode,
  onRigorChange,
  webgpuSupported,
  webgpuReady,
  webgpuLoading,
  webgpuProgress,
  onEnableWebGPU,
  selectedSourcesCount,
  totalSourcesCount,
  onToggleSources,
  onSend,
  disabled,
}: {
  gemSlug: GemSlug;
  onGemChange: (slug: GemSlug) => void;
  rigorMode: RigorMode;
  onRigorChange: (mode: RigorMode) => void;
  webgpuSupported: boolean;
  webgpuReady: boolean;
  webgpuLoading: boolean;
  webgpuProgress: number;
  onEnableWebGPU: () => void;
  selectedSourcesCount: number;
  totalSourcesCount: number;
  onToggleSources: () => void;
  onSend: (text: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || disabled) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto w-full max-w-3xl rounded-[26px] border border-white/15 bg-[#1b1c20]/95 px-4 py-2.5 shadow-2xl backdrop-blur"
    >
      <div className="flex items-end gap-2">
        <button
          type="button"
          onClick={onToggleSources}
          className="mb-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-300 transition hover:bg-white/10 hover:text-white"
          title={
            selectedSourcesCount > 0
              ? `Fontes filtradas (${selectedSourcesCount}/${totalSourcesCount})`
              : `Selecionar fontes (${totalSourcesCount})`
          }
        >
          <Plus className="h-4 w-4" />
        </button>

        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          placeholder="Peça ao Acervo Vivo"
          className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-sm text-white placeholder-gray-400 focus:outline-none"
        />

        <div className="mb-0.5 flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRigorChange(rigorMode === "canonical" ? "synthesis" : "canonical")}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              rigorMode === "canonical"
                ? "bg-accent-blue/15 text-accent-blue hover:bg-accent-blue/25"
                : "bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30"
            }`}
            title="Alternar entre Modo Canônico (0% Alucinação) e Modo Síntese"
          >
            {rigorMode === "canonical" ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{rigorMode === "canonical" ? "Canônico" : "Síntese"}</span>
          </button>

          <button
            type="submit"
            disabled={disabled || !text.trim()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0d0f14] transition hover:opacity-90 disabled:opacity-30"
            title="Enviar"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-1.5 text-[11px] text-gray-400">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={gemSlug}
            onChange={(e) => onGemChange(e.target.value as GemSlug)}
            className="bg-transparent text-[11px] text-gray-400 hover:text-gray-200 focus:outline-none"
          >
            <option value="oraculo_literal" className="bg-[#1b1c20]">
              Oráculo Literal
            </option>
            <option value="tutor_estudo" className="bg-[#1b1c20]">
              Tutor de Estudo
            </option>
            <option value="comparador_versoes" className="bg-[#1b1c20]">
              Comparador de Versões
            </option>
            <option value="estruturador_roteiros" className="bg-[#1b1c20]">
              Estruturador de Roteiros
            </option>
          </select>

          <span className="text-gray-600">•</span>
          <button
            type="button"
            onClick={onToggleSources}
            className="hover:text-gray-200"
          >
            {selectedSourcesCount > 0
              ? `${selectedSourcesCount} de ${totalSourcesCount} fontes`
              : `${totalSourcesCount} fontes autorizadas`}
          </button>
        </div>

        {webgpuSupported && !webgpuReady && (
          <button
            type="button"
            onClick={onEnableWebGPU}
            disabled={webgpuLoading}
            className="inline-flex items-center gap-1 text-[11px] text-accent-blue hover:underline"
          >
            <Cpu className="h-3 w-3" />
            {webgpuLoading ? `Baixando WebGPU ${webgpuProgress}%` : "Ativar WebGPU Local"}
          </button>
        )}
        {webgpuReady && (
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
            <Cpu className="h-3 w-3" />
            WebGPU Local ativo
          </span>
        )}
      </div>
    </form>
  );
}
