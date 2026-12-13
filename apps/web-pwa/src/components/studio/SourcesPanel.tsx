"use client";

import { useMemo, useState } from "react";
import { BookOpen, CheckSquare, FileText, Search, Square, Volume2 } from "lucide-react";
import type { SourceDocument } from "@/lib/types";

export function SourcesPanel({
  sources,
  selectedIds,
  onToggle,
  onSelectAll,
  onClearAll,
}: {
  sources: SourceDocument[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (s) =>
        s.title.toLowerCase().includes(q) || s.folder_name.toLowerCase().includes(q)
    );
  }, [query, sources]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-200">
          <BookOpen className="h-3.5 w-3.5 text-accent-blue" />
          Fontes do Acervo ({sources.length})
        </div>
        <div className="flex gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={onSelectAll}
            className="text-accent-blue hover:underline"
          >
            Todas
          </button>
          <span className="text-gray-600">•</span>
          <button
            type="button"
            onClick={onClearAll}
            className="text-gray-400 hover:text-gray-200"
          >
            Limpar
          </button>
        </div>
      </div>

      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrar fontes..."
          className="w-full rounded-xl border border-white/10 bg-bg-primary py-1.5 pl-8 pr-2.5 text-xs text-gray-200 placeholder-gray-500 focus:border-accent-blue focus:outline-none"
        />
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-gray-500">
            Nenhuma fonte autorizada encontrada.
          </p>
        ) : (
          filtered.map((doc) => {
            const checked = selectedIds.includes(doc.id);
            const isAudio = doc.mime_type.startsWith("audio/");
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onToggle(doc.id)}
                className={`flex w-full items-start gap-2 rounded-xl border p-2 text-left text-xs transition ${
                  checked
                    ? "border-accent-blue/50 bg-accent-blue/10 text-white"
                    : "border-white/5 bg-bg-surface/60 text-gray-300 hover:border-white/15"
                }`}
              >
                {checked ? (
                  <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-blue" />
                ) : (
                  <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-500" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{doc.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-gray-400">
                    {isAudio ? (
                      <Volume2 className="h-3 w-3 text-accent-purple" />
                    ) : (
                      <FileText className="h-3 w-3 text-accent-blue" />
                    )}
                    <span className="truncate">{doc.folder_name}</span>
                    {doc.doc_year && <span>• {doc.doc_year}</span>}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
