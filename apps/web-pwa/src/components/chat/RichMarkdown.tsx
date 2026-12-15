"use client";

import React, { useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BarChart3, Download } from "lucide-react";
import type { CitationItem } from "@/lib/types";

interface ChartDatum {
  label: string;
  value: number;
}

interface ParsedChart {
  title?: string;
  unit?: string;
  data: ChartDatum[];
}

function InlineCitationBadge({
  part,
  cit,
  isLight,
  onSelectCitation,
}: {
  part: string;
  cit: CitationItem;
  isLight?: boolean;
  onSelectCitation: (c: CitationItem) => void;
}) {
  return (
    <span className="group relative mx-0.5 inline-block align-baseline">
      <button
        type="button"
        onClick={() => onSelectCitation(cit)}
        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
          isLight
            ? "bg-blue-100/90 text-blue-700 hover:bg-blue-200"
            : "bg-accent-blue/20 text-accent-blue hover:bg-accent-blue/35"
        }`}
      >
        {part}
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-64 -translate-x-1/2 rounded-xl border p-2.5 text-left opacity-0 shadow-xl transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 ${
          isLight
            ? "border-slate-200 bg-white text-slate-800"
            : "border-white/15 bg-[#1a1d24] text-gray-100"
        }`}
      >
        <span className="block truncate text-[11px] font-semibold">
          {cit.title}
        </span>
        <span
          className={`mt-0.5 block truncate text-[10px] ${
            isLight ? "text-slate-500" : "text-gray-400"
          }`}
        >
          {cit.folder_name} • {cit.citation_label}
          {cit.doc_year ? ` • ${cit.doc_year}` : ""}
        </span>
        <span
          className={`mt-1.5 line-clamp-3 block text-[11px] leading-snug ${
            isLight ? "text-slate-600" : "text-gray-300"
          }`}
        >
          {cit.snippet}
        </span>
        <span className="mt-1.5 block text-[10px] font-medium text-accent-blue">
          Clique para abrir no Raio-X →
        </span>
      </span>
    </span>
  );
}

function renderWithCitations(
  node: React.ReactNode,
  citations: CitationItem[],
  onSelectCitation?: (c: CitationItem) => void,
  isLight?: boolean
): React.ReactNode {
  if (typeof node === "string") {
    const parts = node.split(/(\[\d+\])/g);
    if (parts.length === 1) return node;
    return parts.map((part, idx) => {
      const match = /^\[(\d+)\]$/.exec(part);
      if (!match) return part;
      const num = Number(match[1]);
      const cit = citations[num - 1];
      if (!cit || !onSelectCitation) {
        return (
          <span
            key={`cs-${idx}`}
            className={`mx-0.5 inline-flex items-center rounded px-1 py-0.5 text-[10px] font-semibold ${
              isLight ? "bg-blue-50 text-blue-700" : "bg-accent-blue/15 text-accent-blue"
            }`}
          >
            {part}
          </span>
        );
      }
      return (
        <InlineCitationBadge
          key={`cb-${idx}`}
          part={part}
          cit={cit}
          isLight={isLight}
          onSelectCitation={onSelectCitation}
        />
      );
    });
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>
        {renderWithCitations(child, citations, onSelectCitation, isLight)}
      </React.Fragment>
    ));
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node) && node.props?.children) {
    return React.cloneElement(node, {
      ...node.props,
      children: renderWithCitations(node.props.children, citations, onSelectCitation, isLight),
    });
  }
  return node;
}

