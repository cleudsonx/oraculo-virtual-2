"use client";

import { ExternalLink, FileText, X } from "lucide-react";
import type { CitationItem } from "@/lib/types";
import { AudioPlayer } from "./AudioPlayer";

export function RaioXDrawer({
  citation,
  token,
  impersonateLevel,
  onClose,
}: {
  citation: CitationItem | null;
  token: string | null;
  impersonateLevel: number | null;
  onClose: () => void;
}) {
  if (!citation) return null;

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-white/10 bg-bg-secondary shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <FileText className="h-4 w-4 text-accent-blue" />
          Raio-X da Fonte [{citation.index}]
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-gray-400 hover:bg-white/5 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <div>
          <h3 className="font-semibold text-white">{citation.title}</h3>
          <p className="mt-0.5 text-xs text-gray-400">
            Pasta: {citation.folder_name} • {citation.citation_label}
            {citation.doc_year ? ` • ${citation.doc_year}` : ""}
          </p>
        </div>

        {citation.has_r2_media && token && (
          <AudioPlayer
            token={token}
            documentId={citation.document_id}
            startSecond={citation.start_second}
            impersonateLevel={impersonateLevel}
          />
        )}

        <div className="rounded-xl border border-white/10 bg-bg-surface p-3 text-xs leading-relaxed text-gray-200">
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
            Trecho Literal Indexado
          </div>
          {citation.snippet}
        </div>

        {citation.drive_web_url && (
          <a
            href={citation.drive_web_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-accent-blue hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir documento original no Google Drive
          </a>
        )}
      </div>
    </aside>
  );
}
