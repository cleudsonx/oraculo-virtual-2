"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpCircle,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Folder,
  LogOut,
  Menu,
  MessageSquare,
  MinusSquare,
  Moon,
  Network,
  PanelLeftClose,
  PanelRight,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Square,
  SquarePen,
  Sun,
} from "lucide-react";
import { requestAccessElevation } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspace, WorkspaceProvider } from "@/hooks/useWorkspace";
import type { SourceDocument } from "@/lib/types";

function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { profile, token, loading, impersonateLevel, setImpersonateLevel, signOut } = useAuth();
  const ws = useWorkspace();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState("");
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [elevateOpen, setElevateOpen] = useState(false);
  const [targetRole, setTargetRole] = useState("estudante");
  const [justification, setJustification] = useState("");
  const [elevateMsg, setElevateMsg] = useState<string | null>(null);

  const isLight = ws.theme === "light";
  const isCompact = collapsed && !mobileOpen;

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

  const groupedFolders = useMemo(() => {
    const map = new Map<string, SourceDocument[]>();
    for (const doc of filteredSources) {
      const key = doc.folder_name?.trim() || "Acervo";
      const list = map.get(key) ?? [];
      list.push(doc);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [filteredSources]);

  if (loading || !profile || !profile.lgpd_accepted_at) {
    return (
      <div
        className={`flex min-h-screen items-center justify-center text-sm ${
          isLight ? "bg-[#f8fafd] text-slate-500" : "bg-[#0d0f14] text-gray-400"
        }`}
      >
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

  const quotaPct =
    profile.quota.extractive_cap > 0
      ? Math.min(100, Math.round((profile.quota.extractive_used / profile.quota.extractive_cap) * 100))
      : 0;

  return (
    <div
      className={`flex h-screen overflow-hidden transition-colors duration-200 ${
        isLight ? "bg-[#f8fafd] text-slate-900" : "bg-[#0d0f14] text-gray-100"
      }`}
    >
      {/* Backdrop para fechar menu mobile */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar única estilo Gemini 4 */}
      <aside
        className={`${
          mobileOpen ? "fixed inset-y-0 left-0 z-50 flex w-72" : "hidden"
        } ${
          collapsed ? "md:w-16" : "md:w-64"
        } sticky top-0 h-screen shrink-0 flex-col justify-between border-r p-3 transition-all md:flex ${
          isLight
            ? "border-slate-200 bg-white text-slate-800"
            : "border-white/10 bg-[#141519] text-gray-100"
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col space-y-4">
          {/* Topo: Marca + Recolher */}
          <div className="flex items-center justify-between px-1">
            {!isCompact && (
              <Link href="/" className="flex items-center gap-2.5">
                <img
                  src={isLight ? "/icons/brand-light.png" : "/icons/brand-dark.png"}
                  alt="Oráculo Virtual"
                  className="h-7 w-7 rounded-full object-contain"
                />
                <span
                  className={`text-sm font-semibold tracking-tight ${
                    isLight ? "text-slate-900" : "text-white"
                  }`}
                >
                  Oráculo Virtual
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                if (mobileOpen) {
                  setMobileOpen(false);
                } else {
                  setCollapsed((v) => !v);
                }
              }}
              className={`rounded-lg p-1.5 transition ${
                isLight
                  ? "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  : "text-gray-400 hover:bg-white/5 hover:text-white"
              }`}
              title={isCompact ? "Expandir menu" : "Recolher menu"}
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
              className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                isLight
                  ? "bg-slate-100 text-slate-900 hover:bg-slate-200/80"
                  : "bg-white/[0.08] text-white hover:bg-white/15"
              }`}
            >
              <SquarePen className="h-4 w-4 shrink-0 text-accent-blue" />
              {!isCompact && <span>Nova conversa</span>}
            </button>

            <Link
              href="/graph"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                pathname === "/graph"
                  ? isLight
                    ? "bg-slate-100 text-slate-900"
                    : "bg-white/10 text-white"
                  : isLight
                    ? "text-slate-600 hover:bg-slate-100"
                    : "text-gray-300 hover:bg-white/5"
              }`}
            >
              <Network className="h-4 w-4 shrink-0 text-accent-purple" />
              {!isCompact && <span>Grafo Vivo</span>}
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
                  : isLight
                    ? "text-slate-600 hover:bg-slate-100"
                    : "text-gray-300 hover:bg-white/5"
              }`}
            >
              <PanelRight className="h-4 w-4 shrink-0" />
              {!isCompact && <span>Estúdio &amp; Raio-X</span>}
            </button>

            {profile.role.is_admin && (
              <Link
                href="/admin"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                  pathname === "/admin"
                    ? isLight
                      ? "bg-slate-100 text-slate-900"
                      : "bg-white/10 text-white"
                    : isLight
                      ? "text-slate-600 hover:bg-slate-100"
                      : "text-gray-300 hover:bg-white/5"
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-accent-blue" />
                {!isCompact && <span>Administração</span>}
              </Link>
            )}
          </div>

          {/* Seções roláveis sem barra visível: Pastas Raiz (Fontes) + Conversas */}
          {!isCompact && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-0.5 no-scrollbar">
              {/* Fontes agrupadas por Pasta Raiz */}
              <div>
                <div
                  className={`mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium ${
                    isLight ? "text-slate-500" : "text-gray-400"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    Fontes ({groupedFolders.length} pasta{groupedFolders.length === 1 ? "" : "s"})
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
                  <div className="relative mb-2 px-1">
                    <Search
                      className={`pointer-events-none absolute left-3 top-2 h-3 w-3 ${
                        isLight ? "text-slate-400" : "text-gray-500"
                      }`}
                    />
                    <input
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      placeholder="Filtrar pastas ou docs..."
                      className={`w-full rounded-lg border py-1 pl-7 pr-2 text-[11px] focus:outline-none ${
                        isLight
                          ? "border-slate-200 bg-slate-50 text-slate-800 placeholder-slate-400"
                          : "border-white/10 bg-[#0d0f14] text-gray-200 placeholder-gray-500"
                      }`}
                    />
                  </div>
                )}

                <div className="space-y-1">
                  {groupedFolders.length === 0 ? (
                    <p className={`px-2 text-[11px] ${isLight ? "text-slate-400" : "text-gray-500"}`}>
                      Nenhuma fonte disponível.
                    </p>
                  ) : (
                    groupedFolders.map(([folderName, folderDocs]) => {
                      const folderDocIds = folderDocs.map((d) => d.id);
                      const selectedCount = folderDocIds.filter((id) =>
                        ws.selectedSourceIds.includes(id)
                      ).length;
                      const allSelected = selectedCount > 0 && selectedCount === folderDocIds.length;
                      const partialSelected = selectedCount > 0 && selectedCount < folderDocIds.length;
                      const isExpanded =
                        Boolean(sourceFilter.trim()) || Boolean(expandedFolders[folderName]);

                      return (
                        <div key={folderName} className="space-y-0.5">
                          <div
                            className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
                              allSelected || partialSelected
                                ? "bg-accent-blue/12 text-accent-blue"
                                : isLight
                                  ? "text-slate-700 hover:bg-slate-100"
                                  : "text-gray-200 hover:bg-white/5"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => ws.toggleSourcesBatch(folderDocIds)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              title={`Selecionar todos os ${folderDocs.length} documento(s) de "${folderName}"`}
                            >
                              {allSelected ? (
                                <CheckSquare className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                              ) : partialSelected ? (
                                <MinusSquare className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                              ) : (
                                <Square
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isLight ? "text-slate-400" : "text-gray-500"
                                  }`}
                                />
                              )}
                              <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                              <span className="truncate font-medium">{folderName}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedFolders((prev) => ({
                                  ...prev,
                                  [folderName]: !prev[folderName],
                                }))
                              }
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition ${
                                isLight
                                  ? "text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                  : "text-gray-500 hover:bg-white/10 hover:text-gray-200"
                              }`}
                              title={isExpanded ? "Recolher arquivos" : "Ver arquivos da pasta"}
                            >
                              <span>{folderDocs.length}</span>
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                            </button>
                          </div>

                          {isExpanded && (
                            <div
                              className={`ml-4 space-y-0.5 border-l pl-2 ${
                                isLight ? "border-slate-200" : "border-white/10"
                              }`}
                            >
                              {folderDocs.map((doc) => {
                                const checked = ws.selectedSourceIds.includes(doc.id);
                                return (
                                  <button
                                    key={doc.id}
                                    type="button"
                                    onClick={() => ws.toggleSource(doc.id)}
                                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] transition ${
                                      checked
                                        ? "bg-accent-blue/15 text-accent-blue"
                                        : isLight
                                          ? "text-slate-600 hover:bg-slate-100"
                                          : "text-gray-400 hover:bg-white/5 hover:text-gray-200"
                                    }`}
                                    title={doc.title}
                                  >
                                    {checked ? (
                                      <CheckSquare className="h-3 w-3 shrink-0 text-accent-blue" />
                                    ) : (
                                      <Square className="h-3 w-3 shrink-0 opacity-60" />
                                    )}
                                    <span className="truncate">{doc.title}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Conversas Recentes */}
              <div>
                <div
                  className={`mb-1.5 px-2 text-[11px] font-medium ${
                    isLight ? "text-slate-500" : "text-gray-400"
                  }`}
                >
                  Conversas
                </div>
                <div className="space-y-0.5">
                  {ws.conversations.length === 0 ? (
                    <p className={`px-2 text-[11px] ${isLight ? "text-slate-400" : "text-gray-500"}`}>
                      Nenhuma conversa ainda.
                    </p>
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
                            ? isLight
                              ? "bg-slate-100 font-medium text-slate-900"
                              : "bg-white/10 text-white"
                            : isLight
                              ? "text-slate-600 hover:bg-slate-100"
                              : "text-gray-300 hover:bg-white/5"
                        }`}
                        title={c.title}
                      >
                        <MessageSquare
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isLight ? "text-slate-400" : "text-gray-500"
                          }`}
                        />
                        <span className="truncate">{c.title}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé limpo com Menu Engrenagem */}
        <div
          className={`relative mt-2 border-t pt-2.5 text-[11px] ${
            isLight ? "border-slate-200" : "border-white/10"
          }`}
        >
          {settingsOpen && (
            <div
              className={`absolute bottom-12 left-0 z-50 w-64 space-y-3 rounded-2xl border p-3.5 shadow-2xl ${
                isLight
                  ? "border-slate-200 bg-white text-slate-800"
                  : "border-white/10 bg-[#1a1d24] text-gray-200"
              }`}
            >
              {/* Perfil e Cota */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-blue/15 px-2 py-0.5 text-[10px] font-medium text-accent-blue">
                    <Shield className="h-3 w-3" />
                    {profile.role.label}
                  </span>
                  <span className={isLight ? "text-slate-500" : "text-gray-400"}>
                    {profile.quota.extractive_used}/{profile.quota.extractive_cap}
                  </span>
                </div>
                <div
                  className={`h-1.5 w-full overflow-hidden rounded-full ${
                    isLight ? "bg-slate-100" : "bg-white/10"
                  }`}
                >
                  <div
                    className="h-full rounded-full bg-accent-blue transition-all"
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              </div>

              {/* Tema Claro / Escuro */}
              <button
                type="button"
                onClick={ws.toggleTheme}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    : "border-white/10 bg-white/5 text-gray-200 hover:bg-white/10"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {isLight ? (
                    <Moon className="h-3.5 w-3.5 text-slate-600" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                  )}
                  Aparência
                </span>
                <span className="text-[11px] font-medium opacity-75">
                  {isLight ? "Claro" : "Escuro"}
                </span>
              </button>

              {/* Visualizar como (Admin) ou Solicitar Elevação */}
              {profile.role.is_admin ? (
                <div>
                  <label
                    className={`mb-1 block text-[10px] ${
                      isLight ? "text-slate-500" : "text-gray-400"
                    }`}
                  >
                    Visualizar como
                  </label>
                  <select
                    value={impersonateLevel ?? ""}
                    onChange={(e) =>
                      setImpersonateLevel(e.target.value ? Number(e.target.value) : null)
                    }
                    className={`w-full rounded-xl border px-2.5 py-1.5 text-[11px] focus:outline-none ${
                      isLight
                        ? "border-slate-200 bg-slate-50 text-slate-800"
                        : "border-white/10 bg-[#0d0f14] text-gray-200"
                    }`}
                  >
                    <option value="">Visão: Admin (100)</option>
                    <option value="30">Visão: Coordenação (30)</option>
                    <option value="20">Visão: Estudante (20)</option>
                    <option value="10">Visão: Geral (10)</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setElevateOpen((v) => !v)}
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                      isLight
                        ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        : "border-white/10 bg-white/5 text-gray-200 hover:bg-white/10"
                    }`}
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5 text-accent-blue" />
                    Solicitar elevação
                  </button>
                  {elevateOpen && (
                    <form
                      onSubmit={handleRequestElevation}
                      className={`space-y-1.5 rounded-xl border p-2 ${
                        isLight ? "border-slate-200 bg-slate-50" : "border-white/10 bg-[#0d0f14]"
                      }`}
                    >
                      <select
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value)}
                        className={`w-full rounded px-2 py-1 ${
                          isLight ? "bg-white text-slate-800" : "bg-[#141519] text-gray-200"
                        }`}
                      >
                        <option value="estudante">Estudante</option>
                        <option value="coordenacao">Coordenação</option>
                      </select>
                      <input
                        value={justification}
                        onChange={(e) => setJustification(e.target.value)}
                        placeholder="Justificativa..."
                        className={`w-full rounded px-2 py-1 ${
                          isLight ? "bg-white text-slate-800" : "bg-[#141519] text-gray-200"
                        }`}
                      />
                      <button
                        type="submit"
                        className="w-full rounded bg-accent-blue py-1 font-medium text-white"
                      >
                        Enviar
                      </button>
                      {elevateMsg && <p className="text-[10px] text-emerald-500">{elevateMsg}</p>}
                    </form>
                  )}
                </div>
              )}

              {/* Sair */}
              <button
                type="button"
                onClick={signOut}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/20"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sair da conta
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 px-1">
            {!isCompact && (
              <span
                className={`truncate text-[11px] ${
                  isLight ? "text-slate-600" : "text-gray-400"
                }`}
                title={profile.email}
              >
                {profile.email}
              </span>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              className={`inline-flex items-center justify-center rounded-xl p-1.5 transition ${
                isCompact ? "mx-auto" : ""
              } ${
                settingsOpen
                  ? "bg-accent-blue/15 text-accent-blue"
                  : isLight
                    ? "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    : "text-gray-400 hover:bg-white/10 hover:text-white"
              }`}
              title="Configurações, Tema, Cota e Sair"
              aria-label="Configurações"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          className={`flex items-center justify-between border-b px-3 py-2 md:hidden ${
            isLight ? "border-slate-200 bg-white" : "border-white/5"
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className={`rounded-lg p-1.5 ${
              isLight ? "text-slate-700 hover:bg-slate-100" : "text-gray-300 hover:bg-white/5"
            }`}
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className={`text-xs font-semibold ${isLight ? "text-slate-900" : "text-white"}`}>
            Oráculo Virtual
          </span>
          <button
            type="button"
            onClick={ws.toggleTheme}
            className={`rounded-lg p-1.5 ${
              isLight ? "text-slate-600 hover:bg-slate-100" : "text-gray-300 hover:bg-white/5"
            }`}
            aria-label="Alternar tema"
          >
            {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>

        {profile.is_impersonating && (
          <div
            className={`border-b px-4 py-1.5 text-xs font-medium ${
              isLight
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-amber-500/30 bg-amber-500/15 text-amber-200"
            }`}
          >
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
