"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Cpu,
  Database,
  FolderSync,
  Moon,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sun,
  Users,
} from "lucide-react";
import { API_BASE, apiFetch } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { DriveTab } from "@/components/admin/DriveTab";
import { QualityTab } from "@/components/admin/QualityTab";
import { QuotasTab } from "@/components/admin/QuotasTab";
import { UsersTab } from "@/components/admin/UsersTab";
import { WhiteLabelTab } from "@/components/admin/WhiteLabelTab";

type TabKey = "users" | "drive" | "quotas" | "quality" | "whitelabel";

const TABS: { key: TabKey; label: string; icon: typeof Users }[] = [
  { key: "users", label: "Usuários", icon: Users },
  { key: "drive", label: "Acervo & Sync", icon: FolderSync },
  { key: "quotas", label: "Cotas & Motores", icon: Cpu },
  { key: "quality", label: "Qualidade & Cache", icon: ShieldCheck },
  { key: "whitelabel", label: "White-Label", icon: Palette },
];

interface AdminSummary {
  indexedDocs: number;
  errorDocs: number;
  totalFolders: number;
  activeFolders: number;
  latestSyncAt: string | null;
  totalUsers: number;
  pendingRequests: number;
  totalQueries: number;
  openFlags: number;
}

const EMPTY_SUMMARY: AdminSummary = {
  indexedDocs: 0,
  errorDocs: 0,
  totalFolders: 0,
  activeFolders: 0,
  latestSyncAt: null,
  totalUsers: 0,
  pendingRequests: 0,
  totalQueries: 0,
  openFlags: 0,
};

