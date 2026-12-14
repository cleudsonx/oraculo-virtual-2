"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Clock,
  Copy,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { API_BASE } from "@/lib/api";

interface FolderRow {
  id: string;
  drive_folder_id: string;
  name: string;
  min_access_level: number;
  authority_weight: number;
  mirror_drive_acl: boolean;
  sync_enabled: boolean;
  doc_count?: number;
  last_synced_at?: string | null;
}

interface DocRow {
  id: string;
  folder_id: string;
  title: string;
  mime_type: string;
  doc_year: number | null;
  ingestion_status: string;
  error_message?: string | null;
}

interface RemoteDriveFolder {
  id: string;
  name: string;
  web_view_link: string | null;
  shared: boolean;
}

interface BreadcrumbItem {
  id: string | null;
  name: string;
}

type SelectorMode = "explore" | "manual";

function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  return trimmed;
}

function slugifyLocal(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

const LEVEL_BADGE: Record<number, { label: string; cls: string }> = {
  10: { label: "Nível 10 • Geral", cls: "border-white/10 bg-white/5 text-gray-300" },
  20: { label: "Nível 20 • Estudante", cls: "border-accent-blue/30 bg-accent-blue/15 text-accent-blue" },
  30: { label: "Nível 30 • Coordenação", cls: "border-accent-purple/30 bg-accent-purple/15 text-accent-purple" },
  100: { label: "Nível 100 • Admin", cls: "border-amber-500/30 bg-amber-500/15 text-amber-300" },
};

const AUTHORITY_LABEL: Record<number, string> = {
  3: "Oficial (3)",
  2: "Complementar (2)",
  1: "Anotação (1)",
};

const STATUS_STYLE: Record<string, string> = {
  indexed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  processing: "bg-accent-blue/15 text-accent-blue border-accent-blue/30",
  queued: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  error: "bg-red-500/15 text-red-300 border-red-500/30",
  deleted: "bg-white/5 text-gray-500 border-white/10",
};

export function DriveTab({ token }: { token: string }) {
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);

  const [mode, setMode] = useState<SelectorMode>("explore");
  const [isLocalFolder, setIsLocalFolder] = useState(false);

  // Explorador Google Drive
  const [driveConfigured, setDriveConfigured] = useState<boolean | null>(null);
  const [driveDemo, setDriveDemo] = useState(false);
  const [serviceEmail, setServiceEmail] = useState<string | null>(null);
  const [remoteFolders, setRemoteFolders] = useState<RemoteDriveFolder[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([{ id: null, name: "Raiz" }]);

  // Formulário / ACL Config Bar
  const [driveId, setDriveId] = useState("");
  const [name, setName] = useState("");
  const [minLevel, setMinLevel] = useState(10);
  const [authority, setAuthority] = useState(3);
  const [mirrorAcl, setMirrorAcl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Sync / Upload / CLI
  const [syncingFolderId, setSyncingFolderId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [uploadingFolderId, setUploadingFolderId] = useState<string | null>(null);
  const [expandedCliId, setExpandedCliId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetFolderRef = useRef<FolderRow | null>(null);
  const stopSyncRef = useRef(false);

  // Filtro documentos e copy feedback
  const [docFolderFilter, setDocFolderFilter] = useState<string>("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadFolders = useCallback(async () => {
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

  const loadRemoteDrive = useCallback(
    async (parentId: string | null, search: string) => {
      setBrowsing(true);
      setBrowseError(null);
      try {
        const params = new URLSearchParams();
        if (parentId) params.set("parent_id", parentId);
        if (search.trim()) params.set("search", search.trim());
        const qs = params.toString();
        const res = await fetch(`${API_BASE}/v1/admin/drive/browse${qs ? `?${qs}` : ""}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail ?? "Erro ao listar pastas do Google Drive.");
        }
        const data = await res.json();
        setDriveConfigured(Boolean(data.configured));
        setDriveDemo(Boolean(data.demo));
        setServiceEmail(data.service_account_email ?? null);
        setRemoteFolders(data.folders ?? []);
      } catch (err) {
        setBrowseError(err instanceof Error ? err.message : "Erro ao consultar Drive.");
      } finally {
        setBrowsing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadFolders();
    loadRemoteDrive(null, "");
  }, [loadFolders, loadRemoteDrive]);

  const monitoredByDriveId = useMemo(() => {
    const map = new Map<string, FolderRow>();
    for (const f of folders) map.set(f.drive_folder_id, f);
    return map;
  }, [folders]);

  const filteredDocs = useMemo(() => {
    if (docFolderFilter === "all") return docs;
    return docs.filter((d) => d.folder_id === docFolderFilter);
  }, [docFolderFilter, docs]);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const currentParentId = breadcrumbs[breadcrumbs.length - 1]?.id ?? null;

  const handleOpenSubfolder = (rf: RemoteDriveFolder) => {
    setSearchTerm("");
    setBreadcrumbs((prev) => [...prev, { id: rf.id, name: rf.name }]);
    loadRemoteDrive(rf.id, "");
  };

  const handleBreadcrumbClick = (idx: number) => {
    const target = breadcrumbs[idx];
    setBreadcrumbs(breadcrumbs.slice(0, idx + 1));
    loadRemoteDrive(target.id, "");
  };

  const handleSelectRemoteFolder = (rf: RemoteDriveFolder) => {
    const existing = monitoredByDriveId.get(rf.id);
    setIsLocalFolder(false);
    setDriveId(rf.id);
    setName(existing?.name ?? rf.name);
    if (existing) {
      setMinLevel(existing.min_access_level);
      setAuthority(existing.authority_weight);
      setMirrorAcl(existing.mirror_drive_acl);
    }
    setFeedback(`Pasta "${rf.name}" selecionada. Ajuste o nível ACL e clique em Salvar Pasta.`);
  };

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawTrimmed = driveId.trim();
    const resolvedId = isLocalFolder
      ? rawTrimmed || `local:${slugifyLocal(name) || Date.now()}`
      : rawTrimmed;

    if (!resolvedId || !name.trim()) return;

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/v1/admin/drive/folders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          drive_folder_id: resolvedId,
          name: name.trim(),
          min_access_level: minLevel,
          authority_weight: authority,
          mirror_drive_acl: isLocalFolder ? false : mirrorAcl,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail ?? "Falha ao salvar pasta.");
      }
      setDriveId("");
      setName("");
      setFeedback("Pasta salva. Clique em 'Sincronizar Agora' abaixo para indexar os documentos.");
      await loadFolders();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Erro ao salvar pasta.");
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFolder = async (folder: FolderRow) => {
    setSyncingFolderId(folder.id);
    setFeedback(null);
    stopSyncRef.current = false;

    let totalIndexed = 0;
    let totalOcr = 0;
    let totalSkipped = 0;
    let totalErrors = 0;
    let totalUnsupported = 0;
    let batch = 0;
    let lastPending = 0;
    let haltedAntiLoop = false;

    try {
      while (!stopSyncRef.current && batch < 50) {
        batch += 1;
        const res = await fetch(`${API_BASE}/v1/admin/drive/folders/${folder.id}/sync`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.detail ?? "Falha ao sincronizar pasta.");
        }

        const batchIndexed = Number(data.indexed ?? 0);
        const batchOcr = Number(data.ocr_used ?? 0);
        const batchSkipped = Number(data.skipped ?? 0);
        const batchErrors = Number(data.errors ?? 0);
        const batchUnsupported = Number(data.unsupported ?? 0);
        const pending = Number(data.pending ?? 0);

        totalIndexed += batchIndexed;
        totalOcr += batchOcr;
        totalSkipped += batchSkipped;
        totalErrors += batchErrors;
        totalUnsupported = batchUnsupported;
        lastPending = pending;

        await loadFolders();

        if (pending > 0 && !stopSyncRef.current) {
          if (batchIndexed === 0 && batchSkipped === 0) {
            haltedAntiLoop = true;
            break;
          }
          const latestTitle =
            Array.isArray(data.processed_titles) && data.processed_titles.length > 0
              ? ` • Último: ${data.processed_titles[data.processed_titles.length - 1]}`
              : "";
          setFeedback(
            `Sincronizando "${folder.name}" (lote ${batch}): ${totalIndexed} indexado(s), ${pending} pendente(s)...${latestTitle}`
          );
        } else {
          break;
        }
      }

      const parts = [
        `${totalIndexed} indexado(s)`,
        ...(totalOcr > 0 ? [`${totalOcr} via OCR`] : []),
        `${totalSkipped} sem alterações`,
        `${totalErrors} erro(s)`,
        ...(totalUnsupported > 0 ? [`${totalUnsupported} formato(s) ignorado(s)`] : []),
      ];
      const suffix = stopSyncRef.current
        ? ` • Interrompido pelo usuário (${lastPending} pendente(s)).`
        : haltedAntiLoop
          ? ` • Interrompido após falha recorrente no lote (${lastPending} pendente(s)).`
          : lastPending > 0
            ? ` • ${lastPending} pendente(s) (limite de lotes por execução atingido).`
            : ".";
      setFeedback(`Sync "${folder.name}" (${batch} lote(s)): ${parts.join(", ")}${suffix}`);
    } catch (err) {
      const prefix = batch > 1 ? `Após ${totalIndexed} indexado(s): ` : "";
      setFeedback(`${prefix}${err instanceof Error ? err.message : "Erro ao sincronizar pasta."}`);
    } finally {
      stopSyncRef.current = false;
      setSyncingFolderId(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/v1/admin/drive/sync-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail ?? "Falha no sync geral.");
      }
      const results = Array.isArray(data.results) ? data.results : [];
      let totalIndexed = 0;
      let totalOcr = 0;
      let totalErrors = 0;
      let totalPending = 0;
      const folderErrors: string[] = [];
      for (const r of results) {
        if (r?.error) {
          folderErrors.push(`${r.folder_name ?? "Pasta"}: ${r.error}`);
        } else {
          totalIndexed += Number(r?.indexed ?? 0);
          totalOcr += Number(r?.ocr_used ?? 0);
          totalErrors += Number(r?.errors ?? 0);
          totalPending += Number(r?.pending ?? 0);
        }
      }
      const summaryParts = [
        `${totalIndexed} indexado(s)`,
        ...(totalOcr > 0 ? [`${totalOcr} via OCR`] : []),
        `${totalErrors} erro(s)`,
        ...(totalPending > 0 ? [`${totalPending} pendente(s)`] : []),
      ];
      const errNote = folderErrors.length > 0 ? ` | Alertas: ${folderErrors.join(" ; ")}` : "";
      setFeedback(
        `Sync geral (${data.synced_folders ?? results.length} pasta(s)): ${summaryParts.join(", ")}.${errNote}`
      );
      await loadFolders();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Erro no sync geral.");
    } finally {
      setSyncingAll(false);
    }
  };

  const triggerUploadForFolder = (folder: FolderRow) => {
    uploadTargetFolderRef.current = folder;
    uploadInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetFolder = uploadTargetFolderRef.current;
    e.target.value = "";
    if (!file || !targetFolder) return;

    setUploadingFolderId(targetFolder.id);
    setFeedback(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_BASE}/v1/admin/drive/folders/${targetFolder.id}/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail ?? "Falha ao enviar arquivo.");
      }
      setFeedback(
        `Arquivo "${file.name}" (${data.status}): ${data.chunks ?? 0} chunk(s) indexados em "${targetFolder.name}".`
      );
      await loadFolders();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Erro no upload.");
    } finally {
      setUploadingFolderId(null);
    }
  };

  const handleToggleSync = async (folder: FolderRow) => {
    await fetch(`${API_BASE}/v1/admin/drive/folders/${folder.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ sync_enabled: !folder.sync_enabled }),
    });
    loadFolders();
  };

  const handleDeleteFolder = async (folder: FolderRow) => {
    if (!window.confirm(`Remover "${folder.name}" da lista de monitoramento?`)) return;
    await fetch(`${API_BASE}/v1/admin/drive/folders/${folder.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    loadFolders();
  };

  return (
    <div className="space-y-6 text-xs">
      <input
        ref={uploadInputRef}
        type="file"
        accept=".pdf,.docx,.md,.txt,.jpg,.jpeg,.png,.webp"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Cabeçalho Seletor de Fontes */}
      <section className="space-y-4 rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Selecionar Pasta para Ingestão &amp; ACL</h3>
            <p className="text-[11px] text-gray-400">
              Navegue diretamente pelo Google Drive compartilhado ou cole o link/pasta local.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-white/10 bg-bg-primary p-1">
            <button
              type="button"
              onClick={() => setMode("explore")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                mode === "explore"
                  ? "bg-accent-blue text-white"
                  : "text-gray-400 hover:text-gray-200"
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Explorar Google Drive
            </button>
            <button
              type="button"
              onClick={() => setMode("manual")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                mode === "manual"
                  ? "bg-accent-purple text-white"
                  : "text-gray-400 hover:text-gray-200"
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              Link do Drive / Pasta Local
            </button>
          </div>
        </div>

        {/* Modo 1: Explorador Interativo Google Drive */}
        {mode === "explore" && (
          <div className="space-y-3 rounded-xl border border-white/10 bg-bg-primary/60 p-3.5">
            {serviceEmail && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-blue/25 bg-accent-blue/10 px-3 py-2 text-[11px]">
                <div className="flex items-center gap-2 text-gray-200">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                  <span>
                    {driveDemo ? "Modo Demo • " : ""}Compartilhe suas pastas no Drive com:{" "}
                    <code className="font-semibold text-white">{serviceEmail}</code>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("svc-email", serviceEmail)}
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-bg-secondary px-2 py-1 text-[10px] text-gray-200 hover:bg-white/10"
                >
                  {copiedKey === "svc-email" ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedKey === "svc-email" ? "Copiado" : "Copiar e-mail"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-500" />
                <input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      loadRemoteDrive(currentParentId, searchTerm);
                    }
                  }}
                  placeholder="Buscar pasta no Google Drive..."
                  className="w-full rounded-lg border border-white/10 bg-bg-secondary py-2 pl-8 pr-3 text-white placeholder-gray-500 focus:border-accent-blue focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => loadRemoteDrive(currentParentId, searchTerm)}
                disabled={browsing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-bg-secondary px-3 py-2 text-gray-200 hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${browsing ? "animate-spin" : ""}`} />
                Atualizar
              </button>
            </div>

            {/* Breadcrumb */}
            <div className="flex flex-wrap items-center gap-1 text-[11px] text-gray-400">
              {breadcrumbs.map((bc, idx) => (
                <span key={`${bc.id ?? "root"}-${idx}`} className="inline-flex items-center gap-1">
                  {idx > 0 && <ChevronRight className="h-3 w-3 text-gray-600" />}
                  <button
                    type="button"
                    onClick={() => handleBreadcrumbClick(idx)}
                    className={`rounded px-1.5 py-0.5 hover:bg-white/5 ${
                      idx === breadcrumbs.length - 1 ? "font-semibold text-white" : "text-gray-400"
                    }`}
                  >
                    {bc.name}
                  </button>
                </span>
              ))}
            </div>

            {browseError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-red-300">
                {browseError}
              </div>
            )}

            {driveConfigured === false ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                Credencial do Google Drive (`GOOGLE_DRIVE_CREDENTIALS_JSON_B64`) não configurada
                neste servidor. Use a aba <strong>Link do Drive / Pasta Local</strong> ao lado para
                cadastrar pelo link ou pasta local.
              </div>
            ) : remoteFolders.length === 0 ? (
              <div className="rounded-xl border border-white/5 bg-bg-secondary/60 p-4 text-center text-gray-400">
                {browsing ? "Consultando Google Drive..." : "Nenhuma subpasta encontrada aqui."}
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {remoteFolders.map((rf) => {
                  const isMonitored = monitoredByDriveId.has(rf.id);
                  const isSelected = extractDriveFolderId(driveId) === rf.id;
                  return (
                    <div
                      key={rf.id}
                      className={`flex flex-col justify-between gap-2 rounded-xl border p-3 transition ${
                        isSelected
                          ? "border-accent-blue bg-accent-blue/10"
                          : "border-white/10 bg-bg-secondary hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Folder className="h-4 w-4 shrink-0 text-accent-blue" />
                          <span className="truncate font-medium text-white" title={rf.name}>
                            {rf.name}
                          </span>
                        </div>
                        {isMonitored && (
                          <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            Monitorada
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1.5 border-t border-white/5 pt-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSubfolder(rf)}
                          className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-gray-300 hover:bg-white/5"
                        >
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectRemoteFolder(rf)}
                          className="rounded-lg bg-accent-blue/20 px-2.5 py-1 text-[11px] font-medium text-accent-blue hover:bg-accent-blue/30"
                        >
                          Selecionar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Modo 2: Link do Google Drive ou Pasta Local */}
        {mode === "manual" && (
          <div className="space-y-3 rounded-xl border border-white/10 bg-bg-primary/60 p-3.5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsLocalFolder(false);
                  if (driveId.startsWith("local:")) setDriveId("");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 ${
                  !isLocalFolder
                    ? "border-accent-blue bg-accent-blue/15 text-accent-blue"
                    : "border-white/10 text-gray-400"
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
                Colar Link / ID do Google Drive
              </button>
              <button
                type="button"
                onClick={() => setIsLocalFolder(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 ${
                  isLocalFolder
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-white/10 text-gray-400"
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                Pasta Local / Upload Direto
              </button>
            </div>
          </div>
        )}

        {/* Barra de Configuração ACL + Salvar */}
        <form onSubmit={handleSaveFolder} className="grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
          {!isLocalFolder && (
            <div>
              <label className="mb-1 block text-[11px] text-gray-400">
                Link ou ID da Pasta no Google Drive (preserva resourcekey)
              </label>
              <input
                required
                value={driveId}
                onChange={(e) => setDriveId(e.target.value)}
                placeholder="Cole https://drive.google.com/drive/folders/... ou o ID"
                className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white focus:border-accent-blue focus:outline-none"
              />
            </div>
          )}

          <div className={isLocalFolder ? "sm:col-span-2" : ""}>
            <label className="mb-1 block text-[11px] text-gray-400">Nome da Pasta no Acervo</label>
            <input
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (isLocalFolder) {
                  const s = slugifyLocal(e.target.value);
                  setDriveId(s ? `local:${s}` : "");
                }
              }}
              placeholder="Ex.: Obras Doutrinárias Oficiais"
              className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white focus:border-accent-blue focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-gray-400">Nível Mínimo de Acesso (ACL)</label>
            <select
              value={minLevel}
              onChange={(e) => setMinLevel(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
            >
              <option value={10}>Nível 10 — Geral / Visitante</option>
              <option value={20}>Nível 20 — Estudante / Pesquisador</option>
              <option value={30}>Nível 30 — Coordenação / Instrutor</option>
              <option value={100}>Nível 100 — Administrador</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-gray-400">Peso de Autoridade na Busca</label>
            <select
              value={authority}
              onChange={(e) => setAuthority(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-bg-primary px-3 py-2 text-white"
            >
              <option value={3}>Autoridade 3 — Oficial / Primária (+24%)</option>
              <option value={2}>Autoridade 2 — Complementar (+12%)</option>
              <option value={1}>Autoridade 1 — Anotação / Rascunho</option>
            </select>
          </div>

          {!isLocalFolder ? (
            <label className="flex items-center gap-2 text-gray-300">
              <input
                type="checkbox"
                checked={mirrorAcl}
                onChange={(e) => setMirrorAcl(e.target.checked)}
              />
              Espelhar ACL do Google Drive (restrito por e-mail membro)
            </label>
          ) : (
            <div className="flex items-center text-[11px] text-gray-400">
              Identificador gerado: <code className="ml-1 text-emerald-300">{driveId || "local:..."}</code>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent-blue px-4 py-2.5 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
          >
            <FolderPlus className="h-4 w-4" />
            {saving ? "Salvando..." : "Salvar Pasta para Indexação"}
          </button>
        </form>

        {feedback && (
          <div className="rounded-lg border border-accent-blue/30 bg-accent-blue/10 px-3 py-2 text-accent-blue">
            {feedback}
          </div>
        )}
      </section>

      {/* Pastas Monitoradas */}
      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">
            Pastas Monitoradas ({folders.length})
          </h3>
          {folders.length > 0 && (
            <button
              type="button"
              disabled={syncingAll}
              onClick={handleSyncAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-blue px-3.5 py-1.5 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? "animate-spin" : ""}`} />
              {syncingAll ? "Sincronizando Todas..." : "Sincronizar Todas"}
            </button>
          )}
        </div>

        {folders.length === 0 ? (
          <p className="rounded-xl border border-white/5 bg-bg-primary/40 p-4 text-center text-gray-400">
            Nenhuma pasta cadastrada ainda. Selecione uma pasta acima para iniciar a ingestão.
          </p>
        ) : (
          <div className="space-y-3">
            {folders.map((f) => {
              const lvl = LEVEL_BADGE[f.min_access_level] ?? {
                label: `Nível ${f.min_access_level}`,
                cls: "border-white/10 bg-white/5 text-gray-300",
              };
              const isSyncing = syncingFolderId === f.id;
              const isUploading = uploadingFolderId === f.id;
              const cliCmd = `python -m worker.ingest_local --folder-path ./meu-drive --folder-id ${f.id}`;
              return (
                <div
                  key={f.id}
                  className="space-y-2.5 rounded-xl border border-white/10 bg-bg-surface p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">{f.name}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${lvl.cls}`}>
                          <Shield className="mr-1 inline h-2.5 w-2.5" />
                          {lvl.label}
                        </span>
                        <span className="rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                          {AUTHORITY_LABEL[f.authority_weight] ?? `Autoridade ${f.authority_weight}`}
                        </span>
                        <span className="rounded-full border border-white/10 bg-bg-primary px-2 py-0.5 text-[10px] text-gray-300">
                          {f.doc_count ?? 0} doc(s)
                        </span>
                        {f.mirror_drive_acl && (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                            ACL Espelhada
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-gray-400">
                        <span>
                          Drive/Ref: <code>{f.drive_folder_id}</code>
                        </span>
                        {f.last_synced_at && (
                          <span className="inline-flex items-center gap-1 text-gray-400">
                            <Clock className="h-3 w-3" />
                            Último sync: {new Date(f.last_synced_at).toLocaleString("pt-BR")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!f.drive_folder_id.startsWith("local:") && (
                        <>
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={() => handleSyncFolder(f)}
                            className="inline-flex items-center gap-1 rounded-lg bg-accent-blue/20 px-2.5 py-1 text-[11px] font-medium text-accent-blue hover:bg-accent-blue/30 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
                            {isSyncing ? "Sincronizando..." : "Sincronizar Agora"}
                          </button>
                          {isSyncing && (
                            <button
                              type="button"
                              onClick={() => {
                                stopSyncRef.current = true;
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
                            >
                              Parar
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => triggerUploadForFolder(f)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-bg-primary px-2.5 py-1 text-[11px] text-gray-200 hover:bg-white/10 disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" />
                        {isUploading ? "Enviando..." : "Upload PDF/DOCX/IMG"}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleSync(f)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
                          f.sync_enabled
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : "border-white/10 bg-bg-primary text-gray-400"
                        }`}
                      >
                        {f.sync_enabled ? (
                          <>
                            <Play className="h-3 w-3" /> Sync Ativo
                          </>
                        ) : (
                          <>
                            <Pause className="h-3 w-3" /> Pausado
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedCliId((prev) => (prev === f.id ? null : f.id))}
                        className="rounded-lg border border-white/10 p-1.5 text-gray-400 hover:bg-white/5 hover:text-gray-200"
                        title="Comando CLI Local (áudio/OCR pesado)"
                      >
                        <Terminal className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteFolder(f)}
                        className="rounded-lg border border-red-500/20 p-1.5 text-red-300 hover:bg-red-500/10"
                        title="Remover pasta"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {expandedCliId === f.id && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-bg-primary px-3 py-2">
                      <code className="truncate text-[11px] text-accent-blue">{cliCmd}</code>
                      <button
                        type="button"
                        onClick={() => copyText(`cli-${f.id}`, cliCmd)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-bg-secondary px-2.5 py-1 text-[10px] text-gray-200 hover:bg-white/10"
                      >
                        {copiedKey === `cli-${f.id}` ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === `cli-${f.id}` ? "Comando copiado" : "Copiar ingest_local.py"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Documentos Recentes */}
      <section className="rounded-2xl border border-white/10 bg-bg-secondary p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">
            Documentos Indexados / Recentes ({filteredDocs.length})
          </h3>
          {folders.length > 0 && (
            <select
              value={docFolderFilter}
              onChange={(e) => setDocFolderFilter(e.target.value)}
              className="rounded-lg border border-white/10 bg-bg-primary px-2.5 py-1 text-[11px] text-gray-300"
            >
              <option value="all">Todas as pastas</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {filteredDocs.length === 0 ? (
          <p className="text-center text-gray-500">Nenhum documento indexado para o filtro atual.</p>
        ) : (
          <div className="space-y-1.5">
            {filteredDocs.map((d) => {
              const stCls = STATUS_STYLE[d.ingestion_status] ?? STATUS_STYLE.deleted;
              return (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg-surface px-3 py-2"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-white">{d.title}</span>
                    {d.doc_year && <span className="ml-2 text-gray-400">({d.doc_year})</span>}
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${stCls}`}>
                    {d.ingestion_status}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
