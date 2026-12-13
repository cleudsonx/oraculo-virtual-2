"use client";

import { ShieldCheck, Sparkles } from "lucide-react";
import type { RigorMode } from "@/lib/types";

export function RigorToggle({
  mode,
  onChange,
  disabled,
}: {
  mode: RigorMode;
  onChange: (mode: RigorMode) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex rounded-xl border border-white/10 bg-bg-surface p-1 text-xs">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("canonical")}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
          mode === "canonical"
            ? "bg-accent-blue text-white shadow"
            : "text-gray-400 hover:text-gray-200"
        }`}
      >
        <ShieldCheck className="h-3.5 w-3.5" />
        Modo Canônico (0% Alucinação)
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("synthesis")}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
          mode === "synthesis"
            ? "bg-accent-purple text-white shadow"
            : "text-gray-400 hover:text-gray-200"
        }`}
      >
        <Sparkles className="h-3.5 w-3.5" />
        Modo Síntese
      </button>
    </div>
  );
}
