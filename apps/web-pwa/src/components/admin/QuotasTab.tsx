"use client";

import { useCallback, useEffect, useState } from "react";
import { Cpu, Save, Sliders } from "lucide-react";
import { API_BASE } from "@/lib/api";

interface RoleCap {
  slug: string;
  label: string;
  daily_extractive_cap: number;
  daily_workers_ai_cap: number;
}

const ENGINE_LABELS: Record<string, string> = {
  extractive: "Extrativo (R$ 0)",
  semantic_cache: "Cache Semântico",
  webgpu_local: "WebGPU Local",
  workers_ai: "Workers AI",
};

export function QuotasTab({ token }: { token: string }) {
  const [engineCounts, setEngineCounts] = useState<Record<string, number>>({});
  const [policy, setPolicy] = useState({
    prefer_webgpu: true,
    enable_workers_ai_fallback: true,
    semantic_cache_enabled: true,
  });
  const [roles, setRoles] = useState<RoleCap[]>([]);

  const load = useCallback(async () => {
    const res = await fetch(`${API_BASE}/v1/admin/quotas`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setEngineCounts(data.engine_counts ?? {});
      if (data.synthesis_policy) setPolicy(data.synthesis_policy);
      setRoles(data.roles ?? []);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSavePolicy = async (next: typeof policy) => {
    setPolicy(next);
    await fetch(`${API_BASE}/v1/admin/settings/synthesis-policy`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
  };

  const handleSaveCap = async (role: RoleCap) => {
    await fetch(`${API_BASE}/v1/admin/roles/${role.slug}/caps`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        daily_extractive_cap: role.daily_extractive_cap,
        daily_workers_ai_cap: role.daily_workers_ai_cap,
      }),
    });
    load();
  };

  return (
    <div className="space-y-5 text-xs">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {["extractive", "semantic_cache", "webgpu_local", "workers_ai"].map((k) => (
          <div key={k} className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
            <div className="flex items-center justify-between text-[11px] text-gray-400">
              <span>{ENGINE_LABELS[k] ?? k}</span>
              <Cpu className="h-3.5 w-3.5 text-accent-blue" />
            </div>
            <div className="mt-2 text-2xl font-bold text-white">{engineCounts[k] ?? 0}</div>
          </div>
        ))}
      </section>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-accent-blue" />
          <h3 className="text-sm font-semibold text-white">Política de Síntese</h3>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ["prefer_webgpu", "Preferir WebGPU local no navegador"],
              ["enable_workers_ai_fallback", "Fallback Cloudflare Workers AI"],
              ["semantic_cache_enabled", "Ativar Cache Semântico (PG)"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-bg-primary px-3 py-2.5 text-gray-200 hover:border-white/20"
            >
              <input
                type="checkbox"
                checked={policy[key]}
                onChange={(e) => handleSavePolicy({ ...policy, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-white">Limites Diários por Perfil</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {roles.map((r, idx) => (
            <div
              key={r.slug}
              className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
            >
              <div className="font-semibold text-white">{r.label}</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] text-gray-400">Cap Extrativo/dia</label>
                  <input
                    type="number"
                    value={r.daily_extractive_cap}
                    onChange={(e) => {
                      const copy = [...roles];
                      copy[idx] = { ...r, daily_extractive_cap: Number(e.target.value) };
                      setRoles(copy);
                    }}
                    className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-gray-400">Cap Workers AI/dia</label>
                  <input
                    type="number"
                    value={r.daily_workers_ai_cap}
                    onChange={(e) => {
                      const copy = [...roles];
                      copy[idx] = { ...r, daily_workers_ai_cap: Number(e.target.value) };
                      setRoles(copy);
                    }}
                    className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-1.5 text-white"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSaveCap(r)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent-blue px-3.5 py-1.5 font-medium text-white transition hover:opacity-90"
              >
                <Save className="h-3.5 w-3.5" />
                Salvar Limites
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
