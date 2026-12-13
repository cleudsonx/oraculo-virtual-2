import type {
  ChatMessageItem,
  CitationItem,
  ConversationSummary,
  KnowledgeGraphData,
  PublicBranding,
  SourceDocument,
  UserProfile,
} from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

function authHeaders(token: string, impersonateLevel?: number | null): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (impersonateLevel !== undefined && impersonateLevel !== null) {
    headers["X-Impersonate-Level"] = String(impersonateLevel);
  }
  return headers;
}

export async function fetchPublicBranding(): Promise<PublicBranding> {
  const res = await fetch(`${API_BASE}/v1/public/branding`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Falha ao carregar configurações de branding.");
  }
  return res.json();
}

export async function fetchMe(token: string, impersonateLevel?: number | null): Promise<UserProfile> {
  const res = await fetch(`${API_BASE}/v1/auth/me`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Erro de autenticação (${res.status})`);
  }
  return res.json();
}

export async function acceptLgpd(token: string): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/auth/lgpd-accept`, {
    method: "POST",
    headers: authHeaders(token),
  });
  if (!res.ok) {
    throw new Error("Falha ao registrar aceite LGPD.");
  }
}

export async function requestAccessElevation(
  token: string,
  requestedRoleSlug: string,
  justification: string
): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/access-requests`, {
    method: "POST",
    headers: {
      ...authHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ requested_role_slug: requestedRoleSlug, justification }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? "Falha ao solicitar elevação de nível.");
  }
}

export async function fetchConversations(
  token: string,
  impersonateLevel?: number | null
): Promise<ConversationSummary[]> {
  const res = await fetch(`${API_BASE}/v1/conversations`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.items ?? [];
}

export async function fetchConversationMessages(
  token: string,
  conversationId: string,
  impersonateLevel?: number | null
): Promise<ChatMessageItem[]> {
  const res = await fetch(`${API_BASE}/v1/conversations/${conversationId}/messages`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Falha ao carregar histórico da conversa.");
  const data = await res.json();
  return data.items ?? [];
}

export async function saveLocalWebGPUMessage(
  token: string,
  conversationId: string,
  content: string,
  citations: CitationItem[],
  impersonateLevel?: number | null
): Promise<{ id: string }> {
  const res = await fetch(`${API_BASE}/v1/conversations/${conversationId}/messages/save-local`, {
    method: "POST",
    headers: {
      ...authHeaders(token, impersonateLevel),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content, citations }),
  });
  if (!res.ok) {
    throw new Error("Falha ao salvar síntese local.");
  }
  return res.json();
}

export async function flagMessageInaccuracy(
  token: string,
  messageId: string,
  reason: string,
  impersonateLevel?: number | null
): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/feedback/flag`, {
    method: "POST",
    headers: {
      ...authHeaders(token, impersonateLevel),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message_id: messageId, reason }),
  });
  if (!res.ok) {
    throw new Error("Falha ao sinalizar imprecisão.");
  }
}

export async function fetchSignedMediaUrl(
  token: string,
  documentId: string,
  impersonateLevel?: number | null
): Promise<{ url: string; expires_in: number }> {
  const res = await fetch(`${API_BASE}/v1/media/${documentId}/signed-url`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Não foi possível obter URL assinada de mídia.");
  }
  return res.json();
}

export async function fetchKnowledgeGraph(
  token: string,
  impersonateLevel?: number | null
): Promise<KnowledgeGraphData> {
  const res = await fetch(`${API_BASE}/v1/graph`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Falha ao carregar Grafo Vivo.");
  }
  return res.json();
}

export async function fetchAuthorizedSources(
  token: string,
  impersonateLevel?: number | null
): Promise<SourceDocument[]> {
  const res = await fetch(`${API_BASE}/v1/sources`, {
    headers: authHeaders(token, impersonateLevel),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.items ?? [];
}
