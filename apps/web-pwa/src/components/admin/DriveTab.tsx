"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";

interface FolderRow {
  id: string;
  drive_folder_id: string;
  name: string;
  min_access_level: number;
  authority_weight: number;
  mirror_drive_acl: boolean;
  sync_enabled: boolean;
}

interface DocRow {
  id: string;
  title: string;
  mime_type: string;
  doc_year: number | null;
  ingestion_status: string;
}

export function DriveTab({ token }: { token: string }) {
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [driveId, setDriveId] = useState("");
  const [name, setName] = useState("");
  const [minLevel, setMinLevel] = useState(10);
  const [authority, setAuthority] = useState(2);
  const [mirrorAcl, setMirrorAcl] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`${API_BASE}/v1/admin/drive/folders`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setFolders(data.folders ?? []);
      setDocs(data.documents ?? []);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/v1/admin/drive/folders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        drive_folder_id: driveId,
        name,
        min_access_level: minLevel,
        authority_weight: authority,
        mirror_drive_acl: mirrorAcl,
      }),
    });
    if (res.ok) {
      setDriveId("");
      setName("");
      load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-accent-blue/30 bg-accent-blue/10 p-4 text-xs text-gray-200">
        <div className="font-semibold text-white">Ingestão Local Custo-Zero (Operador)</div>
        <code className="mt-1 block rounded bg-bg-primary p-2 text-[11px] text-accent-blue">
          python -m worker.ingest_local --folder-path ./meu-drive --folder-id &lt;uuid-da-pasta&gt;
        </code>
      </div>

      <form
        onSubmit={handleSaveFolder}
        className="grid gap-3 rounded-2xl border border-white/10 bg-bg-secondary p-4 text-xs sm:grid-cols-2"
      >
        <input
          required
          value={driveId}
          onChange={(e) => setDriveId(e.target.value)}
          placeholder="Google Drive Folder ID"
          className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        />
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome da Pasta"
          className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        />
        <select
          value={minLevel}
          onChange={(e) => setMinLevel(Number(e.target.value))}
          className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        >
          <option value={10}>Nível Mínimo: 10 (Geral)</option>
          <option value={20}>Nível Mínimo: 20 (Estudante)</option>
          <option value={30}>Nível Mínimo: 30 (Coordenação)</option>
          <option value={100}>Nível Mínimo: 100 (Admin)</option>
        </select>
        <select
          value={authority}
          onChange={(e) => setAuthority(Number(e.target.value))}
          className="rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
        >
          <option value={3}>Autoridade 3 (Oficial/Primária)</option>
          <option value={2}>Autoridade 2 (Complementar)</option>
          <option value={1}>Autoridade 1 (Anotação)</option>
        </select>
        <label className="flex items-center gap-2 text-gray-300">
          <input
            type="checkbox"
            checked={mirrorAcl}
            onChange={(e) => setMirrorAcl(e.target.checked)}
          />
          Espelhar ACL do Google Drive (por e-mail)
        </label>
        <button
          type="submit"
          className="rounded-lg bg-accent-blue px-4 py-2 font-medium text-white"
        >
          Salvar Pasta
        </button>
      </form>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4 text-xs">
        <h3 className="mb-3 text-sm font-semibold text-white">Pastas ({folders.length})</h3>
        <div className="space-y-2">
          {folders.map((f) => (
            <div key={f.id} className="rounded-xl border border-white/10 bg-bg-surface p-3">
              <div className="font-medium text-white">
                {f.name} — ID banco: <code className="text-accent-blue">{f.id}</code>
              </div>
              <div className="text-gray-400">
                Nível {f.min_access_level} • Autoridade {f.authority_weight} • Mirror ACL:{" "}
                {f.mirror_drive_acl ? "Sim" : "Não"}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4 text-xs">
        <h3 className="mb-3 text-sm font-semibold text-white">Documentos Recentes ({docs.length})</h3>
        <div className="space-y-1.5">
          {docs.map((d) => (
            <div key={d.id} className="flex justify-between rounded-lg bg-bg-surface px-3 py-2">
              <span className="text-white">{d.title}</span>
              <span className="text-gray-400">{d.ingestion_status}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
