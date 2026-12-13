# Checklist de Deploy em Produção — Acervo Vivo IA (Cenário B)

## 1. Firebase Authentication
1. Crie um projeto no Firebase Console e ative **Authentication → Google**.
2. Adicione os domínios autorizados (`localhost`, `app.seu-dominio.com`, `*.pages.dev`).
3. Gere a Service Account JSON e codifique em Base64 para `FIREBASE_SERVICE_ACCOUNT_JSON_B64`.
4. Copie `apiKey`, `authDomain`, `projectId` e `appId` para `apps/web-pwa/.env.local` (e variáveis do Cloudflare Pages).

## 2. PostgreSQL 16 + `pgvector` (Supabase / Neon)
1. Provisione o banco PostgreSQL 16 e habilite `vector`, `pg_trgm` e `pgcrypto`.
2. Configure `DATABASE_URL` (`postgresql+asyncpg://...`) em `apps/api-orchestrator/.env`.
3. Execute as migrations e o seed inicial:
   ```bash
   cd apps/api-orchestrator
   alembic upgrade head
   ```

## 3. Cloudflare R2, Workers AI & Pages
1. Crie o bucket R2 `acervo-vivo-media` e gere credenciais S3 (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`).
2. Configure CORS no bucket R2 permitindo `GET`/`HEAD` a partir de `https://app.seu-dominio.com`.
3. Gere um token da API Cloudflare com permissão **Workers AI:Read/Run** (`CLOUDFLARE_WORKERS_AI_TOKEN`).
4. No Cloudflare Pages, garanta a publicação de `apps/web-pwa/public/_headers` (inclui `Cross-Origin-Opener-Policy: same-origin-allow-popups` para preservar o popup Google OAuth).

## 4. Google Cloud Run (`api-orchestrator`)
1. Faça o build com `infra/Dockerfile.api` (pré-baixa os pesos ONNX do FastEmbed e Cross-Encoder).
2. Configure o serviço Cloud Run com **2 GiB RAM**, **2 vCPU**, `min-instances=0`, `--workers 1` e todas as variáveis de `.env.example`.
3. Valide `GET https://api.seu-dominio.com/healthz`.

## 5. Ingestão Inicial (Custo R$ 0 Local)
1. Cadastre as pastas no Painel Admin (`/admin` → Aba 2) e copie o UUID da pasta.
2. No computador do operador, execute:
   ```bash
   cd apps/worker-ingestion
   python -m worker.ingest_local --folder-path ./meu-drive --folder-id <UUID_DA_PASTA>
   ```
3. Valide no Chat (`/`) em **Modo Canônico** e no **Grafo Vivo** (`/graph`).
