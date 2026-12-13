from datetime import date
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import QuotaUsageDaily, User

QuotaEngine = Literal["extractive", "webgpu", "workers_ai"]


async def check_and_increment_quota(
    db: AsyncSession,
    user: User,
    engine: QuotaEngine,
) -> QuotaUsageDaily:
    today = date.today()
    row = (
        await db.execute(
            select(QuotaUsageDaily).where(
                QuotaUsageDaily.user_id == user.id,
                QuotaUsageDaily.usage_date == today,
            )
        )
    ).scalar_one_or_none()

    if row is None:
        row = QuotaUsageDaily(
            user_id=user.id,
            usage_date=today,
            extractive_count=0,
            webgpu_count=0,
            workers_ai_count=0,
        )
        db.add(row)
        await db.flush()

    if engine == "extractive":
        if row.extractive_count >= user.role.daily_extractive_cap:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Cota diária de consultas no Modo Canônico atingida.",
            )
        row.extractive_count += 1
    elif engine == "webgpu":
        row.webgpu_count += 1
    elif engine == "workers_ai":
        cap = (
            user.custom_daily_workers_ai_cap
            if user.custom_daily_workers_ai_cap is not None
            else user.role.daily_workers_ai_cap
        )
        if row.workers_ai_count >= cap:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Cota diária do fallback Cloudflare Workers AI atingida.",
            )
        row.workers_ai_count += 1

    await db.commit()
    await db.refresh(row)
    return row
