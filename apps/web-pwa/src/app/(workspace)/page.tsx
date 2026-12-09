"use client";

import { useAuth } from "@/hooks/useAuth";

export default function WorkspaceHomePage() {
  const { profile } = useAuth();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-white">Acervo Vivo IA</h1>
      <p className="text-sm text-gray-400">
        Fundação autenticada ativa para{" "}
        <span className="text-gray-200">{profile?.full_name ?? profile?.email}</span> (nível{" "}
        {profile?.effective_level}). O motor híbrido de busca e o chat SSE serão conectados nos
        Sprints 3 e 4.
      </p>
    </div>
  );
}
