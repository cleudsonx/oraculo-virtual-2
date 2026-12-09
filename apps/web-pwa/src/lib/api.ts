import type { PublicBranding, UserProfile } from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function fetchPublicBranding(): Promise<PublicBranding> {
  const res = await fetch(`${API_BASE}/v1/public/branding`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Falha ao carregar configurações de branding.");
  }
  return res.json();
}

export async function fetchMe(token: string, impersonateLevel?: number | null): Promise<UserProfile> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (impersonateLevel !== undefined && impersonateLevel !== null) {
    headers["X-Impersonate-Level"] = String(impersonateLevel);
  }
  const res = await fetch(`${API_BASE}/v1/auth/me`, { headers, cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Erro de autenticação (${res.status})`);
  }
  return res.json();
}

export async function acceptLgpd(token: string): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/auth/lgpd-accept`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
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
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ requested_role_slug: requestedRoleSlug, justification }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? "Falha ao solicitar elevação de nível.");
  }
}
