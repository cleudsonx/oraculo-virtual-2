"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";

interface RoleCap {
  slug: string;
  label: string;
  daily_extractive_cap: number;
  daily_workers_ai_cap: number;
}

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
    <div className="space-y-6 text-xs">
      <section className="grid gap-3 sm:grid-cols-4">
        {["extractive", "semantic_cache", "webgpu_local", "workers_ai"].map((k) => (
          <div key={k} className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
            <div className="text-gray-400">{k}</div>
            <div className="mt-1 text-xl font-semibold text-white">{engineCounts[k] ?? 0}</div>
          </div>
        ))}
      </section>

      <section className="space-y-2 rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <h3 className="text-sm font-semibold text-white">Política de Síntese</h3>
        {(
          [
            ["prefer_webgpu", "Preferir WebGPU local no navegador"],
            ["enable_workers_ai_fallback", "Permitir fallback Cloudflare Workers AI"],
            ["semantic_cache_enabled", "Ativar Cache Semântico (PostgreSQL)"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-gray-300">
            <input
              type="checkbox"
              checked={policy[key]}
              onChange={(e) => handleSavePolicy({ ...policy, [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </section>

      <section className="space-y-2 rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <h3 className="text-sm font-semibold text-white">Limites Diários por Perfil</h3>
        {roles.map((r, idx) => (
          <div
            key={r.slug}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-bg-surface p-3"
          >
            <span className="font-medium text-white">{r.label}</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={r.daily_extractive_cap}
                onChange={(e) => {
                  const copy = [...roles];
                  copy[idx] = { ...r, daily_extractive_cap: Number(e.target.value) };
                  setRoles(copy);
                }}
                className="w-24 rounded border border-white/10 bg-bg-primary px-2 py-1 text-white"
              />
              <input
                type="number"
                value={r.daily_workers_ai_cap}
                onChange={(e) => {
                  const copy = [...roles];
                  copy[idx] = { ...r, daily_workers_ai_cap: Number(e.target.value) };
                  setRoles(copy);
                }}
                className="w-24 rounded border border-white/10 bg-bg-primary px-2 py-1 text-white"
              />
              <button
                type="button"
                onClick={() => handleSaveCap(r)}
                className="rounded-lg bg-accent-blue px-3 py-1 text-white"
              >
                Salvar
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
