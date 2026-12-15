from __future__ import annotations

import asyncio
import base64
import json
import logging
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.core.security import AuthContext, require_admin
from app.db.models import (
    AccessRequest,
    AuditFlag,
    AuditLog,
    Document,
    DriveFolder,
    GlossaryTerm,
    Message,
    QuotaUsageDaily,
    RegressionTest,
    Role,
    SemanticCache,
    SystemSetting,
    User,
)
from app.db.session import get_db
from app.rag.embedder import get_query_embedder
from app.rag.expander import expand_query_with_glossary
from app.rag.extractive_composer import compose_extractive_answer
from app.rag.retriever import retrieve_hybrid
from app.rag.semantic_cache import invalidate_semantic_cache
from app.services.ingestion import (
    ingest_bytes_into_folder,
    normalize_drive_folder_ref,
    rebuild_knowledge_graph,
    sync_drive_folder,
)

router = APIRouter(prefix="/v1/admin", tags=["admin"])
logger = logging.getLogger(__name__)


def _log_admin_action(
    db: AsyncSession,
    auth: AuthContext,
    action: str,
    target_ref: str | None = None,
    payload: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLog(
            actor_user_id=auth.user.id,
            action=action,
            target_ref=target_ref,
            payload=payload or {},
        )
    )


# --- Schemas ---

class WhitelistUserRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    full_name: str | None = None
    role_slug: str = "estudante"


class UpdateUserRequest(BaseModel):
    role_slug: str | None = None
    status: Literal["active", "pending", "revoked", "whitelisted"] | None = None
    custom_daily_workers_ai_cap: int | None = None


class ReviewAccessRequest(BaseModel):
    decision: Literal["approved", "rejected"]


class DriveFolderUpsert(BaseModel):
    drive_folder_id: str = Field(..., min_length=1, max_length=255)
    name: str = Field(..., min_length=1, max_length=255)
    min_access_level: int = Field(default=10, ge=0, le=100)
    authority_weight: int = Field(default=2, ge=1, le=3)
    mirror_drive_acl: bool = False
    sync_enabled: bool = True


class DriveFolderPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    min_access_level: int | None = Field(default=None, ge=0, le=100)
    authority_weight: int | None = Field(default=None, ge=1, le=3)
    mirror_drive_acl: bool | None = None
    sync_enabled: bool | None = None


class UpdateRoleCapsRequest(BaseModel):
    daily_extractive_cap: int = Field(..., ge=0, le=100000)
    daily_workers_ai_cap: int = Field(..., ge=0, le=100000)


class SynthesisPolicyRequest(BaseModel):
    prefer_webgpu: bool = True
    enable_workers_ai_fallback: bool = True
    semantic_cache_enabled: bool = True


class PinSemanticCacheRequest(BaseModel):
    effective_level: int = Field(..., ge=0, le=100)
    rigor_mode: Literal["canonical", "synthesis"] = "canonical"
    gem_slug: Literal[
        "oraculo_literal",
        "tutor_estudo",
        "comparador_versoes",
        "estruturador_roteiros",
    ] = "oraculo_literal"
    question_text: str = Field(..., min_length=3, max_length=2000)
    answer_markdown: str = Field(..., min_length=1, max_length=32000)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    flag_id: UUID | None = None


class GlossaryTermRequest(BaseModel):
    canonical_term: str = Field(..., min_length=1, max_length=255)
    variants: list[str] = Field(default_factory=list)
    definition: str = Field(..., min_length=3, max_length=4000)
    active: bool = True


class RegressionTestCreate(BaseModel):
    question: str = Field(..., min_length=3, max_length=2000)
    expected_keywords: list[str] = Field(default_factory=list)
    required_doc_ids: list[UUID] = Field(default_factory=list)
    rigor_mode: Literal["canonical", "synthesis"] = "canonical"


class WhiteLabelUpdateRequest(BaseModel):
    white_label: dict[str, Any]
    entry_policy: dict[str, Any] | None = None


# --- Aba 1: Usuários & Aprovações ---

