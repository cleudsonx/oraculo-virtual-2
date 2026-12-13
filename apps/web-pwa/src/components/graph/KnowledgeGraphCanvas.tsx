"use client";

import { useMemo } from "react";
import type { GraphEdge, GraphNode } from "@/lib/types";

export function KnowledgeGraphCanvas({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: string | null;
  onSelectNode: (node: GraphNode) => void;
}) {
  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const total = Math.max(1, nodes.length);
    const cx = 360;
    const cy = 240;
    const radius = Math.min(180, 60 + total * 12);

    nodes.forEach((n, idx) => {
      const angle = (2 * Math.PI * idx) / total;
      map.set(n.id, {
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      });
    });
    return map;
  }, [nodes]);

  if (nodes.length === 0) {
    return (
      <div className="flex h-96 items-center justify-center rounded-2xl border border-white/10 bg-bg-secondary text-xs text-gray-400">
        Nenhum conceito disponível no grafo para o seu nível de acesso.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-bg-secondary">
      <svg viewBox="0 0 720 480" className="h-[440px] w-full">
        {edges.map((e, i) => {
          const p1 = positions.get(e.source);
          const p2 = positions.get(e.target);
          if (!p1 || !p2) return null;
          return (
            <line
              key={`${e.source}-${e.target}-${i}`}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="rgba(168, 85, 247, 0.35)"
              strokeWidth={Math.min(4, 1 + e.weight * 0.5)}
            />
          );
        })}

        {nodes.map((node) => {
          const pos = positions.get(node.id);
          if (!pos) return null;
          const isSelected = node.id === selectedNodeId;
          return (
            <g
              key={node.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectNode(node)}
              className="cursor-pointer"
            >
              <circle
                r={isSelected ? 22 : 16}
                fill={isSelected ? "#4f8cff" : "#1c202b"}
                stroke={isSelected ? "#ffffff" : "#4f8cff"}
                strokeWidth={2}
              />
              <text
                y={30}
                textAnchor="middle"
                fill="#e5e7eb"
                fontSize="11"
                fontWeight={isSelected ? "600" : "400"}
              >
                {node.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
