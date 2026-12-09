"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Shield, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { profile, loading, impersonateLevel, setImpersonateLevel, signOut } = useAuth();

  useEffect(() => {
    if (!loading && (!profile || !profile.lgpd_accepted_at)) {
      router.replace("/login");
    }
  }, [loading, profile, router]);

  if (loading || !profile || !profile.lgpd_accepted_at) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-primary text-sm text-gray-400">
        Verificando sessão...
      </div>
    );
  }

  const extractivePct = Math.min(
    100,
    Math.round((profile.quota.extractive_used / Math.max(1, profile.quota.extractive_cap)) * 100)
  );

  return (
    <div className="flex min-h-screen flex-col bg-bg-primary text-gray-100 md:flex-row">
      <aside className="flex w-full flex-col justify-between border-b border-white/10 bg-bg-secondary p-4 md:w-72 md:border-b-0 md:border-r">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-blue/15 text-accent-blue">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Acervo Vivo IA</div>
              <div className="text-[11px] text-gray-400">Modo Canônico + Síntese</div>
            </div>
          </div>

          {/* Selo estático de perfil (sem dropdown para usuários comuns) */}
          <div className="rounded-xl border border-white/10 bg-bg-surface p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">Perfil de Acesso</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-blue/15 px-2.5 py-0.5 text-[11px] font-medium text-accent-blue">
                <Shield className="h-3 w-3" />
                {profile.role.label}
              </span>
            </div>

            {profile.role.is_admin && (
              <div className="mt-3 border-t border-white/10 pt-2">
                <label className="mb-1 block text-[11px] text-gray-400">
                  Visualizar como (Admin)
                </label>
                <select
                  value={impersonateLevel ?? ""}
                  onChange={(e) =>
                    setImpersonateLevel(e.target.value ? Number(e.target.value) : null)
                  }
                  className="w-full rounded-lg border border-white/10 bg-bg-primary px-2 py-1 text-xs text-gray-200"
                >
                  <option value="">Administrador (100)</option>
                  <option value="30">Coordenação (30)</option>
                  <option value="20">Estudante (20)</option>
                  <option value="10">Geral (10)</option>
                </select>
              </div>
            )}
          </div>

          {/* Barra de Cota Diária */}
          <div className="rounded-xl border border-white/10 bg-bg-surface p-3 text-xs">
            <div className="mb-1.5 flex justify-between text-gray-400">
              <span>Consultas Canônicas</span>
              <span>
                {profile.quota.extractive_used}/{profile.quota.extractive_cap}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-accent-blue"
                style={{ width: `${extractivePct}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-gray-400">
              <span>Workers AI Fallback</span>
              <span>
                {profile.quota.workers_ai_used}/{profile.quota.workers_ai_cap}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-gray-400">
          <span className="truncate">{profile.email}</span>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-gray-300 hover:bg-white/5"
            title="Sair"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        {profile.is_impersonating && (
          <div className="border-b border-amber-500/30 bg-amber-500/15 px-4 py-2 text-xs font-medium text-amber-200">
            Modo &ldquo;Visualizar como&rdquo; ativo — simulando nível de acesso {profile.effective_level}.
          </div>
        )}
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