@router.get("/users")
async def list_users(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    users = (await db.execute(select(User).order_by(User.created_at.desc()))).scalars().all()
    requests = (
        await db.execute(select(AccessRequest).order_by(AccessRequest.created_at.desc()))
    ).scalars().all()
    roles = (await db.execute(select(Role).order_by(Role.access_level.asc()))).scalars().all()

    role_by_id = {r.id: r for r in roles}
    user_by_id = {u.id: u for u in users}

    return {
        "roles": [
            {
                "id": r.id,
                "slug": r.slug,
                "label": r.label,
                "access_level": r.access_level,
                "daily_extractive_cap": r.daily_extractive_cap,
                "daily_workers_ai_cap": r.daily_workers_ai_cap,
                "is_admin": r.is_admin,
            }
            for r in roles
        ],
        "users": [
            {
                "id": str(u.id),
                "email": u.email,
                "full_name": u.full_name,
                "status": u.status,
                "role_slug": u.role.slug,
                "role_label": u.role.label,
                "access_level": u.role.access_level,
                "custom_daily_workers_ai_cap": u.custom_daily_workers_ai_cap,
                "created_at": u.created_at.isoformat(),
            }
            for u in users
        ],
        "access_requests": [
            {
                "id": str(ar.id),
                "user_email": user_by_id[ar.user_id].email if ar.user_id in user_by_id else "",
                "requested_role_slug": role_by_id[ar.requested_role_id].slug
                if ar.requested_role_id in role_by_id
                else "",
                "justification": ar.justification,
                "status": ar.status,
                "created_at": ar.created_at.isoformat(),
            }
            for ar in requests
        ],
    }


@router.post("/users/whitelist", status_code=status.HTTP_201_CREATED)
async def whitelist_user(
    body: WhitelistUserRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    email = body.email.strip().lower()
    role = (await db.execute(select(Role).where(Role.slug == body.role_slug))).scalar_one_or_none()
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role não encontrada.")

    existing = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if existing is not None:
        existing.role_id = role.id
        if body.full_name:
            existing.full_name = body.full_name
        if existing.status == "revoked":
            existing.status = "whitelisted" if existing.firebase_uid is None else "active"
        user = existing
    else:
        user = User(
            email=email,
            full_name=body.full_name,
            role_id=role.id,
            status="whitelisted",
        )
        db.add(user)

    _log_admin_action(db, auth, "user_whitelisted", email, {"role_slug": role.slug})
    await db.commit()
    await db.refresh(user)
    return {"id": str(user.id), "email": user.email, "status": user.status, "role_slug": role.slug}


@router.patch("/users/{user_id}")
async def update_user(
    user_id: UUID,
    body: UpdateUserRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuário não encontrado.")

    if body.role_slug is not None:
        role = (await db.execute(select(Role).where(Role.slug == body.role_slug))).scalar_one_or_none()
        if role is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role não encontrada.")
        user.role_id = role.id

    if body.status is not None:
        user.status = body.status

    if body.custom_daily_workers_ai_cap is not None:
        user.custom_daily_workers_ai_cap = body.custom_daily_workers_ai_cap

    _log_admin_action(db, auth, "user_updated", str(user.id), body.model_dump(exclude_none=True))
    await db.commit()
    await db.refresh(user)
    return {"id": str(user.id), "status": user.status, "role_slug": user.role.slug}


@router.post("/access-requests/{request_id}/review")
async def review_access_request(
    request_id: UUID,
    body: ReviewAccessRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    req = (
        await db.execute(select(AccessRequest).where(AccessRequest.id == request_id))
    ).scalar_one_or_none()
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitação não encontrada.")

    req.status = body.decision
    req.reviewed_by = auth.user.id
    req.reviewed_at = datetime.now(timezone.utc)

    if body.decision == "approved":
        target_user = (await db.execute(select(User).where(User.id == req.user_id))).scalar_one_or_none()
        if target_user is not None:
            target_user.role_id = req.requested_role_id

    _log_admin_action(db, auth, "access_request_reviewed", str(req.id), {"decision": body.decision})
    await db.commit()
    return {"id": str(req.id), "status": req.status}


# --- Aba 2: Acervo Drive & ACL ---

@router.get("/drive/folders")
async def list_drive_folders(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    folders = (await db.execute(select(DriveFolder).order_by(DriveFolder.name.asc()))).scalars().all()
    docs = (
        await db.execute(select(Document).order_by(Document.updated_at.desc()).limit(100))
    ).scalars().all()

    count_rows = (
        await db.execute(
            select(Document.folder_id, func.count(Document.id))
            .where(Document.ingestion_status == "indexed")
            .group_by(Document.folder_id)
        )
    ).all()
    doc_counts = {fid: int(cnt) for fid, cnt in count_rows}

    return {
        "folders": [
            {
                "id": str(f.id),
                "drive_folder_id": f.drive_folder_id,
                "name": f.name,
                "min_access_level": f.min_access_level,
                "authority_weight": f.authority_weight,
                "mirror_drive_acl": f.mirror_drive_acl,
                "sync_enabled": f.sync_enabled,
                "doc_count": doc_counts.get(f.id, 0),
                "last_synced_at": f.last_synced_at.isoformat() if f.last_synced_at else None,
            }
            for f in folders
        ],
        "documents": [
            {
                "id": str(d.id),
                "folder_id": str(d.folder_id),
                "title": d.title,
                "mime_type": d.mime_type,
                "doc_year": d.doc_year,
                "ingestion_status": d.ingestion_status,
                "error_message": d.error_message,
            }
            for d in docs
        ],
    }


def _escape_drive_query_literal(value: str) -> str:
    return value.replace("\\", "\\\\").replace("'", "\\'")


def _browse_google_drive_sync(
    credentials_b64: str,
    parent_id: str | None,
    search: str | None,
) -> dict[str, Any]:
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    raw_json = base64.b64decode(credentials_b64).decode("utf-8")
    info = json.loads(raw_json)
    creds = service_account.Credentials.from_service_account_info(
        info,
        scopes=["https://www.googleapis.com/auth/drive.readonly"],
    )
    service = build("drive", "v3", credentials=creds, cache_discovery=False)

    clauses = ["mimeType = 'application/vnd.google-apps.folder'", "trashed = false"]
    if parent_id:
        clauses.append(f"'{_escape_drive_query_literal(parent_id)}' in parents")
    if search and search.strip():
        clauses.append(f"name contains '{_escape_drive_query_literal(search.strip())}'")

    resp = (
        service.files()
        .list(
            q=" and ".join(clauses),
            fields="files(id, name, webViewLink, shared)",
            orderBy="name",
            pageSize=50,
            supportsAllDrives=True,
            includeItemsFromAllDrives=True,
        )
        .execute()
    )

    folders = [
        {
            "id": item["id"],
            "name": item["name"],
            "web_view_link": item.get("webViewLink"),
            "shared": bool(item.get("shared", True)),
        }
        for item in resp.get("files", [])
    ]
    return {
        "configured": True,
        "demo": False,
        "service_account_email": info.get("client_email"),
        "folders": folders,
    }


@router.get("/drive/browse")
async def browse_drive_folders(
    parent_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    auth: AuthContext = Depends(require_admin),
    settings: Settings = Depends(get_settings),
) -> dict:
    if settings.ENV == "test":
        demo_tree: dict[str, list[dict[str, Any]]] = {
            "root": [
                {"id": "demo-drv-acervo-geral", "name": "01 - Acervo Doutrinário Público", "web_view_link": None, "shared": True},
                {"id": "demo-drv-estudos", "name": "02 - Cadernos de Estudo", "web_view_link": None, "shared": True},
                {"id": "demo-drv-coordenacao", "name": "03 - Atas da Coordenação", "web_view_link": None, "shared": True},
            ],
            "demo-drv-acervo-geral": [
                {"id": "demo-drv-obras-basicas", "name": "Obras Básicas", "web_view_link": None, "shared": True},
                {"id": "demo-drv-audios", "name": "Palestras em Áudio", "web_view_link": None, "shared": True},
            ],
        }
        if search and search.strip():
            needle = search.strip().casefold()
            all_items = [item for items in demo_tree.values() for item in items]
            filtered = [item for item in all_items if needle in item["name"].casefold()]
        else:
            filtered = demo_tree.get(parent_id or "root", [])

        return {
            "configured": True,
            "demo": True,
            "service_account_email": "demo-drive@acervo-vivo.iam.gserviceaccount.com",
            "folders": filtered,
        }

    if settings.GOOGLE_DRIVE_CREDENTIALS_JSON_B64:
        try:
            return await asyncio.to_thread(
                _browse_google_drive_sync,
                settings.GOOGLE_DRIVE_CREDENTIALS_JSON_B64,
                parent_id,
                search,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Falha ao listar pastas no Google Drive: {exc}",
            ) from exc

    return {
        "configured": False,
        "demo": False,
        "service_account_email": None,
        "folders": [],
    }


@router.post("/drive/folders", status_code=status.HTTP_201_CREATED)
async def upsert_drive_folder(
    body: DriveFolderUpsert,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    clean_id, resource_key = normalize_drive_folder_ref(body.drive_folder_id)
    if not clean_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="ID da pasta inválido.")

    folder = (
        await db.execute(
            select(DriveFolder).where(DriveFolder.drive_folder_id == clean_id)
        )
    ).scalar_one_or_none()

    if folder is None:
        folder = DriveFolder(
            drive_folder_id=clean_id,
            resource_key=resource_key,
            name=body.name,
            min_access_level=body.min_access_level,
            authority_weight=body.authority_weight,
            mirror_drive_acl=body.mirror_drive_acl,
            sync_enabled=body.sync_enabled,
        )
        db.add(folder)
    else:
        folder.name = body.name
        if resource_key:
            folder.resource_key = resource_key
        folder.min_access_level = body.min_access_level
        folder.authority_weight = body.authority_weight
        folder.mirror_drive_acl = body.mirror_drive_acl
        folder.sync_enabled = body.sync_enabled

    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_folder_upserted", clean_id, body.model_dump())
    await db.commit()
    await db.refresh(folder)
    return {"id": str(folder.id), "drive_folder_id": folder.drive_folder_id, "name": folder.name}


@router.post("/drive/folders/{folder_id}/sync")
async def sync_single_drive_folder(
    folder_id: UUID,
    retry_errors: bool = Query(default=False),
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    folder = (await db.execute(select(DriveFolder).where(DriveFolder.id == folder_id))).scalar_one_or_none()
    if folder is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pasta não encontrada.")

    try:
        result = await sync_drive_folder(
            db=db,
            folder=folder,
            settings=settings,
            retry_errors=retry_errors,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Erro ao sincronizar pasta %s", folder.id)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Falha ao sincronizar pasta no Google Drive ({type(exc).__name__}). Verifique os logs do servidor.",
        ) from exc

    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_folder_synced", str(folder.id), result)
    await db.commit()
    return result


@router.post("/drive/sync-all")
async def sync_all_drive_folders(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    folders = (
        await db.execute(
            select(DriveFolder).where(DriveFolder.sync_enabled.is_(True)).order_by(DriveFolder.name.asc())
        )
    ).scalars().all()

    results = []
    for folder in folders:
        if folder.drive_folder_id.startswith("local:"):
            continue
        try:
            res = await sync_drive_folder(db=db, folder=folder, settings=settings)
            results.append(res)
        except Exception as exc:
            results.append({"folder_id": str(folder.id), "folder_name": folder.name, "error": str(exc)})

    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_sync_all", f"{len(results)} folders")
    await db.commit()
    return {"synced_folders": len(results), "results": results}


@router.post("/drive/folders/{folder_id}/upload", status_code=status.HTTP_201_CREATED)
async def upload_file_to_folder(
    folder_id: UUID,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    folder = (await db.execute(select(DriveFolder).where(DriveFolder.id == folder_id))).scalar_one_or_none()
    if folder is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pasta não encontrada.")

    max_bytes = 25 * 1024 * 1024
    data = await file.read()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Arquivo vazio.")
    if len(data) > max_bytes:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Limite de 25 MB excedido.")

    import hashlib

    filename = file.filename or "documento.txt"
    mime_type = file.content_type or "application/octet-stream"
    file_hash_short = hashlib.sha256(data).hexdigest()[:16]
    synthetic_id = f"upload:{folder.id}:{file_hash_short}"

    result = await ingest_bytes_into_folder(
        db=db,
        folder=folder,
        drive_file_id=synthetic_id,
        title=filename,
        mime_type=mime_type,
        data=data,
        settings=settings,
    )
    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_folder_file_uploaded", str(folder.id), {"title": filename, **result})
    await db.commit()
    return result


@router.patch("/drive/folders/{folder_id}")
async def update_drive_folder(
    folder_id: UUID,
    body: DriveFolderPatch,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    folder = (await db.execute(select(DriveFolder).where(DriveFolder.id == folder_id))).scalar_one_or_none()
    if folder is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pasta não encontrada.")

    updates = body.model_dump(exclude_none=True)
    for field_name, val in updates.items():
        setattr(folder, field_name, val)

    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_folder_updated", str(folder.id), updates)
    await db.commit()
    await db.refresh(folder)
    return {
        "id": str(folder.id),
        "drive_folder_id": folder.drive_folder_id,
        "name": folder.name,
        "min_access_level": folder.min_access_level,
        "authority_weight": folder.authority_weight,
        "mirror_drive_acl": folder.mirror_drive_acl,
        "sync_enabled": folder.sync_enabled,
    }


@router.delete("/drive/folders/{folder_id}")
async def delete_drive_folder(
    folder_id: UUID,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    folder = (await db.execute(select(DriveFolder).where(DriveFolder.id == folder_id))).scalar_one_or_none()
    if folder is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pasta não encontrada.")

    folder_name = folder.name
    await db.delete(folder)
    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "drive_folder_deleted", str(folder_id), {"name": folder_name})
    await db.commit()
    return {"ok": True}


# --- Aba 3: Cotas & Motores ---

@router.get("/quotas")
async def get_quotas_and_metrics(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    roles = (await db.execute(select(Role).order_by(Role.access_level.asc()))).scalars().all()
    policy_row = (
        await db.execute(select(SystemSetting).where(SystemSetting.key == "synthesis_policy"))
    ).scalar_one_or_none()

    engine_rows = (
        await db.execute(
            select(Message.engine_used, func.count(Message.id))
            .where(Message.role == "assistant")
            .group_by(Message.engine_used)
        )
    ).all()
    engine_counts = {str(k or "unknown"): int(v) for k, v in engine_rows}

    quota_totals = (
        await db.execute(
            select(
                func.coalesce(func.sum(QuotaUsageDaily.extractive_count), 0),
                func.coalesce(func.sum(QuotaUsageDaily.webgpu_count), 0),
                func.coalesce(func.sum(QuotaUsageDaily.workers_ai_count), 0),
            )
        )
    ).one()

    return {
        "engine_counts": engine_counts,
        "daily_totals": {
            "extractive": int(quota_totals[0]),
            "webgpu": int(quota_totals[1]),
            "workers_ai": int(quota_totals[2]),
        },
        "synthesis_policy": policy_row.value
        if policy_row
        else {"prefer_webgpu": True, "enable_workers_ai_fallback": True, "semantic_cache_enabled": True},
        "roles": [
            {
                "slug": r.slug,
                "label": r.label,
                "daily_extractive_cap": r.daily_extractive_cap,
                "daily_workers_ai_cap": r.daily_workers_ai_cap,
            }
            for r in roles
        ],
    }


@router.patch("/roles/{role_slug}/caps")
async def update_role_caps(
    role_slug: str,
    body: UpdateRoleCapsRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    role = (await db.execute(select(Role).where(Role.slug == role_slug))).scalar_one_or_none()
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role não encontrada.")
    role.daily_extractive_cap = body.daily_extractive_cap
    role.daily_workers_ai_cap = body.daily_workers_ai_cap
    _log_admin_action(db, auth, "role_caps_updated", role_slug, body.model_dump())
    await db.commit()
    return {"slug": role.slug, "daily_extractive_cap": role.daily_extractive_cap, "daily_workers_ai_cap": role.daily_workers_ai_cap}


@router.put("/settings/synthesis-policy")
async def update_synthesis_policy(
    body: SynthesisPolicyRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = (
        await db.execute(select(SystemSetting).where(SystemSetting.key == "synthesis_policy"))
    ).scalar_one_or_none()
    val = body.model_dump()
    if row is None:
        db.add(SystemSetting(key="synthesis_policy", value=val, updated_by=auth.user.id))
    else:
        row.value = val
        row.updated_by = auth.user.id
    _log_admin_action(db, auth, "synthesis_policy_updated", "synthesis_policy", val)
    await db.commit()
    return {"ok": True, "synthesis_policy": val}


# --- Aba 4: Qualidade, Glossário, Cache Semântico & Regressão ---

@router.get("/quality")
async def get_quality_overview(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    flags = (
        await db.execute(select(AuditFlag).order_by(AuditFlag.created_at.desc()).limit(50))
    ).scalars().all()
    glossary = (
        await db.execute(select(GlossaryTerm).order_by(GlossaryTerm.canonical_term.asc()))
    ).scalars().all()
    pins = (
        await db.execute(
            select(SemanticCache)
            .where(SemanticCache.is_curated_pin.is_(True))
            .order_by(SemanticCache.created_at.desc())
        )
    ).scalars().all()
    regressions = (
        await db.execute(select(RegressionTest).order_by(RegressionTest.id.asc()))
    ).scalars().all()

    return {
        "flags": [
            {
                "id": str(f.id),
                "message_id": str(f.message_id),
                "reason": f.reason,
                "status": f.status,
                "created_at": f.created_at.isoformat(),
            }
            for f in flags
        ],
        "glossary": [
            {
                "id": g.id,
                "canonical_term": g.canonical_term,
                "variants": g.variants,
                "definition": g.definition,
                "active": g.active,
            }
            for g in glossary
        ],
        "curated_pins": [
            {
                "id": str(p.id),
                "effective_level": p.effective_level,
                "rigor_mode": p.rigor_mode,
                "question_text": p.question_text,
                "hit_count": p.hit_count,
            }
            for p in pins
        ],
        "regression_tests": [
            {
                "id": r.id,
                "question": r.question,
                "expected_keywords": r.expected_keywords,
                "required_doc_ids": [str(u) for u in (r.required_doc_ids or [])],
                "rigor_mode": r.rigor_mode,
                "last_score": float(r.last_score) if r.last_score is not None else None,
                "last_verdict": r.last_verdict,
            }
            for r in regressions
        ],
    }


@router.post("/semantic-cache/pin", status_code=status.HTTP_201_CREATED)
async def pin_semantic_cache_answer(
    body: PinSemanticCacheRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    embedder = get_query_embedder()
    q_emb = embedder.embed_query(body.question_text)

    entry = SemanticCache(
        effective_level=body.effective_level,
        rigor_mode=body.rigor_mode,
        gem_slug=body.gem_slug,
        question_text=body.question_text,
        question_embedding=q_emb,
        answer_markdown=body.answer_markdown,
        citations=body.citations,
        is_curated_pin=True,
    )
    db.add(entry)

    if body.flag_id is not None:
        flag = (await db.execute(select(AuditFlag).where(AuditFlag.id == body.flag_id))).scalar_one_or_none()
        if flag is not None:
            flag.status = "resolved"
            flag.admin_notes = "Resposta corrigida e fixada no Cache Semântico."

    _log_admin_action(
        db,
        auth,
        "semantic_cache_pinned",
        body.question_text[:80],
        {"effective_level": body.effective_level, "rigor_mode": body.rigor_mode},
    )
    await db.commit()
    await db.refresh(entry)
    return {"id": str(entry.id), "is_curated_pin": entry.is_curated_pin}


@router.post("/glossary", status_code=status.HTTP_201_CREATED)
async def create_glossary_term(
    body: GlossaryTermRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    term = GlossaryTerm(
        canonical_term=body.canonical_term,
        variants=body.variants,
        definition=body.definition,
        active=body.active,
    )
    db.add(term)
    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "glossary_created", body.canonical_term)
    await db.commit()
    await db.refresh(term)
    return {"id": term.id, "canonical_term": term.canonical_term}


@router.delete("/glossary/{term_id}")
async def delete_glossary_term(
    term_id: int,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    term = (await db.execute(select(GlossaryTerm).where(GlossaryTerm.id == term_id))).scalar_one_or_none()
    if term is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Termo não encontrado.")
    await db.delete(term)
    await invalidate_semantic_cache(db)
    _log_admin_action(db, auth, "glossary_deleted", str(term_id))
    await db.commit()
    return {"ok": True}


@router.post("/regression", status_code=status.HTTP_201_CREATED)
async def create_regression_test(
    body: RegressionTestCreate,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    case = RegressionTest(
        question=body.question,
        expected_keywords=body.expected_keywords,
        required_doc_ids=body.required_doc_ids,
        rigor_mode=body.rigor_mode,
    )
    db.add(case)
    await db.commit()
    await db.refresh(case)
    return {"id": case.id, "question": case.question}


@router.post("/regression/run")
async def run_regression_suite(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Executa regressão determinística (Recall@K + keywords, custo R$ 0)."""
    cases = (await db.execute(select(RegressionTest).order_by(RegressionTest.id.asc()))).scalars().all()
    embedder = get_query_embedder()
    results = []

    for case in cases:
        q_emb = embedder.embed_query(case.question)
        expanded, glossary_matches = await expand_query_with_glossary(db, case.question)
        chunks = await retrieve_hybrid(
            db=db,
            raw_query=case.question,
            expanded_query=expanded,
            query_embedding=q_emb,
            effective_level=auth.effective_level,
            effective_is_admin=True,
            user_email=auth.user.email,
            top_k=10,
        )
        answer_md, _ = compose_extractive_answer(case.question, chunks[:6], glossary_matches)

        retrieved_doc_ids = {str(c.document_id) for c in chunks}
        req_docs = [str(u) for u in (case.required_doc_ids or [])]
        doc_recall = (
            sum(1 for d in req_docs if d in retrieved_doc_ids) / len(req_docs)
            if req_docs
            else 1.0
        )

        ans_lower = answer_md.casefold()
        kws = case.expected_keywords or []
        kw_recall = (
            sum(1 for kw in kws if kw.casefold() in ans_lower) / len(kws)
            if kws
            else 1.0
        )

        score = round(((doc_recall + kw_recall) / 2.0) * 100.0, 2)
        verdict = "pass" if score >= 70.0 else "fail"
        case.last_score = score
        case.last_verdict = verdict
        case.last_run_at = datetime.now(timezone.utc)
        results.append({"id": case.id, "question": case.question, "score": score, "verdict": verdict})

    _log_admin_action(db, auth, "regression_run", f"{len(results)} cases")
    await db.commit()
    return {"ran": len(results), "results": results}


@router.post("/graph/rebuild")
async def admin_rebuild_graph(
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Reconstrói os conceitos e conexões do Grafo Vivo a partir dos documentos indexados."""
    stats = await rebuild_knowledge_graph(db)
    _log_admin_action(db, auth, "graph_rebuilt", "knowledge_graph", stats)
    await db.commit()
    return stats


# --- Aba 5: White-Label & Políticas ---

@router.put("/settings/white-label")
async def update_white_label(
    body: WhiteLabelUpdateRequest,
    auth: AuthContext = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    wl_row = (
        await db.execute(select(SystemSetting).where(SystemSetting.key == "white_label"))
    ).scalar_one_or_none()
    if wl_row is None:
        db.add(SystemSetting(key="white_label", value=body.white_label, updated_by=auth.user.id))
    else:
        wl_row.value = body.white_label
        wl_row.updated_by = auth.user.id

    if body.entry_policy is not None:
        ep_row = (
            await db.execute(select(SystemSetting).where(SystemSetting.key == "entry_policy"))
        ).scalar_one_or_none()
        if ep_row is None:
            db.add(SystemSetting(key="entry_policy", value=body.entry_policy, updated_by=auth.user.id))
        else:
            ep_row.value = body.entry_policy
            ep_row.updated_by = auth.user.id

    _log_admin_action(db, auth, "white_label_updated", "white_label")
    await db.commit()
    return {"ok": True}