export default function AdminPage() {
  const router = useRouter();
  const { profile, token, loading, getFreshToken } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>("drive");
  const [summary, setSummary] = useState<AdminSummary>(EMPTY_SUMMARY);
  const [refreshingSummary, setRefreshingSummary] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem("oraculo_theme");
    const initial: "dark" | "light" = saved === "light" ? "light" : "dark";
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
    document.documentElement.classList.toggle("light", initial === "light");
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: "dark" | "light" = prev === "dark" ? "light" : "dark";
      if (typeof window !== "undefined") {
        window.localStorage.setItem("oraculo_theme", next);
        document.documentElement.classList.toggle("dark", next === "dark");
        document.documentElement.classList.toggle("light", next === "light");
      }
      return next;
    });
  };

  const loadSummary = useCallback(async () => {
    if (!token) return;
    setRefreshingSummary(true);
    try {
      const [driveRes, usersRes, quotasRes, qualityRes] = await Promise.all([
        apiFetch(`${API_BASE}/v1/admin/drive/folders`, { cache: "no-store" }, token),
        apiFetch(`${API_BASE}/v1/admin/users`, { cache: "no-store" }, token),
        apiFetch(`${API_BASE}/v1/admin/quotas`, { cache: "no-store" }, token),
        apiFetch(`${API_BASE}/v1/admin/quality`, { cache: "no-store" }, token),
      ]);

      const driveData = driveRes.ok ? await driveRes.json() : {};
      const usersData = usersRes.ok ? await usersRes.json() : {};
      const quotasData = quotasRes.ok ? await quotasRes.json() : {};
      const qualityData = qualityRes.ok ? await qualityRes.json() : {};

      const folderRows: { doc_count?: number; sync_enabled?: boolean; last_synced_at?: string | null }[] =
        driveData.folders ?? [];
      const docRows: { ingestion_status?: string }[] = driveData.documents ?? [];
      const userRows: unknown[] = usersData.users ?? [];
      const reqRows: { status?: string }[] = usersData.access_requests ?? [];
      const engineCounts: Record<string, number> = quotasData.engine_counts ?? {};
      const flagRows: { status?: string }[] = qualityData.flags ?? [];

      const indexedDocs = folderRows.reduce((acc, f) => acc + Number(f.doc_count ?? 0), 0);
      const errorDocs = docRows.filter((d) => d.ingestion_status === "error").length;
      const activeFolders = folderRows.filter((f) => f.sync_enabled).length;
      const syncDates = folderRows
        .map((f) => f.last_synced_at)
        .filter((d): d is string => Boolean(d))
        .sort()
        .reverse();
      const totalQueries = Object.values(engineCounts).reduce((acc, n) => acc + Number(n ?? 0), 0);
      const pendingRequests = reqRows.filter((r) => r.status === "pending").length;
      const openFlags = flagRows.filter((fl) => fl.status === "open").length;

      setSummary({
        indexedDocs,
        errorDocs,
        totalFolders: folderRows.length,
        activeFolders,
        latestSyncAt: syncDates[0] ?? null,
        totalUsers: userRows.length,
        pendingRequests,
        totalQueries,
        openFlags,
      });
    } catch {
      // Mantém último snapshot em caso de falha transitória
    } finally {
      setRefreshingSummary(false);
    }
  }, [token]);

  useEffect(() => {
    if (!loading && (!profile || !profile.role.is_admin)) {
      router.replace("/");
    }
  }, [loading, profile, router]);

  useEffect(() => {
    if (profile?.role.is_admin && token) {
      loadSummary();
    }
  }, [profile, token, loadSummary]);

  if (loading || !profile || !profile.role.is_admin || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-primary text-xs text-gray-400">
        Verificando permissões administrativas...
      </div>
    );
  }

  return (
    <main data-admin-root="" className="mx-auto min-h-screen max-w-6xl bg-bg-primary p-4 sm:p-6">
      {/* Cabeçalho Bento */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-bg-secondary/80 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-bg-primary px-3 py-1.5 text-xs text-gray-300 transition hover:bg-white/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao Chat
          </Link>
          <div className="flex items-center gap-2.5">
            <img
              src={theme === "light" ? "/icons/brand-light.png" : "/icons/brand-dark.png"}
              alt="Oráculo Virtual"
              className="h-8 w-8 rounded-full object-contain ring-1 ring-amber-400/35"
            />
            <div>
              <h1 className="text-base font-semibold text-white sm:text-lg">Painel Administrativo</h1>
              <p className="text-[11px] text-gray-400">Operação do acervo, ACL e motores IA</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center justify-center rounded-xl border border-white/10 bg-bg-primary p-2 text-gray-300 transition hover:bg-white/10"
            title={theme === "light" ? "Modo escuro" : "Modo claro"}
            aria-label="Alternar tema"
          >
            {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5 text-amber-400" />}
          </button>

          <button
            type="button"
            onClick={loadSummary}
            disabled={refreshingSummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-bg-primary px-3 py-1.5 text-xs text-gray-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingSummary ? "animate-spin" : ""}`} />
            Atualizar Métricas
          </button>
        </div>
      </header>

      {/* Grid de 4 KPI Cards (App Mobile / Bento) */}
      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setActiveTab("drive")}
          className={`group rounded-2xl border p-4 text-left transition ${
            activeTab === "drive"
              ? "border-accent-blue/50 bg-accent-blue/10"
              : "border-white/10 bg-bg-secondary hover:border-white/20"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-400">Acervo Indexado</span>
            <Database className="h-4 w-4 text-accent-blue" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{summary.indexedDocs}</div>
          <div className="mt-1 text-[11px] text-gray-400">
            {summary.totalFolders} pasta(s)
            {summary.errorDocs > 0 ? ` • ${summary.errorDocs} com erro` : " • tudo saudável"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("drive")}
          className="group rounded-2xl border border-white/10 bg-bg-secondary p-4 text-left transition hover:border-white/20"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-400">Pastas &amp; Sync</span>
            <FolderSync className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary.activeFolders}
            <span className="text-sm font-normal text-gray-400">/{summary.totalFolders}</span>
          </div>
          <div className="mt-1 truncate text-[11px] text-gray-400">
            {summary.latestSyncAt
              ? `Último sync ${new Date(summary.latestSyncAt).toLocaleString("pt-BR")}`
              : "Aguardando primeiro sync"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("users")}
          className={`group rounded-2xl border p-4 text-left transition ${
            activeTab === "users"
              ? "border-accent-blue/50 bg-accent-blue/10"
              : "border-white/10 bg-bg-secondary hover:border-white/20"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-400">Usuários &amp; Fila</span>
            <Users className="h-4 w-4 text-accent-purple" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{summary.totalUsers}</div>
          <div className="mt-1 text-[11px] text-gray-400">
            {summary.pendingRequests > 0 ? (
              <span className="text-amber-300">{summary.pendingRequests} aprovação(ões) pendente(s)</span>
            ) : (
              "Nenhuma solicitação pendente"
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("quality")}
          className={`group rounded-2xl border p-4 text-left transition ${
            activeTab === "quality"
              ? "border-accent-blue/50 bg-accent-blue/10"
              : "border-white/10 bg-bg-secondary hover:border-white/20"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-400">Motores &amp; Qualidade</span>
            <Activity className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{summary.totalQueries}</div>
          <div className="mt-1 text-[11px] text-gray-400">
            {summary.openFlags > 0 ? (
              <span className="text-amber-300">{summary.openFlags} sinalização(ões) aberta(s)</span>
            ) : (
              "Consultas processadas • 0 flags"
            )}
          </div>
        </button>
      </section>

      {/* Navegação por Pílulas (rolagem horizontal no mobile) */}
      <div className="mb-6 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition ${
                isActive
                  ? "bg-accent-blue text-white shadow-sm"
                  : "border border-white/10 bg-bg-secondary text-gray-300 hover:bg-white/5"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === "users" && <UsersTab token={token} />}
      {activeTab === "drive" && (
        <DriveTab token={token} getFreshToken={getFreshToken} onSummaryChange={loadSummary} />
      )}
      {activeTab === "quotas" && <QuotasTab token={token} />}
      {activeTab === "quality" && <QualityTab token={token} />}
      {activeTab === "whitelabel" && <WhiteLabelTab token={token} />}
    </main>
  );
}
