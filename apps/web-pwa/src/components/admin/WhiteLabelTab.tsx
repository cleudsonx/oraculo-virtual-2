"use client";

import { useEffect, useState } from "react";
import { API_BASE, fetchPublicBranding } from "@/lib/api";

export function WhiteLabelTab({ token }: { token: string }) {
  const [appName, setAppName] = useState("Acervo Vivo IA");
  const [subtitle, setSubtitle] = useState("Inteligência Doutrinária");
  const [primaryColor, setPrimaryColor] = useState("#4f8cff");
  const [accentColor, setAccentColor] = useState("#a855f7");
  const [lgpdNotice, setLgpdNotice] = useState("");
  const [entryMode, setEntryMode] = useState("base_plus_approval");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchPublicBranding()
      .then((b) => {
        setAppName(b.white_label.app_name);
        setSubtitle(b.white_label.subtitle);
        setPrimaryColor(b.white_label.primary_color);
        setAccentColor(b.white_label.accent_color);
        setLgpdNotice(b.white_label.lgpd_notice);
        setEntryMode(b.entry_policy.mode);
      })
      .catch(() => null);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const res = await fetch(`${API_BASE}/v1/admin/settings/white-label`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        white_label: {
          app_name: appName,
          subtitle,
          primary_color: primaryColor,
          accent_color: accentColor,
          lgpd_notice: lgpdNotice,
        },
        entry_policy: {
          mode: entryMode,
          default_role_slug: "geral",
        },
      }),
    });
    if (res.ok) setSaved(true);
  };

  return (
    <form
      onSubmit={handleSave}
      className="space-y-4 rounded-2xl border border-white/10 bg-bg-secondary p-4 text-xs"
    >
      <h3 className="text-sm font-semibold text-white">White-Label &amp; Política de Ingresso</h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-gray-400">Nome do App</label>
          <input
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-gray-400">Subtítulo</label>
          <input
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-gray-400">Cor Primária</label>
          <input
            value={primaryColor}
            onChange={(e) => setPrimaryColor(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-gray-400">Cor de Destaque</label>
          <input
            value={accentColor}
            onChange={(e) => setAccentColor(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-gray-400">Aviso LGPD (Tela de Login)</label>
        <textarea
          rows={3}
          value={lgpdNotice}
          onChange={(e) => setLgpdNotice(e.target.value)}
          className="w-full rounded-lg border border-white/10 bg-bg-primary p-3 text-white"
        />
      </div>

      <div>
        <label className="mb-1 block text-gray-400">Política de Ingresso</label>
        <select
          value={entryMode}
          onChange={(e) => setEntryMode(e.target.value)}
          className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        >
          <option value="base_plus_approval">Base Geral + Aprovação para Elevação</option>
          <option value="whitelist_only">Somente Whitelist Prévia</option>
        </select>
      </div>

      <div className="flex items-center gap-3">
        <button type="submit" className="rounded-lg bg-accent-blue px-4 py-2 font-medium text-white">
          Salvar Configurações
        </button>
        {saved && <span className="text-emerald-300">Configurações atualizadas ao vivo.</span>}
      </div>
    </form>
  );
}
