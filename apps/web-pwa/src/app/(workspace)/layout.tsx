"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpCircle,
  BookOpen,
  CheckSquare,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelRight,
  Search,
  Shield,
  ShieldAlert,
  Square,
  SquarePen,
} from "lucide-react";
import { requestAccessElevation } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspace, WorkspaceProvider } from "@/hooks/useWorkspace";

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { profile, token, loading, impersonateLevel, setImpersonateLevel, signOut } = useAuth();
  const ws = useWorkspace();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState("");
  const [elevateOpen, setElevateOpen] = useState(false);
  const [targetRole, setTargetRole] = useState("estudante");
  const [justification, setJustification] = useState("");
  const [elevateMsg, setElevateMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && (!profile || !profile.lgpd_accepted_at)) {
      router.replace("/login");
    }
  }, [loading, profile, router]);

  const filteredSources = useMemo(() => {
    const q = sourceFilter.trim().toLowerCase();
    if (!q) return ws.sources;
    return ws.sources.filter(
      (s) => s.title.toLowerCase().includes(q) || s.folder_name.toLowerCase().includes(q)
    );
  }, [sourceFilter, ws.sources]);

  if (loading || !profile || !profile.lgpd_accepted_at) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0d0f14] text-sm text-gray-400">
        Verificando sessão...
      </div>
    );
  }

  const handleRequestElevation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setElevateMsg(null);
    try {
      await requestAccessElevation(token, targetRole, justification);
      setElevateMsg("Solicitação enviada.");
      setJustification("");
    } catch (err) {
      setElevateMsg(err instanceof Error ? err.message : "Erro ao solicitar.");
    }
  };

  return (
    <div className="flex min-h-screen bg-[#0d0f14] text-gray-100">
      {/* Sidebar única estilo Gemini 4 */}
      <aside
        className={`${
          mobileOpen ? "fixed inset-y-0 left-0 z-50 flex" : "hidden"
        } ${
          collapsed ? "md:w-16" : "md:w-64"
        } flex-col justify-between border-r border-white/10 bg-[#141519] p-3 transition-all md:flex`}
      >
        <div className="flex min-h-0 flex-1 flex-col space-y-4">
          {/* Topo: Marca + Recolher */}
          <div className="flex items-center justify-between px-1">
            {!collapsed && (
              <Link href="/" className="flex items-center gap-2.5">
                <img
                  src="/icons/brand-dark.png"
                  alt="Oráculo Virtual"
                  className="h-7 w-7 rounded-full object-contain ring-1 ring-amber-400/35"
                />
                <span className="text-sm font-semibold tracking-tight text-white">
                  Oráculo Virtual
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setCollapsed((v) => !v);
                setMobileOpen(false);
              }}
              className="rounded-lg p-1.5 text-gray-400 hover:bg-white/5 hover:text-white"
              title="Recolher menu"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          {/* Ação Principal: Nova Conversa + Navegação */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                ws.triggerNewChat();
                setMobileOpen(false);
                if (pathname !== "/") router.push("/");
              }}
              className="flex w-full items-center gap-2.5 rounded-full bg-white/[0.08] px-3 py-2 text-xs font-medium text-white transition hover:bg-white/15"
            >
              <SquarePen className="h-4 w-4 shrink-0 text-accent-blue" />
              {!collapsed && <span>Nova conversa</span>}
            </button>

            <Link
              href="/graph"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                pathname === "/graph"
                  ? "bg-white/10 text-white"
                  : "text-gray-300 hover:bg-white/5"
              }`}
            >
              <Network className="h-4 w-4 shrink-0 text-accent-purple" />
              {!collapsed && <span>Grafo Vivo</span>}
            </Link>

            <button
              type="button"
              onClick={() => {
                ws.setStudioTab("studio");
                ws.setStudioOpen((v) => !v);
                setMobileOpen(false);
                if (pathname !== "/") router.push("/");
              }}
              className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                ws.studioOpen
                  ? "bg-accent-purple/15 text-accent-purple"
                  : "text-gray-300 hover:bg-white/5"
              }`}
            >
              <PanelRight className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Estúdio &amp; Raio-X</span>}
            </button>

            {profile.role.is_admin && (
              <Link
                href="/admin"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                  pathname === "/admin"
                    ? "bg-white/10 text-white"
                    : "text-gray-300 hover:bg-white/5"
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-accent-blue" />
                {!collapsed && <span>Administração</span>}
              </Link>
            )}
          </div>

          {/* Seções estilo Gemini 4: Fontes (Notebooks) + Conversas */}
          {!collapsed && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
              {/* Fontes / Notebooks */}
              <div>
                <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium text-gray-400">
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    Fontes ({ws.sources.length})
                  </span>
                  {ws.selectedSourceIds.length > 0 && (
                    <button
                      type="button"
                      onClick={ws.clearSources}
                      className="text-[10px] text-accent-blue hover:underline"
                    >
                      Limpar ({ws.selectedSourceIds.length})
                    </button>
                  )}
                </div>

                {ws.sources.length > 3 && (
                  <div className="relative mb-1.5 px-1">
                    <Search className="pointer-events-none absolute left-3 top-2 h-3 w-3 text-gray-500" />
                    <input
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      placeholder="Filtrar fontes..."
                      className="w-full rounded-lg border border-white/10 bg-[#0d0f14] py-1 pl-7 pr-2 text-[11px] text-gray-200 placeholder-gray-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="space-y-0.5">
                  {filteredSources.map((doc) => {
                    const checked = ws.selectedSourceIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => ws.toggleSource(doc.id)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                          checked
                            ? "bg-accent-blue/15 text-white"
                            : "text-gray-300 hover:bg-white/5"
                        }`}
                        title={`${doc.title} (${doc.folder_name})`}
                      >
                        {checked ? (
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                        ) : (
                          <Square className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                        )}
                        <span className="truncate">{doc.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Conversas Recentes ("Todas") */}
              <div>
                <div className="mb-1.5 px-2 text-[11px] font-medium text-gray-400">
                  Conversas
                </div>
                <div className="space-y-0.5">
                  {ws.conversations.length === 0 ? (
                    <p className="px-2 text-[11px] text-gray-500">Nenhuma conversa ainda.</p>
                  ) : (
                    ws.conversations.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          ws.selectConversation(c.id);
                          setMobileOpen(false);
                          if (pathname !== "/") router.push("/");
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                          ws.selectedConversationId === c.id
                            ? "bg-white/10 text-white"
                            : "text-gray-300 hover:bg-white/5"
                        }`}
                        title={c.title}
                      >
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                        <span className="truncate">{c.title}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé compacto estilo Gemini */}
        {!collapsed && (
          <div className="mt-2 space-y-2 border-t border-white/10 pt-2.5 text-[11px]">
            <div className="flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-blue/15 px-2 py-0.5 text-[10px] font-medium text-accent-blue">
                <Shield className="h-3 w-3" />
                {profile.role.label}
              </span>
              <span className="text-gray-500">
                {profile.quota.extractive_used}/{profile.quota.extractive_cap}
              </span>
            </div>

            {profile.role.is_admin ? (
              <select
                value={impersonateLevel ?? ""}
                onChange={(e) =>
                  setImpersonateLevel(e.target.value ? Number(e.target.value) : null)
                }
                className="w-full rounded-lg border border-white/10 bg-[#0d0f14] px-2 py-1 text-[11px] text-gray-300"
                title="Visualizar como"
              >
                <option value="">Visão: Admin (100)</option>
                <option value="30">Visão: Coordenação (30)</option>
                <option value="20">Visão: Estudante (20)</option>
                <option value="10">Visão: Geral (10)</option>
              </select>
            ) : (
              <button
                type="button"
                onClick={() => setElevateOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-gray-400 hover:bg-white/5 hover:text-gray-200"
              >
                <ArrowUpCircle className="h-3.5 w-3.5 text-accent-blue" />
                Solicitar elevação
              </button>
            )}

            {elevateOpen && (
              <form
                onSubmit={handleRequestElevation}
                className="space-y-1.5 rounded-xl border border-white/10 bg-[#0d0f14] p-2"
              >
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="w-full rounded bg-[#141519] px-2 py-1 text-gray-200"
                >
                  <option value="estudante">Estudante</option>
                  <option value="coordenacao">Coordenação</option>
                </select>
                <input
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Justificativa..."
                  className="w-full rounded bg-[#141519] px-2 py-1 text-gray-200"
                />
                <button
                  type="submit"
                  className="w-full rounded bg-accent-blue py-1 font-medium text-white"
                >
                  Enviar
                </button>
                {elevateMsg && <p className="text-[10px] text-emerald-300">{elevateMsg}</p>}
              </form>
            )}

            <div className="flex items-center justify-between px-1 pt-0.5 text-gray-400">
              <span className="truncate">{profile.email}</span>
              <button
                type="button"
                onClick={signOut}
                className="rounded-lg p-1 text-gray-400 hover:bg-white/5 hover:text-white"
                title="Sair"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-white/5 px-3 py-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg p-1.5 text-gray-300 hover:bg-white/5"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-xs font-semibold text-white">Acervo Vivo IA</span>
          <span className="w-7" />
        </div>

        {profile.is_impersonating && (
          <div className="border-b border-amber-500/30 bg-amber-500/15 px-4 py-1.5 text-xs font-medium text-amber-200">
            Modo &ldquo;Visualizar como&rdquo; ativo — simulando nível de acesso {profile.effective_level}.
          </div>
        )}

        <main className="flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <WorkspaceShell>{children}</WorkspaceShell>
    </WorkspaceProvider>
  );
}
