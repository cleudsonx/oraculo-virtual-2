"use client";

import { Cpu, Download, Loader2 } from "lucide-react";

export function WebGPUBadge({
  supported,
  ready,
  loading,
  progress,
  onEnable,
}: {
  supported: boolean;
  ready: boolean;
  loading: boolean;
  progress: number;
  onEnable: () => void;
}) {
  if (!supported) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-bg-surface px-2.5 py-1 text-[11px] text-gray-400">
        <Cpu className="h-3 w-3" />
        Fallback Workers AI
      </span>
    );
  }

  if (ready) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300">
        <Cpu className="h-3 w-3" />
        WebGPU Local Pronto
      </span>
    );
  }

  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-blue/30 bg-accent-blue/10 px-2.5 py-1 text-[11px] text-accent-blue">
        <Loader2 className="h-3 w-3 animate-spin" />
        Baixando WebGPU {progress}%
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onEnable}
      className="inline-flex items-center gap-1.5 rounded-full border border-accent-blue/30 bg-accent-blue/10 px-2.5 py-1 text-[11px] text-accent-blue transition hover:bg-accent-blue/20"
      title="Baixar modelo leve para rodar síntese localmente na sua GPU (custo R$ 0)"
    >
      <Download className="h-3 w-3" />
      Ativar WebGPU Local
    </button>
  );
}
