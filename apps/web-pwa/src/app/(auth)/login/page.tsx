"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { fetchPublicBranding } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { PublicBranding } from "@/lib/types";

function GoogleGlyph() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { profile, loading, error, demoEnabled, signInWithGoogle, signInDemo, confirmLgpd } =
    useAuth();
  const [branding, setBranding] = useState<PublicBranding | null>(null);
  const [lgpdChecked, setLgpdChecked] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [privacyOpen, setPrivacyOpen] = useState(false);

  useEffect(() => {
    fetchPublicBranding().then(setBranding).catch(() => null);
  }, []);

  useEffect(() => {
    if (!loading && profile?.lgpd_accepted_at) {
      router.replace("/");
    }
  }, [loading, profile, router]);

  const isLight = theme === "light";
  const needsLgpd = Boolean(profile && !profile.lgpd_accepted_at);
  const brandName = branding?.white_label.app_name?.trim() || "Oráculo Virtual";
  const lgpdText =
    branding?.white_label.lgpd_notice ??
    "Ao acessar este acervo, você concorda em respeitar os níveis de confidencialidade das pastas autorizadas ao seu perfil e não redistribuir materiais restritos.";
  const logoSrc = isLight ? "/icons/brand-light.png" : "/icons/brand-dark.png";

  return (
    <main
      className={`relative flex min-h-screen flex-col justify-between overflow-hidden transition-colors duration-300 ${
        isLight ? "bg-[#f8fafd] text-[#0f172a]" : "bg-[#0b0e14] text-gray-100"
      }`}
    >
      {/* Brilho radial sutil ao centro */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${
          isLight
            ? "bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.10),_transparent_62%)]"
            : "bg-[radial-gradient(ellipse_at_top,_rgba(79,140,255,0.16),_transparent_60%)]"
        }`}
      />

      {/* Cabeçalho minimalista */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <img
            src={logoSrc}
            alt="Seta Branca"
            className="h-9 w-9 rounded-full object-contain shadow-sm ring-1 ring-amber-400/35"
          />
          <span className="text-sm font-semibold tracking-tight sm:text-base">{brandName}</span>
        </div>

        <button
          type="button"
          onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
          aria-label={isLight ? "Ativar modo escuro" : "Ativar modo claro"}
          title={isLight ? "Ativar modo escuro" : "Ativar modo claro"}
          className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
            isLight
              ? "border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50"
              : "border-white/10 bg-white/5 text-gray-300 hover:bg-white/10"
          }`}
        >
          {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>
      </header>

      {/* Hero central */}
      <section className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-5 py-8 text-center">
        <div className="mb-5">
          <img
            src={logoSrc}
            alt="Símbolo Seta Branca"
            className={`h-16 w-16 rounded-full object-contain sm:h-20 sm:w-20 ${
              isLight
                ? "shadow-[0_10px_30px_rgba(217,170,70,0.22)] ring-2 ring-amber-300/60"
                : "shadow-[0_10px_30px_rgba(245,196,81,0.18)] ring-2 ring-amber-400/40"
            }`}
          />
        </div>

        <div
          className={`mb-6 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium shadow-sm ${
            isLight
              ? "border-slate-200/80 bg-white text-[#2563eb]"
              : "border-white/10 bg-white/5 text-blue-300"
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#2563eb]" />
          Memória institucional viva conectada ao seu Drive
        </div>

        <h1 className="text-4xl font-semibold tracking-tight leading-[1.12] sm:text-5xl md:text-[54px]">
          Sabedoria{" "}
          <span className="bg-gradient-to-r from-[#2563eb] via-[#4f6ef7] to-[#6366f1] bg-clip-text text-transparent">
            documental com
          </span>
          <br />
          precisão{" "}
          <span className="bg-gradient-to-r from-[#2563eb] via-[#4f6ef7] to-[#6366f1] bg-clip-text text-transparent">
            verificável.
          </span>
        </h1>

        <p
          className={`mt-5 max-w-xl text-sm leading-relaxed sm:text-base ${
            isLight ? "text-slate-500" : "text-gray-400"
          }`}
        >
          Pergunte ao acervo da organização e receba sínteses fiéis com citações literais, leitura
          de subpastas do Google Drive e explicações em áudio.
        </p>

        {error && (
          <div
            className={`mt-6 w-full max-w-md rounded-xl border p-3 text-xs ${
              isLight
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-red-500/30 bg-red-500/10 text-red-300"
            }`}
          >
            {error}
          </div>
        )}

        {!profile ? (
          <div className="mt-8 flex w-full max-w-md flex-col items-center">
            <button
              type="button"
              disabled={loading}
              onClick={signInWithGoogle}
              className={`inline-flex items-center justify-center gap-3 rounded-full border px-7 py-3.5 text-sm font-semibold transition active:scale-[0.99] disabled:opacity-50 ${
                isLight
                  ? "border-slate-200 bg-white text-slate-900 shadow-[0_8px_28px_rgba(15,23,42,0.08)] hover:border-slate-300 hover:shadow-[0_12px_32px_rgba(15,23,42,0.12)]"
                  : "border-white/15 bg-white/10 text-white shadow-[0_8px_28px_rgba(0,0,0,0.45)] hover:bg-white/15"
              }`}
            >
              <GoogleGlyph />
              <span>Continuar com Google</span>
              <ArrowRight className="h-4 w-4 opacity-70" />
            </button>

            <p className={`mt-4 text-xs ${isLight ? "text-slate-400" : "text-gray-500"}`}>
              Acesso institucional protegido por RBAC, ACL e LGPD.
            </p>

            {demoEnabled && (
              <div
                className={`mt-6 w-full rounded-2xl border p-3 ${
                  isLight ? "border-slate-200 bg-white/80" : "border-white/10 bg-white/5"
                }`}
              >
                <p className={`mb-2 text-[11px] ${isLight ? "text-slate-500" : "text-gray-400"}`}>
                  Preview Interativo (Modo Demo Local)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => signInDemo("admin")}
                    className="rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/10 px-3 py-2 text-xs font-medium text-[#2563eb] hover:bg-[#2563eb]/20"
                  >
                    Entrar como Admin
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => signInDemo("geral")}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      isLight
                        ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        : "border-white/15 bg-white/5 text-gray-200 hover:bg-white/10"
                    }`}
                  >
                    Entrar como Visitante
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : needsLgpd ? (
          <div
            className={`mt-8 w-full max-w-md space-y-4 rounded-2xl border p-6 text-left shadow-lg ${
              isLight
                ? "border-slate-200 bg-white text-slate-700"
                : "border-white/10 bg-[#14171f] text-gray-200"
            }`}
          >
            <div className="flex items-start gap-2.5 text-xs leading-relaxed">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>{lgpdText}</span>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={lgpdChecked}
                onChange={(e) => setLgpdChecked(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Li e concordo com o termo de confidencialidade e LGPD.
            </label>

            <button
              type="button"
              disabled={!lgpdChecked}
              onClick={confirmLgpd}
              className="w-full rounded-full bg-gradient-to-r from-[#2563eb] to-[#4f6ef7] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-40"
            >
              Confirmar e Acessar Acervo
            </button>
          </div>
        ) : null}
      </section>

      {/* Rodapé minimalista */}
      <footer
        className={`relative z-10 mx-auto flex w-full max-w-6xl items-center justify-center gap-2 px-5 py-6 text-xs ${
          isLight ? "text-slate-400" : "text-gray-500"
        }`}
      >
        <span>
          Um produto <strong className={isLight ? "font-semibold text-slate-600" : "font-semibold text-gray-300"}>ShapeLab</strong>
        </span>
        <span>•</span>
        <span>v2.0</span>
        <span>•</span>
        <button
          type="button"
          onClick={() => setPrivacyOpen(true)}
          className={`underline-offset-4 hover:underline ${
            isLight ? "hover:text-slate-600" : "hover:text-gray-300"
          }`}
        >
          Privacidade
        </button>
      </footer>

      {/* Modal discreto de Privacidade / LGPD */}
      {privacyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setPrivacyOpen(false)}
        >
          <div
            className={`w-full max-w-md space-y-3 rounded-2xl border p-6 shadow-2xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-700"
                : "border-white/10 bg-[#14171f] text-gray-200"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#2563eb]" />
                <h2 className="text-sm font-semibold">Privacidade &amp; Confidencialidade (LGPD)</h2>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                className="rounded-lg p-1 opacity-70 hover:opacity-100"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed opacity-85">{lgpdText}</p>
          </div>
        </div>
      )}
    </main>
  );
}
