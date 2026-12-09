"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Sparkles } from "lucide-react";
import { fetchPublicBranding } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { PublicBranding } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const { profile, loading, error, signInWithGoogle, confirmLgpd } = useAuth();
  const [branding, setBranding] = useState<PublicBranding | null>(null);
  const [lgpdChecked, setLgpdChecked] = useState(false);

  useEffect(() => {
    fetchPublicBranding().then(setBranding).catch(() => null);
  }, []);

  useEffect(() => {
    if (!loading && profile?.lgpd_accepted_at) {
      router.replace("/");
    }
  }, [loading, profile, router]);

  const needsLgpd = Boolean(profile && !profile.lgpd_accepted_at);

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg-primary p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-bg-secondary p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-blue/15 text-accent-blue">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">
              {branding?.white_label.app_name ?? "Acervo Vivo IA"}
            </h1>
            <p className="text-xs text-gray-400">
              {branding?.white_label.subtitle ?? "Inteligência Doutrinária"}
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {!profile ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-bg-surface p-4 text-xs leading-relaxed text-gray-300">
              {branding?.white_label.lgpd_notice ??
                "Ao acessar este acervo, você concorda em respeitar os níveis de confidencialidade das pastas autorizadas ao seu perfil."}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={signInWithGoogle}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-blue px-4 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              Entrar com Google
            </button>
          </div>
        ) : needsLgpd ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-100">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{branding?.white_label.lgpd_notice}</span>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-300">
              <input
                type="checkbox"
                checked={lgpdChecked}
                onChange={(e) => setLgpdChecked(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-bg-surface"
              />
              Li e concordo com o termo de confidencialidade e LGPD.
            </label>

            <button
              type="button"
              disabled={!lgpdChecked}
              onClick={confirmLgpd}
              className="w-full rounded-xl bg-accent-blue px-4 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
            >
              Confirmar e Acessar Acervo
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}
