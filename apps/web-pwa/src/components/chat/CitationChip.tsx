"use client";

import { FileText, Volume2 } from "lucide-react";
import type { CitationItem } from "@/lib/types";

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CitationChip({
  citation,
  theme = "dark",
  onSelect,
}: {
  citation: CitationItem;
  theme?: "dark" | "light";
  onSelect: (c: CitationItem) => void;
}) {
  const isAudio = citation.start_second !== null && citation.start_second !== undefined;
  const isLight = theme === "light";

  return (
    <button
      type="button"
      onClick={() => onSelect(citation)}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
        isLight
          ? "border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/60 hover:bg-blue-50"
          : "border-white/10 bg-bg-surface text-gray-200 hover:border-accent-blue/60 hover:bg-accent-blue/10"
      }`}
      title={`${citation.title} — ${citation.citation_label}`}
    >
      {isAudio ? (
        <Volume2 className="h-3 w-3 text-accent-purple" />
      ) : (
        <FileText className="h-3 w-3 text-accent-blue" />
      )}
      <span className="font-medium">
        {isAudio ? `Áudio ${formatTime(citation.start_second!)}` : `[${citation.index}]`}
      </span>
      <span className={`max-w-[140px] truncate ${isLight ? "text-slate-500" : "text-gray-400"}`}>
        {citation.title}
      </span>
    </button>
  );
}
