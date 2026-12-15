# Guardrails de Engenharia — Oráculo Virtual 2

Regras específicas deste monorepo (`apps/api-orchestrator` + `apps/web-pwa`), complementares às regras globais da suíte.

---

## 1. Banco de Dados: SQLAlchemy Async + PostgreSQL (`pgvector`) vs Testes SQLite

1. **Colunas `GENERATED ALWAYS STORED` (ex.: `document_chunks.fts_vector`):**
   - Nunca mapeie colunas geradas automaticamente pelo PostgreSQL como colunas ORM anuláveis comuns. O SQLite em testes unitários aceita `INSERT ... NULL`, mas o PostgreSQL falha em runtime com `cannot insert a non-DEFAULT value into column "fts_vector"`.
   - Omita a coluna do modelo ORM (consultando-a via SQL explícito) ou declare `Computed(..., persisted=True)`.
2. **Paridade Obrigatória `models.py` ↔ `alembic/versions/` ↔ `pyproject.toml`:**
   - Toda alteração de coluna/índice aplicada em banco (incluindo via Supabase MCP, como `drive_folders.resource_key`) deve possuir a respectiva migration versionada em `apps/api-orchestrator/alembic/versions/`.
   - Dependências usadas por serviços e pipelines (`google-api-python-client`, `google-auth`, `fastembed`, etc.) devem constar explicitamente em `apps/api-orchestrator/pyproject.toml`, nunca apenas como `pip install` avulso em `Dockerfile` ou dependência transitiva.
3. **Cache Semântico & Cotas Seguras:**
   - Alterações administrativas de ACL (`min_access_level`, `mirror_drive_acl`, suspensão/exclusão de pasta) ou glossário devem invalidar entradas afetadas de `semantic_cache`.
   - Operações concorrentes em `quota_usage_daily` devem usar atualização atômica em SQL (`INSERT ... ON CONFLICT DO UPDATE`), evitando padrão read-modify-write em memória.

---

## 2. Ambiente Local Windows + OneDrive (`Documents`)

- Em diretórios sob OneDrive, executáveis `.venv\Scripts\*.exe` podem sofrer bloqueio do Smart App Control (`os error 4551`) e hardlinks do `uv` falham (`os error 396`).
- Ao sincronizar dependências Python localmente, use `uv sync --python 3.12 --extra dev --link-mode=copy`.
- Execute testes e comandos Python invocando diretamente o interpretador base gerenciado pelo `uv` com `$env:PYTHONPATH = ".;.venv\Lib\site-packages"` (ex.: `python -m pytest -q --tb=short`).

---

## 3. Frontend PWA (`apps/web-pwa`): Dual-Theme & Autenticação JWT

1. **Paridade Obrigatória Light/Dark Mode (`ws.theme === "light" | "dark"`):**
   - Nenhum componente novo ou editado em `apps/web-pwa/src/` pode usar classes dark hardcoded (`bg-bg-primary`, `bg-bg-secondary`, `bg-bg-surface`, `text-white`) sem variante explícita para tema claro.
2. **Renovação Automática de JWT (`getFreshToken` + Retry `401`):**
   - Nenhuma chamada autenticada à API deve usar `token` estático diretamente em `fetch(...)`. Toda requisição deve passar por helper centralizado que utilize `getFreshToken()` e execute retry único com `getFreshToken(true)` em caso de HTTP `401`, preservando sessões longas (> 1h) em sincronizações e chat.
