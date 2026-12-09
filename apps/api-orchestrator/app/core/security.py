import base64
import json
import logging
from dataclasses import dataclass
from typing import Optional

import firebase_admin
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db.models import AuditLog, Role, SystemSetting, User
from app.db.session import get_db

logger = logging.getLogger(__name__)
bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthContext:
    user: User
    effective_level: int
    effective_is_admin: bool
    is_impersonating: bool


def _ensure_firebase_initialized(settings: Settings) -> None:
    if firebase_admin._apps:
        return
    if settings.FIREBASE_SERVICE_ACCOUNT_JSON_B64:
        raw = base64.b64decode(settings.FIREBASE_SERVICE_ACCOUNT_JSON_B64).decode("utf-8")
        cred = credentials.Certificate(json.loads(raw))
        firebase_admin.initialize_app(cred)
    elif settings.FIREBASE_PROJECT_ID:
        firebase_admin.initialize_app(options={"projectId": settings.FIREBASE_PROJECT_ID})
    else:
        firebase_admin.initialize_app()


def _verify_firebase_token(token: str, settings: Settings) -> dict:
    if settings.ENV == "test" and token.startswith("test:"):
        # Formato controlado exclusivo de teste: test:<uid>:<email>[:<full_name>]
        parts = token.split(":", 3)
        if len(parts) < 3 or not parts[1] or not parts[2]:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token de teste inválido.")
        return {
            "uid": parts[1],
            "email": parts[2],
            "name": parts[3] if len(parts) > 3 else parts[2].split("@")[0],
            "picture": None,
        }

    try:
        _ensure_firebase_initialized(settings)
        decoded = firebase_auth.verify_id_token(token, check_revoked=True)
        if not decoded.get("email"):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token sem e-mail verificado.")
        return decoded
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Falha na verificação do JWT Firebase: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciais inválidas ou expiradas.",
        ) from exc


async def get_current_auth(
    request: Request,
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    x_impersonate_level: Optional[str] = Header(default=None, alias="X-Impersonate-Level"),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    if creds is None or not creds.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Autenticação obrigatória.")

    decoded = _verify_firebase_token(creds.credentials, settings)
    uid: str = decoded["uid"]
    email: str = decoded["email"].strip().lower()
    full_name: Optional[str] = decoded.get("name")
    avatar_url: Optional[str] = decoded.get("picture")

    stmt = select(User).where((User.firebase_uid == uid) | (User.email == email))
    user = (await db.execute(stmt)).scalar_one_or_none()

    if user is None:
        policy_row = (
            await db.execute(select(SystemSetting).where(SystemSetting.key == "entry_policy"))
        ).scalar_one_or_none()
        entry_policy = policy_row.value if policy_row else {"mode": "base_plus_approval", "default_role_slug": "geral"}

        if entry_policy.get("mode") == "whitelist_only":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acesso restrito a usuários previamente autorizados.",
            )

        default_slug = entry_policy.get("default_role_slug", "geral")
        base_role = (await db.execute(select(Role).where(Role.slug == default_slug))).scalar_one_or_none()
        if base_role is None:
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Role padrão não configurada.")

        user = User(
            firebase_uid=uid,
            email=email,
            full_name=full_name,
            avatar_url=avatar_url,
            role_id=base_role.id,
            status="active",
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    else:
        changed = False
        if user.firebase_uid is None:
            user.firebase_uid = uid
            changed = True
        if user.status == "whitelisted":
            user.status = "active"
            changed = True
        if full_name and not user.full_name:
            user.full_name = full_name
            changed = True
        if avatar_url and user.avatar_url != avatar_url:
            user.avatar_url = avatar_url
            changed = True
        if changed:
            await db.commit()
            await db.refresh(user)

    if user.status in ("revoked", "pending"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Conta com status '{user.status}'. Acesso bloqueado.",
        )

    effective_level = user.role.access_level
    effective_is_admin = bool(user.role.is_admin)
    is_impersonating = False

    if x_impersonate_level is not None:
        if not user.role.is_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Apenas administradores podem usar X-Impersonate-Level.",
            )
        try:
            target_level = int(x_impersonate_level)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="X-Impersonate-Level deve ser um inteiro.",
            ) from exc

        if target_level < 0 or target_level > user.role.access_level:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nível de impersonation fora do intervalo permitido.",
            )

        effective_level = target_level
        effective_is_admin = target_level >= user.role.access_level
        is_impersonating = target_level < user.role.access_level

        db.add(
            AuditLog(
                actor_user_id=user.id,
                action="impersonate_level",
                target_ref=str(target_level),
                payload={"path": str(request.url.path), "method": request.method},
            )
        )
        await db.commit()

    return AuthContext(
        user=user,
        effective_level=effective_level,
        effective_is_admin=effective_is_admin,
        is_impersonating=is_impersonating,
    )


async def require_admin(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
    if not auth.effective_is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Privilégios administrativos necessários.",
        )
    return auth
