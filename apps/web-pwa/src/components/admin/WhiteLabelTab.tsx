"use client";

import { useEffect, useState } from "react";
import { Palette, Save, Shield } from "lucide-react";
import { API_BASE, apiFetch, fetchPublicBranding } from "@/lib/api";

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
    const res = await apiFetch(
      `${API_BASE}/v1/admin/settings/white-label`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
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
      },
      token
    );
    if (res.ok) setSaved(true);
  };

  return (
    <form onSubmit={handleSave} className="space-y-5 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-accent-blue" />
            <h3 className="text-sm font-semibold text-white">Identidade Visual</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-gray-400">Nome do App</label>
              <input
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-gray-400">Subtítulo</label>
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-gray-400">Cor Primária</label>
              <input
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-gray-400">Cor de Destaque</label>
              <input
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
              />
            </div>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-white/10 bg-bg-secondary p-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-accent-purple" />
            <h3 className="text-sm font-semibold text-white">Política de Ingresso &amp; LGPD</h3>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-gray-400">Política de Ingresso</label>
            <select
              value={entryMode}
              onChange={(e) => setEntryMode(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-white"
            >
              <option value="base_plus_approval">Base Geral + Aprovação para Elevação</option>
              <option value="whitelist_only">Somente Whitelist Prévia</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-gray-400">Aviso LGPD (Tela de Login)</label>
            <textarea
              rows={3}
              value={lgpdNotice}
              onChange={(e) => setLgpdNotice(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-bg-primary p-3 text-white"
            />
          </div>
        </section>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent-blue px-4 py-2.5 font-medium text-white transition hover:opacity-90"
        >
          <Save className="h-3.5 w-3.5" />
          Salvar Configurações
        </button>
        {saved && <span className="text-emerald-300">Configurações atualizadas ao vivo.</span>}
      </div>
    </form>
  );
}
