"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { DriveTab } from "@/components/admin/DriveTab";
import { QualityTab } from "@/components/admin/QualityTab";
import { QuotasTab } from "@/components/admin/QuotasTab";
import { UsersTab } from "@/components/admin/UsersTab";
import { WhiteLabelTab } from "@/components/admin/WhiteLabelTab";

type TabKey = "users" | "drive" | "quotas" | "quality" | "whitelabel";

const TABS: { key: TabKey; label: string }[] = [
  { key: "users", label: "1. Usuários & Aprovações" },
  { key: "drive", label: "2. Acervo Drive & ACL" },
  { key: "quotas", label: "3. Cotas & Motores" },
  { key: "quality", label: "4. Qualidade & Cache" },
  { key: "whitelabel", label: "5. White-Label" },
];

export default function AdminPage() {
  const router = useRouter();
  const { profile, token, loading } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>("users");

  useEffect(() => {
    if (!loading && (!profile || !profile.role.is_admin)) {
      router.replace("/");
    }
  }, [loading, profile, router]);

  if (loading || !profile || !profile.role.is_admin || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-primary text-xs text-gray-400">
        Verificando permissões administrativas...
      </div>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl bg-bg-primary p-4 sm:p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-bg-secondary px-3 py-1.5 text-xs text-gray-300 hover:bg-white/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao Chat
          </Link>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-accent-blue" />
            <h1 className="text-lg font-semibold text-white">Painel Administrativo</h1>
          </div>
        </div>
      </header>

      <div className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
              activeTab === t.key
                ? "bg-accent-blue text-white"
                : "border border-white/10 bg-bg-secondary text-gray-300 hover:bg-white/5"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === "users" && <UsersTab token={token} />}
      {activeTab === "drive" && <DriveTab token={token} />}
      {activeTab === "quotas" && <QuotasTab token={token} />}
      {activeTab === "quality" && <QualityTab token={token} />}
      {activeTab === "whitelabel" && <WhiteLabelTab token={token} />}
    </main>
  );
}
