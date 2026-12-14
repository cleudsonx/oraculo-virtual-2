"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Shield, UserCheck, UserPlus, UserX, X } from "lucide-react";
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

const USER_STATUS_CLS: Record<string, string> = {
  active: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  whitelisted: "border-accent-blue/30 bg-accent-blue/15 text-accent-blue",
  pending: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  revoked: "border-red-500/30 bg-red-500/15 text-red-300",
};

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
    <div className="space-y-5 text-xs">
      <form
        onSubmit={handleWhitelist}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
      >
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-[11px] text-gray-400">Pré-autorizar E-mail (Whitelist)</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="usuario@dominio.com"
            className="w-full rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-xs text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-gray-400">Perfil</label>
          <select
            value={roleSlug}
            onChange={(e) => setRoleSlug(e.target.value)}
            className="rounded-xl border border-white/10 bg-bg-primary px-3 py-2 text-xs text-white"
          >
            <option value="geral">Geral (10)</option>
            <option value="estudante">Estudante (20)</option>
            <option value="coordenacao">Coordenação (30)</option>
            <option value="admin">Admin (100)</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent-blue px-4 py-2 text-xs font-medium text-white transition hover:opacity-90"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Adicionar Whitelist
        </button>
        {msg && <span className="text-xs text-emerald-300">{msg}</span>}
      </form>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-white">Solicitações de Elevação ({requests.length})</h3>
        {requests.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-bg-secondary p-4 text-center text-gray-500">
            Nenhuma solicitação registrada.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {requests.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-white">{r.user_email}</span>
                    <span className="rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                      {r.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-accent-blue">
                    Solicitado: {r.requested_role_slug}
                  </div>
                  {r.justification && <p className="mt-1.5 text-gray-400">{r.justification}</p>}
                </div>
                {r.status === "pending" && (
                  <div className="flex gap-2 border-t border-white/5 pt-2.5">
                    <button
                      type="button"
                      onClick={() => handleReview(r.id, "approved")}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-medium text-white hover:opacity-90"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Aprovar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(r.id, "rejected")}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-red-600/80 px-3 py-1.5 font-medium text-white hover:opacity-90"
                    >
                      <X className="h-3.5 w-3.5" />
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-white">Usuários ({users.length})</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {users.map((u) => {
            const stCls = USER_STATUS_CLS[u.status] ?? "border-white/10 bg-white/5 text-gray-300";
            return (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-bg-secondary p-4"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white" title={u.email}>
                    {u.email}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                      <Shield className="h-2.5 w-2.5 text-accent-blue" />
                      {u.role_label} ({u.access_level})
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${stCls}`}>
                      {u.status}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleStatusToggle(u)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-bg-primary px-3 py-1.5 text-gray-200 hover:bg-white/10"
                >
                  {u.status === "revoked" ? (
                    <>
                      <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                      Reativar
                    </>
                  ) : (
                    <>
                      <UserX className="h-3.5 w-3.5 text-red-400" />
                      Revogar
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