function TableWithExport({
  children,
  isLight,
}: {
  children: React.ReactNode;
  isLight: boolean;
}) {
  const tableRef = useRef<HTMLTableElement | null>(null);

  const handleExportCsv = () => {
    const tbl = tableRef.current;
    if (!tbl) return;
    const rows = Array.from(tbl.querySelectorAll("tr"));
    const csvLines = rows.map((tr) => {
      const cells = Array.from(tr.querySelectorAll("th, td")).map((cell) => {
        const text = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
        return `"${text.replace(/"/g, '""')}"`;
      });
      return cells.join(",");
    });
    const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `oraculo-tabela-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`my-4 overflow-hidden rounded-2xl border ${
        isLight
          ? "border-slate-200 bg-white shadow-sm"
          : "border-white/10 bg-[#14171f]"
      }`}
    >
      <div
        className={`flex items-center justify-between border-b px-3.5 py-2 text-[11px] ${
          isLight
            ? "border-slate-100 bg-slate-50 text-slate-600"
            : "border-white/10 bg-white/[0.03] text-gray-400"
        }`}
      >
        <span className="font-medium">Tabela estruturada</span>
        <button
          type="button"
          onClick={handleExportCsv}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
            isLight
              ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              : "border-white/10 bg-white/5 text-gray-200 hover:bg-white/10"
          }`}
        >
          <Download className="h-3 w-3" />
          Exportar CSV
        </button>
      </div>
      <div className="overflow-x-auto">
        <table ref={tableRef} className="w-full border-collapse text-left text-xs">
          {children}
        </table>
      </div>
    </div>
  );
}

