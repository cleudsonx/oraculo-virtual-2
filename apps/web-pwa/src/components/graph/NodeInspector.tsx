"use client";

import { Sparkles } from "lucide-react";
import type { GraphEdge, GraphNode } from "@/lib/types";

export function NodeInspector({
  node,
  edges,
  allNodes,
  theme = "dark",
  onAskConcept,
}: {
  node: GraphNode | null;
  edges: GraphEdge[];
  allNodes: GraphNode[];
  theme?: "dark" | "light";
  onAskConcept?: (node: GraphNode) => void;
}) {
  const isLight = theme === "light";

  if (!node) {
    return (
      <div
        className={`rounded-2xl border p-4 text-xs ${
          isLight
            ? "border-slate-200 bg-white text-slate-500"
            : "border-white/10 bg-bg-secondary text-gray-400"
        }`}
      >
        Clique em um conceito no grafo para inspecionar suas conexões doutrinárias.
      </div>
    );
  }

  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const related = edges
    .filter((e) => e.source === node.id || e.target === node.id)
    .map((e) => {
      const otherId = e.source === node.id ? e.target : e.source;
      return {
        name: nodeMap.get(otherId)?.name ?? otherId,
        weight: e.weight,
      };
    });

  return (
    <div
      className={`space-y-3 rounded-2xl border p-4 text-sm ${
        isLight
          ? "border-slate-200 bg-white text-slate-800 shadow-xs"
          : "border-white/10 bg-bg-secondary text-gray-200"
      }`}
    >
      <div>
        <span className="rounded-md bg-accent-blue/15 px-2 py-0.5 text-[11px] font-medium text-accent-blue">
          {node.category}
        </span>
        <h3 className={`mt-1.5 font-semibold ${isLight ? "text-slate-900" : "text-white"}`}>
          {node.name}
        </h3>
        {node.summary && (
          <p className={`mt-1 text-xs ${isLight ? "text-slate-600" : "text-gray-300"}`}>
            {node.summary}
          </p>
        )}
        {onAskConcept && (
          <button
            type="button"
            onClick={() => onAskConcept(node)}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent-blue px-3 py-2 text-xs font-medium text-white transition hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Consultar este conceito no Chat
          </button>
        )}
      </div>

      <div className={`border-t pt-2 ${isLight ? "border-slate-200" : "border-white/10"}`}>
        <div className={`mb-1.5 text-xs font-medium ${isLight ? "text-slate-500" : "text-gray-400"}`}>
          Co-ocorrências ({related.length})
        </div>
        {related.length === 0 ? (
          <p className={`text-xs ${isLight ? "text-slate-400" : "text-gray-500"}`}>
            Sem conexões registradas neste nível.
          </p>
        ) : (
          <ul className={`space-y-1 text-xs ${isLight ? "text-slate-700" : "text-gray-300"}`}>
            {related.map((r, i) => (
              <li key={i} className="flex justify-between">
                <span>{r.name}</span>
                <span className={isLight ? "text-slate-400" : "text-gray-500"}>peso {r.weight}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
