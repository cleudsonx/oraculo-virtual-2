"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookMarked,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  HelpCircle,
  ListChecks,
  Network,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import type { CitationItem, KnowledgeGraphData } from "@/lib/types";
import { AudioPlayer } from "@/components/drawers/AudioPlayer";
import { KnowledgeGraphCanvas } from "@/components/graph/KnowledgeGraphCanvas";
import { RichMarkdown } from "@/components/chat/RichMarkdown";

export type StudioTab = "raiox" | "studio" | "graph";

export function StudioPanel({
  open,
  activeTab,
  onTabChange,
  citation,
  canvasContent,
  onCanvasChange,
  onGenerateArtifact,
  onSelectCitation,
  graphData,
  token,
  impersonateLevel,
  theme = "dark",
  streaming = false,
  onClose,
}: {
  open: boolean;
  activeTab: StudioTab;
  onTabChange: (tab: StudioTab) => void;
  citation: CitationItem | null;
  canvasContent: string;
  onCanvasChange: (md: string) => void;
  onGenerateArtifact: (prompt: string) => void;
  onSelectCitation?: (citation: CitationItem) => void;
  graphData: KnowledgeGraphData;
  token: string | null;
  impersonateLevel: number | null;
  theme?: "dark" | "light";
  streaming?: boolean;
  onClose: () => void;
}) {
  const [localMd, setLocalMd] = useState(canvasContent);
  const [canvasMode, setCanvasMode] = useState<"preview" | "edit">("preview");
  const isLight = theme === "light";

  useEffect(() => {
    setLocalMd(canvasContent);
    if (canvasContent.trim()) {
      setCanvasMode("preview");
    }
  }, [canvasContent]);

  if (!open) return null;

  const handleDownloadMd = () => {
    if (!localMd.trim()) return;
    const blob = new Blob([localMd], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oraculo-studio-${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l shadow-2xl xl:static xl:z-auto xl:h-full xl:w-[400px] xl:shrink-0 xl:rounded-2xl xl:border xl:shadow-none ${
        isLight
          ? "border-slate-200 bg-white text-slate-900"
          : "border-white/10 bg-bg-secondary text-gray-100"
      }`}
    >
      <div
        className={`flex items-center justify-between border-b px-4 py-3 ${
          isLight ? "border-slate-200" : "border-white/10"
        }`}
      >
        <div
          className={`flex items-center gap-1.5 text-xs font-semibold ${
            isLight ? "text-slate-900" : "text-white"
          }`}
        >
          <Sparkles className="h-4 w-4 text-accent-purple" />
          Estúdio &amp; Curadoria
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`rounded-lg p-1 ${
            isLight
              ? "text-slate-400 hover:bg-slate-100 hover:text-slate-800"
              : "text-gray-400 hover:bg-white/5 hover:text-white"
          }`}
          title="Fechar painel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className={`grid grid-cols-3 gap-1 border-b p-2 text-[11px] ${
          isLight ? "border-slate-200" : "border-white/10"
        }`}
      >
        {(
          [
            ["studio", "Studio"],
            ["raiox", "Raio-X"],
            ["graph", "Grafo"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onTabChange(key)}
            className={`rounded-lg py-1.5 font-medium transition ${
              activeTab === key
                ? "bg-accent-purple/20 text-accent-purple"
                : isLight
                  ? "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  : "text-gray-400 hover:bg-white/5 hover:text-gray-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 text-xs">
        {activeTab === "raiox" && (
          <div className="space-y-4">
            {!citation ? (
              <div
                className={`rounded-xl border p-4 text-center ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-500"
                    : "border-white/10 bg-bg-surface text-gray-400"
                }`}
              >
                Clique em qualquer citação <span className="text-accent-blue">[1]</span> ou{" "}
                <span className="text-accent-purple">[Áudio]</span> no chat para inspecionar a fonte literal.
              </div>
            ) : (
              <>
                <div>
                  <div className="inline-flex items-center gap-1 rounded-md bg-accent-blue/15 px-2 py-0.5 text-[11px] font-medium text-accent-blue">
                    <FileText className="h-3 w-3" />
                    Fonte [{citation.index}]
                  </div>
                  <h3 className={`mt-2 text-sm font-semibold ${isLight ? "text-slate-900" : "text-white"}`}>
                    {citation.title}
                  </h3>
                  <p className={`mt-0.5 text-[11px] ${isLight ? "text-slate-500" : "text-gray-400"}`}>
                    {citation.folder_name} • {citation.citation_label}
                    {citation.doc_year ? ` • ${citation.doc_year}` : ""}
                  </p>
                </div>

                {citation.has_r2_media && token && (
                  <AudioPlayer
                    token={token}
                    documentId={citation.document_id}
                    startSecond={citation.start_second}
                    impersonateLevel={impersonateLevel}
                    theme={theme}
                  />
                )}

                <div
                  className={`rounded-xl border p-3 leading-relaxed ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800"
                      : "border-white/10 bg-bg-surface text-gray-200"
                  }`}
                >
                  <div
                    className={`mb-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                      isLight ? "text-slate-500" : "text-gray-400"
                    }`}
                  >
                    Trecho Literal Indexado
                  </div>
                  {citation.snippet}
                </div>

                {citation.drive_web_url && (
                  <a
                    href={citation.drive_web_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-accent-blue hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir original no Google Drive
                  </a>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "studio" && (
          <div className="flex h-full flex-col space-y-4">
            <div>
              <div
                className={`mb-2 text-[11px] font-semibold uppercase tracking-wider ${
                  isLight ? "text-slate-500" : "text-gray-400"
                }`}
              >
                Gerar Artefato (estilo NotebookLM)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    onGenerateArtifact(
                      "Crie um Guia de Estudo estruturado com conceitos-chave e perguntas de revisão sobre os temas das fontes selecionadas."
                    )
                  }
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800 hover:border-accent-blue/50"
                      : "border-white/10 bg-bg-surface text-gray-200 hover:border-accent-blue/50"
                  }`}
                >
                  <BookMarked className="h-4 w-4 shrink-0 text-accent-blue" />
                  <span>Guia de Estudo</span>
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    onGenerateArtifact(
                      "Liste as Perguntas Frequentes (FAQ) com respostas objetivas baseadas estritamente nas fontes."
                    )
                  }
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800 hover:border-accent-purple/50"
                      : "border-white/10 bg-bg-surface text-gray-200 hover:border-accent-purple/50"
                  }`}
                >
                  <HelpCircle className="h-4 w-4 shrink-0 text-accent-purple" />
                  <span>FAQ Doutrinário</span>
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    onGenerateArtifact(
                      "Monte uma Linha do Tempo cronológica destacando evoluções ou diferenças entre anos dos documentos."
                    )
                  }
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800 hover:border-amber-400/50"
                      : "border-white/10 bg-bg-surface text-gray-200 hover:border-amber-400/50"
                  }`}
                >
                  <Clock className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>Linha do Tempo</span>
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    onGenerateArtifact(
                      "Estruture um Roteiro de Aula em tópicos com citações literais das fontes."
                    )
                  }
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800 hover:border-emerald-400/50"
                      : "border-white/10 bg-bg-surface text-gray-200 hover:border-emerald-400/50"
                  }`}
                >
                  <ListChecks className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>Roteiro de Aula</span>
                </button>
              </div>
            </div>

            <div className="flex flex-1 flex-col space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={`inline-flex rounded-lg border p-0.5 text-[10px] font-medium ${
                    isLight ? "border-slate-200 bg-slate-100" : "border-white/10 bg-bg-primary"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setCanvasMode("preview")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                      canvasMode === "preview"
                        ? isLight
                          ? "bg-white text-slate-900 shadow-xs"
                          : "bg-bg-surface text-white"
                        : isLight
                          ? "text-slate-500"
                          : "text-gray-400"
                    }`}
                  >
                    <Eye className="h-3 w-3" />
                    Visualizar
                  </button>
                  <button
                    type="button"
                    onClick={() => setCanvasMode("edit")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                      canvasMode === "edit"
                        ? isLight
                          ? "bg-white text-slate-900 shadow-xs"
                          : "bg-bg-surface text-white"
                        : isLight
                          ? "text-slate-500"
                          : "text-gray-400"
                    }`}
                  >
                    <Edit3 className="h-3 w-3" />
                    Editar
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!localMd.trim()}
                    onClick={handleDownloadMd}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] disabled:opacity-40 ${
                      isLight
                        ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        : "border-white/10 bg-bg-surface text-gray-200 hover:bg-white/10"
                    }`}
                  >
                    <Download className="h-3 w-3" />
                    .md
                  </button>
                  <button
                    type="button"
                    disabled={!localMd.trim()}
                    onClick={() => {
                      setCanvasMode("preview");
                      setTimeout(() => window.print(), 80);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] disabled:opacity-40 ${
                      isLight
                        ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        : "border-white/10 bg-bg-surface text-gray-200 hover:bg-white/10"
                    }`}
                  >
                    <Printer className="h-3 w-3" />
                    .pdf
                  </button>
                </div>
              </div>

              {canvasMode === "edit" ? (
                <textarea
                  value={localMd}
                  onChange={(e) => {
                    setLocalMd(e.target.value);
                    onCanvasChange(e.target.value);
                  }}
                  placeholder="Clique em 'Abrir no Studio' em qualquer resposta do chat ou gere um artefato acima para editar e exportar..."
                  className={`min-h-[260px] flex-1 resize-none rounded-xl border p-3 font-mono text-[11px] leading-relaxed focus:border-accent-blue focus:outline-none ${
                    isLight
                      ? "border-slate-200 bg-slate-50 text-slate-800 placeholder-slate-400"
                      : "border-white/10 bg-bg-primary text-gray-200 placeholder-gray-500"
                  }`}
                />
              ) : (
                <div
                  className={`studio-print-area min-h-[260px] flex-1 overflow-y-auto rounded-xl border p-3.5 ${
                    isLight
                      ? "border-slate-200 bg-slate-50/70 text-slate-800"
                      : "border-white/10 bg-bg-primary text-gray-200"
                  }`}
                >
                  {localMd.trim() ? (
                    <RichMarkdown
                      content={localMd}
                      theme={theme}
                      onSelectCitation={onSelectCitation}
                    />
                  ) : (
                    <p className={`text-[11px] ${isLight ? "text-slate-400" : "text-gray-500"}`}>
                      Clique em <strong>Abrir no Studio</strong> em qualquer resposta do chat ou gere um artefato acima para visualizar em formato editorial e exportar em <code>.md</code> ou <code>.pdf</code>.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "graph" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className={`font-medium ${isLight ? "text-slate-800" : "text-gray-200"}`}>
                Conexões do Acervo
              </span>
              <Link
                href="/graph"
                className="inline-flex items-center gap-1 text-accent-purple hover:underline"
              >
                <Network className="h-3.5 w-3.5" />
                Expandir Grafo
              </Link>
            </div>
            <KnowledgeGraphCanvas
              nodes={graphData.nodes}
              edges={graphData.edges}
              selectedNodeId={null}
              theme={theme}
              onSelectNode={() => null}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
