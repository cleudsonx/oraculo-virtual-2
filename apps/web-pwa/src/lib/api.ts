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

type TokenRefresher = (forceRefresh?: boolean) => Promise<string | null>;
let _tokenRefresher: TokenRefresher | null = null;

export function setTokenRefresher(fn: TokenRefresher | null): void {
  _tokenRefresher = fn;
}

export function authHeaders(token: string, impersonateLevel?: number | null): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (impersonateLevel !== undefined && impersonateLevel !== null) {
    headers["X-Impersonate-Level"] = String(impersonateLevel);
  }
  return headers;
}

export async function apiFetch(
  input: string,
  init: RequestInit = {},
  token?: string | null,
  impersonateLevel?: number | null
): Promise<Response> {
  const makeInit = (activeToken?: string | null): RequestInit => {
    const mergedHeaders = new Headers(init.headers ?? {});
    if (activeToken) {
      mergedHeaders.set("Authorization", `Bearer ${activeToken}`);
    }
    if (impersonateLevel !== undefined && impersonateLevel !== null) {
      mergedHeaders.set("X-Impersonate-Level", String(impersonateLevel));
    }
    return { ...init, headers: mergedHeaders };
  };

  let activeToken = token ?? null;
  if (_tokenRefresher) {
    const current = await _tokenRefresher(false).catch(() => null);
    if (current) activeToken = current;
  }

  let res = await fetch(input, makeInit(activeToken));
  if (res.status === 401 && _tokenRefresher) {
    const refreshed = await _tokenRefresher(true).catch(() => null);
    if (refreshed) {
      res = await fetch(input, makeInit(refreshed));
    }
  }
  return res;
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
  const res = await apiFetch(`${API_BASE}/v1/auth/lgpd-accept`, { method: "POST" }, token);
  if (!res.ok) {
    throw new Error("Falha ao registrar aceite LGPD.");
  }
}

export async function requestAccessElevation(
  token: string,
  requestedRoleSlug: string,
  justification: string
): Promise<void> {
  const res = await apiFetch(
    `${API_BASE}/v1/access-requests`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requested_role_slug: requestedRoleSlug, justification }),
    },
    token
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? "Falha ao solicitar elevação de nível.");
  }
}

export async function fetchConversations(
  token: string,
  impersonateLevel?: number | null
): Promise<ConversationSummary[]> {
  const res = await apiFetch(`${API_BASE}/v1/conversations`, { cache: "no-store" }, token, impersonateLevel);
  if (!res.ok) return [];
  const data = await res.json();
  return data.items ?? [];
}

export async function fetchConversationMessages(
  token: string,
  conversationId: string,
  impersonateLevel?: number | null
): Promise<ChatMessageItem[]> {
  const res = await apiFetch(
    `${API_BASE}/v1/conversations/${conversationId}/messages`,
    { cache: "no-store" },
    token,
    impersonateLevel
  );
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
  const res = await apiFetch(
    `${API_BASE}/v1/conversations/${conversationId}/messages/save-local`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, citations }),
    },
    token,
    impersonateLevel
  );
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
  const res = await apiFetch(
    `${API_BASE}/v1/feedback/flag`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: messageId, reason }),
    },
    token,
    impersonateLevel
  );
  if (!res.ok) {
    throw new Error("Falha ao sinalizar imprecisão.");
  }
}

export async function fetchSignedMediaUrl(
  token: string,
  documentId: string,
  impersonateLevel?: number | null
): Promise<{ url: string; expires_in: number }> {
  const res = await apiFetch(
    `${API_BASE}/v1/media/${documentId}/signed-url`,
    { cache: "no-store" },
    token,
    impersonateLevel
  );
  if (!res.ok) {
    throw new Error("Não foi possível obter URL assinada de mídia.");
  }
  return res.json();
}

export async function fetchKnowledgeGraph(
  token: string,
  impersonateLevel?: number | null
): Promise<KnowledgeGraphData> {
  const res = await apiFetch(`${API_BASE}/v1/graph`, { cache: "no-store" }, token, impersonateLevel);
  if (!res.ok) {
    throw new Error("Falha ao carregar Grafo Vivo.");
  }
  return res.json();
}

export async function fetchAuthorizedSources(
  token: string,
  impersonateLevel?: number | null
): Promise<SourceDocument[]> {
  const res = await apiFetch(`${API_BASE}/v1/sources`, { cache: "no-store" }, token, impersonateLevel);
  if (!res.ok) return [];
  const data = await res.json();
  return data.items ?? [];
}
