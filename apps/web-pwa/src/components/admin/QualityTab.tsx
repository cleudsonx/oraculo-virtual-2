"use client";

import { useCallback, useEffect, useState } from "react";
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
    <div className="space-y-6 text-xs">
      <form
        onSubmit={handlePinCache}
        className="space-y-2 rounded-2xl border border-white/10 bg-bg-secondary p-4"
      >
        <h3 className="text-sm font-semibold text-white">Fixar Resposta Gabarito no Cache Semântico</h3>
        <input
          required
          value={pinQ}
          onChange={(e) => setPinQ(e.target.value)}
          placeholder="Pergunta canônica"
          className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        />
        <textarea
          required
          rows={3}
          value={pinAns}
          onChange={(e) => setPinAns(e.target.value)}
          placeholder="Resposta oficial corrigida (Markdown)"
          className="w-full rounded-lg border border-white/10 bg-bg-primary p-3 text-white"
        />
        <div className="flex items-center gap-2">
          <select
            value={pinLevel}
            onChange={(e) => setPinLevel(Number(e.target.value))}
            className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          >
            <option value={10}>Nível 10 (Geral)</option>
            <option value={20}>Nível 20 (Estudante)</option>
            <option value={30}>Nível 30 (Coordenação)</option>
            <option value={100}>Nível 100 (Admin)</option>
          </select>
          <button type="submit" className="rounded-lg bg-accent-blue px-4 py-2 text-white">
            Fixar resposta no Cache Semântico
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <h3 className="mb-2 text-sm font-semibold text-white">Sinalizações de Imprecisão ({flags.length})</h3>
        {flags.map((f) => (
          <div key={f.id} className="mb-1.5 flex justify-between rounded-lg bg-bg-surface p-2.5">
            <span className="text-gray-200">{f.reason}</span>
            <span className="text-gray-400">{f.status}</span>
          </div>
        ))}
      </section>

      <form
        onSubmit={handleCreateGlossary}
        className="space-y-2 rounded-2xl border border-white/10 bg-bg-secondary p-4"
      >
        <h3 className="text-sm font-semibold text-white">Glossário Oficial ({glossary.length})</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            required
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Termo canônico"
            className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
          <input
            value={variants}
            onChange={(e) => setVariants(e.target.value)}
            placeholder="Sinônimos separados por vírgula"
            className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
        </div>
        <textarea
          required
          rows={2}
          value={definition}
          onChange={(e) => setDefinition(e.target.value)}
          placeholder="Definição oficial"
          className="w-full rounded-lg border border-white/10 bg-bg-primary p-2 text-white"
        />
        <button type="submit" className="rounded-lg bg-accent-purple px-4 py-2 text-white">
          Adicionar Termo
        </button>
      </form>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Suite de Regressão ({regressions.length})</h3>
          <button
            type="button"
            onClick={handleRunRegression}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-white"
          >
            Executar Regressão (R$ 0)
          </button>
        </div>
        {regressions.map((r) => (
          <div key={r.id} className="mb-1.5 flex justify-between rounded-lg bg-bg-surface p-2.5">
            <span className="text-gray-200">{r.question}</span>
            <span className="text-gray-400">
              {r.last_verdict ?? "pendente"} ({r.last_score ?? "-"}%)
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
