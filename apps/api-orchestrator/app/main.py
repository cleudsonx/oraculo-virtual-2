from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.admin import router as admin_router
from app.api.v1.auth import router as auth_router
from app.api.v1.chat import router as chat_router
from app.api.v1.feedback import router as feedback_router
from app.api.v1.graph import router as graph_router
from app.api.v1.media import router as media_router
from app.api.v1.public import router as public_router
from app.api.v1.sources import router as sources_router
from app.api.v1.webhooks import router as webhooks_router
from app.config import get_settings

settings = get_settings()

app = FastAPI(
    title="Acervo Vivo IA — API Orquestrador",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/healthz", tags=["health"])
@app.get("/v1/health", tags=["health"])
async def healthz() -> dict:
    return {"status": "ok", "env": settings.ENV}


app.include_router(public_router)
app.include_router(auth_router)
app.include_router(media_router)
app.include_router(webhooks_router)
app.include_router(chat_router)
app.include_router(feedback_router)
app.include_router(graph_router)
app.include_router(admin_router)
app.include_router(sources_router)
