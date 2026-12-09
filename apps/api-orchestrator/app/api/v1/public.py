from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import SystemSetting
from app.db.session import get_db

router = APIRouter(prefix="/v1/public", tags=["public"])


@router.get("/branding")
async def get_public_branding(db: AsyncSession = Depends(get_db)) -> dict:
    rows = (
        await db.execute(
            select(SystemSetting).where(SystemSetting.key.in_(["white_label", "entry_policy"]))
        )
    ).scalars().all()
    settings_map = {row.key: row.value for row in rows}
    return {
        "white_label": settings_map.get(
            "white_label",
            {
                "app_name": "Acervo Vivo IA",
                "subtitle": "Inteligência Doutrinária",
                "primary_color": "#4f8cff",
                "accent_color": "#a855f7",
                "lgpd_notice": "Ao acessar este acervo, você concorda em respeitar os níveis de confidencialidade das pastas autorizadas ao seu perfil.",
            },
        ),
        "entry_policy": settings_map.get(
            "entry_policy",
            {"mode": "base_plus_approval", "default_role_slug": "geral"},
        ),
    }
