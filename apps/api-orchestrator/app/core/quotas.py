from datetime import date
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import QuotaUsageDaily, User

QuotaEngine = Literal["extractive", "webgpu", "workers_ai"]


async def check_and_increment_quota(
    db: AsyncSession,
    user: User,
    engine: QuotaEngine,
) -> QuotaUsageDaily:
    today = date.today()
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"

    if dialect_name == "postgresql":
        if engine == "extractive":
            cap = int(user.role.daily_extractive_cap)
            stmt = text(
                """
                INSERT INTO quota_usage_daily (user_id, usage_date, extractive_count, webgpu_count, workers_ai_count)
                SELECT :user_id, :usage_date, 1, 0, 0
                WHERE :cap > 0
                ON CONFLICT (user_id, usage_date) DO UPDATE
                SET extractive_count = quota_usage_daily.extractive_count + 1
                WHERE quota_usage_daily.extractive_count < :cap
                RETURNING user_id, usage_date, extractive_count, webgpu_count, workers_ai_count;
                """
            )
            detail = "Cota diária de consultas no Modo Canônico atingida."
            params = {"user_id": user.id, "usage_date": today, "cap": cap}
        elif engine == "workers_ai":
            cap = int(
                user.custom_daily_workers_ai_cap
                if user.custom_daily_workers_ai_cap is not None
                else user.role.daily_workers_ai_cap
            )
            stmt = text(
                """
                INSERT INTO quota_usage_daily (user_id, usage_date, extractive_count, webgpu_count, workers_ai_count)
                SELECT :user_id, :usage_date, 0, 0, 1
                WHERE :cap > 0
                ON CONFLICT (user_id, usage_date) DO UPDATE
                SET workers_ai_count = quota_usage_daily.workers_ai_count + 1
                WHERE quota_usage_daily.workers_ai_count < :cap
                RETURNING user_id, usage_date, extractive_count, webgpu_count, workers_ai_count;
                """
            )
            detail = "Cota diária do fallback Cloudflare Workers AI atingida."
            params = {"user_id": user.id, "usage_date": today, "cap": cap}
        else:
            stmt = text(
                """
                INSERT INTO quota_usage_daily (user_id, usage_date, extractive_count, webgpu_count, workers_ai_count)
                VALUES (:user_id, :usage_date, 0, 1, 0)
                ON CONFLICT (user_id, usage_date) DO UPDATE
                SET webgpu_count = quota_usage_daily.webgpu_count + 1
                RETURNING user_id, usage_date, extractive_count, webgpu_count, workers_ai_count;
                """
            )
            detail = ""
            params = {"user_id": user.id, "usage_date": today}

        row_map = (await db.execute(stmt, params)).mappings().first()
        if row_map is None:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=detail)
        await db.commit()
        return QuotaUsageDaily(
            user_id=row_map["user_id"],
            usage_date=row_map["usage_date"],
            extractive_count=row_map["extractive_count"],
            webgpu_count=row_map["webgpu_count"],
            workers_ai_count=row_map["workers_ai_count"],
        )

    # Fallback SQLite para testes unitários locais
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
