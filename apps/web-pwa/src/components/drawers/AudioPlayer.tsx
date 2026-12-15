"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Volume2 } from "lucide-react";
import { fetchSignedMediaUrl } from "@/lib/api";

export function AudioPlayer({
  token,
  documentId,
  startSecond,
  impersonateLevel,
  theme = "dark",
}: {
  token: string;
  documentId: string;
  startSecond: number | null;
  impersonateLevel: number | null;
  theme?: "dark" | "light";
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLight = theme === "light";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchSignedMediaUrl(token, documentId, impersonateLevel)
      .then((res) => {
        if (active) setSignedUrl(res.url);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Erro ao carregar áudio.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [documentId, impersonateLevel, token]);

  const handleLoadedMetadata = () => {
    if (audioRef.current && startSecond !== null && startSecond > 0) {
      audioRef.current.currentTime = startSecond;
    }
  };

  if (loading) {
    return (
      <div
        className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
          isLight
            ? "border-slate-200 bg-slate-50 text-slate-600"
            : "border-white/10 bg-bg-surface text-gray-400"
        }`}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        Gerando URL assinada temporária...
      </div>
    );
  }

  if (error || !signedUrl) {
    return (
      <div
        className={`rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs ${
          isLight ? "text-red-700" : "text-red-300"
        }`}
      >
        {error ?? "Mídia indisponível."}
      </div>
    );
  }

  return (
    <div
      className={`space-y-2 rounded-xl border p-3 ${
        isLight ? "border-slate-200 bg-slate-50" : "border-white/10 bg-bg-surface"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-accent-purple">
        <Volume2 className="h-4 w-4" />
        Player de Áudio (trecho em {startSecond ?? 0}s)
      </div>
      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={signedUrl}
        onLoadedMetadata={handleLoadedMetadata}
        className="w-full"
      />
    </div>
  );
}
