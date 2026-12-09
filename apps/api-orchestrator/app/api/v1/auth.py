from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthContext, get_current_auth
from app.db.models import AccessRequest, AuditLog, QuotaUsageDaily, Role
from app.db.session import get_db

router = APIRouter(prefix="/v1", tags=["auth"])


class AccessRequestCreate(BaseModel):
    requested_role_slug: str = Field(..., min_length=2, max_length=64)
    justification: Optional[str] = Field(default=None, max_length=1000)


@router.get("/auth/me")
async def get_me(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = auth.user
    today = date.today()
    quota_row = (
        await db.execute(
            select(QuotaUsageDaily).where(
                QuotaUsageDaily.user_id == user.id,
                QuotaUsageDaily.usage_date == today,
            )
        )
    ).scalar_one_or_none()

    workers_ai_cap = (
        user.custom_daily_workers_ai_cap
        if user.custom_daily_workers_ai_cap is not None
        else user.role.daily_workers_ai_cap
    )

    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "avatar_url": user.avatar_url,
        "status": user.status,
        "lgpd_accepted_at": user.lgpd_accepted_at.isoformat() if user.lgpd_accepted_at else None,
        "role": {
            "slug": user.role.slug,
            "label": user.role.label,
            "access_level": user.role.access_level,
            "is_admin": user.role.is_admin,
        },
        "effective_level": auth.effective_level,
        "effective_is_admin": auth.effective_is_admin,
        "is_impersonating": auth.is_impersonating,
        "quota": {
            "extractive_used": quota_row.extractive_count if quota_row else 0,
            "extractive_cap": user.role.daily_extractive_cap,
            "webgpu_used": quota_row.webgpu_count if quota_row else 0,
            "workers_ai_used": quota_row.workers_ai_count if quota_row else 0,
            "workers_ai_cap": workers_ai_cap,
        },
    }


@router.post("/auth/lgpd-accept")
async def accept_lgpd(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = auth.user
    if user.lgpd_accepted_at is None:
        user.lgpd_accepted_at = datetime.now(timezone.utc)
        db.add(
            AuditLog(
                actor_user_id=user.id,
                action="lgpd_accepted",
                target_ref=str(user.id),
                payload={},
            )
        )
        await db.commit()
        await db.refresh(user)
    return {
        "ok": True,
        "lgpd_accepted_at": user.lgpd_accepted_at.isoformat(),
    }


@router.post("/access-requests", status_code=status.HTTP_201_CREATED)
async def create_access_request(
    body: AccessRequestCreate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    target_role = (
        await db.execute(select(Role).where(Role.slug == body.requested_role_slug))
    ).scalar_one_or_none()
    if target_role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Perfil solicitado não encontrado.")

    if target_role.access_level <= auth.user.role.access_level:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O nível solicitado deve ser superior ao seu nível atual.",
        )

    existing_pending = (
        await db.execute(
            select(AccessRequest).where(
                AccessRequest.user_id == auth.user.id,
                AccessRequest.status == "pending",
            )
        )
    ).scalar_one_or_none()
    if existing_pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe uma solicitação pendente para este usuário.",
        )

    req = AccessRequest(
        user_id=auth.user.id,
        requested_role_id=target_role.id,
        justification=body.justification,
        status="pending",
    )
    db.add(req)
    await db.commit()
    await db.refresh(req)

    return {
        "id": str(req.id),
        "requested_role_slug": target_role.slug,
        "status": req.status,
        "created_at": req.created_at.isoformat(),
    }
