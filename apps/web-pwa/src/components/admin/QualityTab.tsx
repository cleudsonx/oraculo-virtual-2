"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Flag, Pin, Play } from "lucide-react";
import { API_BASE } from "@/lib/api";

interface FlagRow {
  id: string;
  reason: string;
  status: string;
}

interface GlossaryRow {
  id: number;
  canonical_term: string;
  variants: string[];
  definition: string;
}

interface RegressionRow {
  id: number;
  question: string;
  last_score: number | null;
  last_verdict: string | null;
}

export function QualityTab({ token }: { token: string }) {
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [glossary, setGlossary] = useState<GlossaryRow[]>([]);
  const [regressions, setRegressions] = useState<RegressionRow[]>([]);

  const [pinQ, setPinQ] = useState("");
  const [pinAns, setPinAns] = useState("");
  const [pinLevel, setPinLevel] = useState(10);

  const [term, setTerm] = useState("");
  const [variants, setVariants] = useState("");
  const [definition, setDefinition] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`${API_BASE}/v1/admin/quality`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setFlags(data.flags ?? []);
      setGlossary(data.glossary ?? []);
      setRegressions(data.regression_tests ?? []);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const handlePinCache = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/v1/admin/semantic-cache/pin`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        effective_level: pinLevel,
        rigor_mode: "canonical",
        question_text: pinQ,
        answer_markdown: pinAns,
      }),
    });
    if (res.ok) {
      setPinQ("");
      setPinAns("");
      load();
    }
  };

  const handleCreateGlossary = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/v1/admin/glossary`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        canonical_term: term,
        variants: variants.split(",").map((v) => v.trim()).filter(Boolean),
        definition,
      }),
    });
    if (res.ok) {
      setTerm("");
      setVariants("");
      setDefinition("");
      load();
    }
  };

  const handleRunRegression = async () => {
    await fetch(`${API_BASE}/v1/admin/regression/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    load();
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={handlePinCache}
          className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
        >
          <div className="flex items-center gap-2">
            <Pin className="h-4 w-4 text-accent-blue" />
            <h3 className="text-sm font-semibold text-white">Fixar Gabarito no Cache Semântico</h3>
          </div>
          <input
            required
            value={pinQ}
            onChange={(e) => setPinQ(e.target.value)}
            placeholder="Pergunta canônica"
            className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
          <textarea
            required
            rows={3}
            value={pinAns}
            onChange={(e) => setPinAns(e.target.value)}
            placeholder="Resposta oficial corrigida (Markdown)"
            className="w-full rounded-xl border border-white/10 bg-bg-primary p-3 text-white"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={pinLevel}
              onChange={(e) => setPinLevel(Number(e.target.value))}
              className="rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
            >
              <option value={10}>Nível 10 (Geral)</option>
              <option value={20}>Nível 20 (Estudante)</option>
              <option value={30}>Nível 30 (Coordenação)</option>
              <option value={100}>Nível 100 (Admin)</option>
            </select>
            <button type="submit" className="rounded-xl bg-accent-blue px-4 py-2 font-medium text-white">
              Fixar Resposta
            </button>
          </div>
        </form>

        <form
          onSubmit={handleCreateGlossary}
          className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-accent-purple" />
            <h3 className="text-sm font-semibold text-white">Glossário Oficial ({glossary.length})</h3>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              required
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Termo canônico"
              className="rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
            />
            <input
              value={variants}
              onChange={(e) => setVariants(e.target.value)}
              placeholder="Sinônimos separados por vírgula"
              className="rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
            />
          </div>
          <textarea
            required
            rows={3}
            value={definition}
            onChange={(e) => setDefinition(e.target.value)}
            placeholder="Definição oficial"
            className="w-full rounded-xl border border-white/10 bg-bg-primary p-3 text-white"
          />
          <button type="submit" className="rounded-xl bg-accent-purple px-4 py-2 font-medium text-white">
            Adicionar Termo
          </button>
        </form>
      </div>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="mb-3 flex items-center gap-2">
          <Flag className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-white">Sinalizações de Imprecisão ({flags.length})</h3>
        </div>
        {flags.length === 0 ? (
          <p className="text-gray-500">Nenhuma sinalização registrada.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {flags.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-bg-surface p-3"
              >
                <span className="text-gray-200">{f.reason}</span>
                <span className="rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                  {f.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Suite de Regressão ({regressions.length})</h3>
          <button
            type="button"
            onClick={handleRunRegression}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 font-medium text-white hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5" />
            Executar Regressão (R$ 0)
          </button>
        </div>
        {regressions.length === 0 ? (
          <p className="text-gray-500">Nenhum teste de regressão cadastrado.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {regressions.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-bg-surface p-3"
              >
                <span className="text-gray-200">{r.question}</span>
                <span className="shrink-0 rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                  {r.last_verdict ?? "pendente"} ({r.last_score ?? "-"}%)
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