function ChartCard({ raw, isLight }: { raw: string; isLight: boolean }) {
  let parsed: ParsedChart | null = null;
  try {
    const obj = JSON.parse(raw);
    if (obj && Array.isArray(obj.data) && obj.data.length > 0) {
      const valid = obj.data
        .filter((d: unknown): d is ChartDatum => {
          if (!d || typeof d !== "object") return false;
          const rec = d as Record<string, unknown>;
          return typeof rec.label === "string" && typeof rec.value === "number" && Number.isFinite(rec.value);
        })
        .slice(0, 15);
      if (valid.length > 0) {
        parsed = {
          title: typeof obj.title === "string" ? obj.title : undefined,
          unit: typeof obj.unit === "string" ? obj.unit : undefined,
          data: valid,
        };
      }
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    return (
      <div
        className={`my-3 inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
          isLight
            ? "border-slate-200 bg-slate-50 text-slate-500"
            : "border-white/10 bg-white/5 text-gray-400"
        }`}
      >
        <BarChart3 className="h-3.5 w-3.5 animate-pulse text-accent-blue" />
        Montando gráfico a partir das fontes...
      </div>
    );
  }

  const maxVal = Math.max(...parsed.data.map((d) => d.value), 1);
  const svgHeight = parsed.data.length * 32 + 12;

  return (
    <div
      className={`my-4 rounded-2xl border p-4 ${
        isLight ? "border-slate-200 bg-white shadow-sm" : "border-white/10 bg-[#14171f]"
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-accent-blue" />
          <span className={`text-xs font-semibold ${isLight ? "text-slate-900" : "text-white"}`}>
            {parsed.title ?? "Distribuição Quantitativa (Fontes)"}
          </span>
        </div>
        {parsed.unit && (
          <span className={`text-[10px] ${isLight ? "text-slate-500" : "text-gray-400"}`}>
            {parsed.unit}
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 560 ${svgHeight}`}
        className="w-full overflow-visible"
        role="img"
        aria-label={parsed.title ?? "Gráfico de barras"}
      >
        {parsed.data.map((item, idx) => {
          const y = idx * 32 + 6;
          const barMaxW = 310;
          const w = Math.max(6, Math.round((item.value / maxVal) * barMaxW));
          const shortLabel = item.label.length > 26 ? `${item.label.slice(0, 24)}…` : item.label;
          return (
            <g key={`${item.label}-${idx}`} transform={`translate(0, ${y})`}>
              <text
                x={0}
                y={15}
                fontSize="11"
                fill={isLight ? "#334155" : "#cbd5e1"}
              >
                {shortLabel}
              </text>
              <rect
                x={190}
                y={3}
                width={barMaxW}
                height={18}
                rx={6}
                fill={isLight ? "#f1f5f9" : "rgba(255,255,255,0.06)"}
              />
              <rect
                x={190}
                y={3}
                width={w}
                height={18}
                rx={6}
                fill="url(#oraculoBarGrad)"
              />
              <text
                x={508}
                y={16}
                fontSize="11"
                fontWeight="600"
                fill={isLight ? "#0f172a" : "#f8fafc"}
              >
                {item.value.toLocaleString("pt-BR")}
              </text>
            </g>
          );
        })}
        <defs>
          <linearGradient id="oraculoBarGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#4f8cff" />
            <stop offset="100%" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}

export function RichMarkdown({
  content,
  theme = "dark",
  citations = [],
  onSelectCitation,
}: {
  content: string;
  theme?: "dark" | "light";
  citations?: CitationItem[];
  onSelectCitation?: (c: CitationItem) => void;
}) {
  const isLight = theme === "light";

  return (
    <div className="space-y-1 text-sm leading-7">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1
              className={`mt-4 mb-2 text-lg font-bold tracking-tight ${
                isLight ? "text-slate-900" : "text-white"
              }`}
            >
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2
              className={`mt-5 mb-2 border-b pb-1 text-base font-semibold tracking-tight ${
                isLight ? "border-slate-200 text-slate-900" : "border-white/10 text-white"
              }`}
            >
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3
              className={`mt-4 mb-1.5 text-sm font-semibold ${
                isLight ? "text-slate-800" : "text-blue-200"
              }`}
            >
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="my-2.5 leading-7">
              {renderWithCitations(children, citations, onSelectCitation, isLight)}
            </p>
          ),
          ul: ({ children }) => <ul className="my-2.5 list-disc space-y-1.5 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="my-2.5 list-decimal space-y-1.5 pl-5">{children}</ol>,
          li: ({ children }) => (
            <li className="leading-6">
              {renderWithCitations(children, citations, onSelectCitation, isLight)}
            </li>
          ),
          strong: ({ children }) => (
            <strong className={`font-semibold ${isLight ? "text-slate-950" : "text-white"}`}>
              {children}
            </strong>
          ),
          blockquote: ({ children }) => (
            <blockquote
              className={`my-3 rounded-r-xl border-l-4 border-accent-blue px-4 py-2.5 italic ${
                isLight ? "bg-blue-50/70 text-slate-700" : "bg-accent-blue/10 text-gray-200"
              }`}
            >
              {children}
            </blockquote>
          ),
          hr: () => (
            <hr className={`my-4 ${isLight ? "border-slate-200" : "border-white/10"}`} />
          ),
          table: ({ children }) => <TableWithExport isLight={isLight}>{children}</TableWithExport>,
          thead: ({ children }) => (
            <thead
              className={
                isLight ? "bg-slate-100/80 text-slate-700" : "bg-white/[0.06] text-gray-200"
              }
            >
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody
              className={
                isLight ? "divide-y divide-slate-100" : "divide-y divide-white/5"
              }
            >
              {children}
            </tbody>
          ),
          tr: ({ children }) => (
            <tr
              className={
                isLight ? "even:bg-slate-50/60" : "even:bg-white/[0.02]"
              }
            >
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">{children}</th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2 align-top leading-5">
              {renderWithCitations(children, citations, onSelectCitation, isLight)}
            </td>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const rawText = String(children ?? "").replace(/\n$/, "");
            const isBlock = Boolean(className) || rawText.includes("\n");
            if (className?.includes("language-chart")) {
              return <ChartCard raw={rawText} isLight={isLight} />;
            }
            if (!isBlock) {
              return (
                <code
                  className={`rounded px-1.5 py-0.5 text-xs font-mono ${
                    isLight ? "bg-slate-100 text-slate-800" : "bg-white/10 text-blue-200"
                  }`}
                >
                  {children}
                </code>
              );
            }
            return (
              <pre
                className={`my-3 overflow-x-auto rounded-xl border p-3 text-xs font-mono leading-5 ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-800"
                    : "border-white/10 bg-[#0d0f14] text-gray-200"
                }`}
              >
                <code>{rawText}</code>
              </pre>
            );
          },
          img: ({ src, alt }) => (
            <figure className="my-3">
              <img
                src={src}
                alt={alt ?? "Imagem da fonte"}
                className={`max-h-96 rounded-xl border object-contain ${
                  isLight ? "border-slate-200" : "border-white/10"
                }`}
              />
              {alt && (
                <figcaption
                  className={`mt-1 text-[11px] ${
                    isLight ? "text-slate-500" : "text-gray-400"
                  }`}
                >
                  {alt}
                </figcaption>
              )}
            </figure>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
