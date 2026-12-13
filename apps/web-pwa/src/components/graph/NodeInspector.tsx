"use client";

import type { GraphEdge, GraphNode } from "@/lib/types";

export function NodeInspector({
  node,
  edges,
  allNodes,
}: {
  node: GraphNode | null;
  edges: GraphEdge[];
  allNodes: GraphNode[];
}) {
  if (!node) {
    return (
      <div className="rounded-2xl border border-white/10 bg-bg-secondary p-4 text-xs text-gray-400">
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
    <div className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4 text-sm">
      <div>
        <span className="rounded-md bg-accent-blue/15 px-2 py-0.5 text-[11px] text-accent-blue">
          {node.category}
        </span>
        <h3 className="mt-1.5 font-semibold text-white">{node.name}</h3>
        {node.summary && <p className="mt-1 text-xs text-gray-300">{node.summary}</p>}
      </div>

      <div className="border-t border-white/10 pt-2">
        <div className="mb-1.5 text-xs font-medium text-gray-400">
          Co-ocorrências ({related.length})
        </div>
        {related.length === 0 ? (
          <p className="text-xs text-gray-500">Sem conexões registradas neste nível.</p>
        ) : (
          <ul className="space-y-1 text-xs text-gray-300">
            {related.map((r, i) => (
              <li key={i} className="flex justify-between">
                <span>{r.name}</span>
                <span className="text-gray-500">peso {r.weight}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
