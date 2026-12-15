"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Network } from "lucide-react";
import { fetchKnowledgeGraph } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import type { GraphNode, KnowledgeGraphData } from "@/lib/types";
import { KnowledgeGraphCanvas } from "@/components/graph/KnowledgeGraphCanvas";
import { NodeInspector } from "@/components/graph/NodeInspector";

export default function GraphPage() {
  const router = useRouter();
  const { token, impersonateLevel } = useAuth();
  const ws = useWorkspace();
  const [data, setData] = useState<KnowledgeGraphData>({ nodes: [], edges: [] });
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isLight = ws.theme === "light";

  useEffect(() => {
    if (!token) return;
    fetchKnowledgeGraph(token, impersonateLevel)
      .then((res) => {
        setData(res);
        setSelected(res.nodes[0] ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar grafo."));
  }, [impersonateLevel, token]);

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex items-center gap-2">
          <Network className="h-5 w-5 text-accent-purple" />
          <h1 className={`text-lg font-semibold ${isLight ? "text-slate-900" : "text-white"}`}>
            Grafo Vivo Determinístico
          </h1>
        </div>

        {error && (
          <div
            className={`rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs ${
              isLight ? "text-red-700" : "text-red-300"
            }`}
          >
            {error}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <KnowledgeGraphCanvas
              nodes={data.nodes}
              edges={data.edges}
              selectedNodeId={selected?.id ?? null}
              theme={ws.theme}
              onSelectNode={setSelected}
            />
          </div>
          <NodeInspector
            node={selected}
            edges={data.edges}
            allNodes={data.nodes}
            theme={ws.theme}
            onAskConcept={(concept) => {
              if (concept.document_ids && concept.document_ids.length > 0) {
                ws.setSelectedSourceIds(concept.document_ids);
              }
              ws.setPendingPrompt(
                `Explique o conceito "${concept.name}" segundo as fontes selecionadas e suas conexões no acervo.`
              );
              router.push("/");
            }}
          />
        </div>
      </div>
    </div>
  );
}
