"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";

interface AdminUser {
  id: string;
  email: string;
  full_name: string | null;
  status: string;
  role_slug: string;
  role_label: string;
  access_level: number;
}

interface AdminAccessReq {
  id: string;
  user_email: string;
  requested_role_slug: string;
  justification: string | null;
  status: string;
}

export function UsersTab({ token }: { token: string }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [requests, setRequests] = useState<AdminAccessReq[]>([]);
  const [email, setEmail] = useState("");
  const [roleSlug, setRoleSlug] = useState("estudante");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`${API_BASE}/v1/admin/users`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setUsers(data.users ?? []);
      setRequests(data.access_requests ?? []);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleWhitelist = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch(`${API_BASE}/v1/admin/users/whitelist`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, role_slug: roleSlug }),
    });
    if (res.ok) {
      setEmail("");
      setMsg("Usuário pré-autorizado na Whitelist.");
      load();
    }
  };

  const handleStatusToggle = async (u: AdminUser) => {
    const nextStatus = u.status === "revoked" ? "active" : "revoked";
    await fetch(`${API_BASE}/v1/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    load();
  };

  const handleReview = async (reqId: string, decision: "approved" | "rejected") => {
    await fetch(`${API_BASE}/v1/admin/access-requests/${reqId}/review`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    load();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleWhitelist}
        className="flex flex-wrap items-end gap-2 rounded-2xl border border-white/10 bg-bg-secondary p-4"
      >
        <div className="flex-1 min-w-[200px]">
          <label className="mb-1 block text-xs text-gray-400">E-mail para Whitelist</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="usuario@dominio.com"
            className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-xs text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-gray-400">Perfil</label>
          <select
            value={roleSlug}
            onChange={(e) => setRoleSlug(e.target.value)}
            className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-xs text-white"
          >
            <option value="geral">Geral (10)</option>
            <option value="estudante">Estudante (20)</option>
            <option value="coordenacao">Coordenação (30)</option>
            <option value="admin">Admin (100)</option>
          </select>
        </div>
        <button
          type="submit"
          className="rounded-lg bg-accent-blue px-4 py-2 text-xs font-medium text-white"
        >
          Adicionar Whitelist
        </button>
        {msg && <span className="text-xs text-emerald-300">{msg}</span>}
      </form>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <h3 className="mb-3 text-sm font-semibold text-white">Solicitações de Elevação</h3>
        <div className="space-y-2 text-xs">
          {requests.length === 0 && <p className="text-gray-500">Nenhuma solicitação registrada.</p>}
          {requests.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-bg-surface p-3"
            >
              <div>
                <div className="font-medium text-white">
                  {r.user_email} → {r.requested_role_slug} ({r.status})
                </div>
                {r.justification && <div className="text-gray-400">{r.justification}</div>}
              </div>
              {r.status === "pending" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleReview(r.id, "approved")}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-white"
                  >
                    Aprovar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReview(r.id, "rejected")}
                    className="rounded-lg bg-red-600 px-3 py-1 text-white"
                  >
                    Rejeitar
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <h3 className="mb-3 text-sm font-semibold text-white">Usuários ({users.length})</h3>
        <div className="space-y-2 text-xs">
          {users.map((u) => (
            <div
              key={u.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-bg-surface p-3"
            >
              <div>
                <div className="font-medium text-white">{u.email}</div>
                <div className="text-gray-400">
                  {u.role_label} (nível {u.access_level}) • status: {u.status}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleStatusToggle(u)}
                className="rounded-lg border border-white/10 px-3 py-1 text-gray-200 hover:bg-white/5"
              >
                {u.status === "revoked" ? "Reativar" : "Revogar"}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
