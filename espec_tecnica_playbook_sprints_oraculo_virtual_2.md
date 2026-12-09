# Especificação Técnica & Playbook de Execução para Agentes — Acervo Vivo IA (PWA v2.0 — Cenário B)

> **Instrução Global para Agentes de Código:** Este documento é a fonte única da verdade (*Single Source of Truth*) para o desenvolvimento do MVP PWA do **Acervo Vivo IA** na arquitetura **Cenário B ("Código Primeiro" + WebGPU + Cloudflare Workers AI)**. Implemente exatamente as decisões de arquitetura, contratos de dados e travas de segurança abaixo. Nunca mova lógica de ACL, cotas ou chaves de API para o frontend. Execute um sprint por vez e valide todos os critérios de aceite (*Definition of Done*) antes de avançar.

## 1. Visão Geral e Regras Inegociáveis (Arquitetura Custo-Zero em IA)

O **Acervo Vivo IA** é uma aplicação Web Progressiva (PWA) multiplataforma que transforma um acervo doutrinário armazenado no Google Drive (pastas pessoais e compartilhadas) em um ambiente conversacional de estudo e consulta com interface inspirada no Google Gemini, **eliminando entre 90% e 100% dos custos com APIs pagas de LLM**.

### Princípios Arquiteturais Obrigatórios

1. **Zero Confiança no Cliente (Zero-Trust ACL):** O frontend nunca decide permissões. Em toda requisição, o backend valida o JWT do Firebase, consulta o perfil real no PostgreSQL e filtra os documentos permitidos **na query SQL antes de qualquer processamento ou síntese**.
2. **Código Primeiro (80% Determinístico em CPU/OSS):** Ingestão, OCR, transcrição de áudio, embeddings, busca híbrida, expansão de glossário, reranking, Grafo Vivo e **Modo Canônico** rodam 100% via código e ferramentas open-source (custo de tokens = **R$ 0**).
3. **Alucinação Zero no Modo Canônico (< 200ms):** No Modo Canônico, nenhum LLM generativo é acionado. Um **Motor Extrativo Estruturado** compila definição oficial do glossário, top trechos ranqueados por Cross-Encoder, detecção cronológica de versões (*diff*) e marcas de tempo de áudio.
4. **Síntese em Cascata (Modo Síntese & Canvas):** A geração de texto natural só ocorre quando solicitada e segue a cascata:
   * **Nível 0 — Cache Semântico (PostgreSQL):** Similaridade > 0,94 no mesmo nível ACL retorna resposta aprovada instantaneamente (custo R$ 0).
   * **Nível 1 — WebGPU no Navegador (WebLLM):** Dispositivos compatíveis rodam modelo aberto leve (1B–3B, ex.: Gemma/Qwen quantizado) localmente na GPU do usuário apenas sobre os trechos já filtrados pelo backend (custo servidor R$ 0).
   * **Nível 2 — Fallback Cloudflare Workers AI:** Dispositivos sem WebGPU acionam modelos open-weight na borda da Cloudflare (cota gratuita diária generosa + custo residual mínimo).
5. **Egress Zero para Mídia:** PDFs e áudios otimizados são espelhados no **Cloudflare R2** e servidos via **URLs assinadas temporárias (TTL 15 min)** após checagem de ACL.

---

## 2. Stack Oficial e Variáveis de Ambiente

| Camada | Tecnologia | Papel |
| :--- | :--- | :--- |
| **Frontend PWA** | Next.js 15 (App Router) + TypeScript + Tailwind CSS + Serwist + `@mlc-ai/web-llm` | Chat estilo Gemini, Raio-X da Fonte, Canvas, Grafo Vivo, Módulo Admin e síntese opcional via WebGPU. |
| **Borda, Mídia & IA Fallback** | Cloudflare Pages + Cloudflare R2 + WAF + **Cloudflare Workers AI** | Deploy global do PWA, proteção DDoS, mídia com egress zero e fallback LLM open-weight na borda. |
| **Autenticação** | Firebase Authentication (Google OAuth 2.0) | Login social Google e emissão de ID Tokens (JWT). |
| **API & Orquestrador** | Google Cloud Run — Python 3.12 + FastAPI + Uvicorn + ONNX Runtime | Endpoints REST, streaming SSE, Busca Híbrida RRF, Cross-Encoder ONNX, Motor Extrativo, RBAC e URLs assinadas R2. |
| **Ingestão Open-Source** | Python CLI Local (`ingest_local.py`) e/ou Worker Cloud Run | `docling` + `pymupdf` + `paddleocr` (OCR), `faster-whisper` (áudio), `fastembed` (384d) e `spaCy` (Grafo). |
| **Banco Unificado** | PostgreSQL 16 (`pgvector`, `pg_trgm`, `pgcrypto`, FTS PT-BR) | Usuários, ACL, cotas, histórico, glossário, cache semântico, embeddings 384d (HNSW) e busca lexical. |

### Mapa de Fluxo (Cenário B)

```text
[ PWA (Next.js / Cloudflare Pages) ]
   │  ├── Se WebGPU disponível + Modo Síntese ──► [ WebLLM Local (GPU do usuário, R$ 0) ]
   │  ├── Login Google OAuth ───────────────────► [ Firebase Auth ] (JWT)
   │  ├── Mídia (URL assinada TTL 15 min) ──────► [ Cloudflare R2 ] (Egress R$ 0)
   │  └── REST / Chat SSE (Bearer JWT) ─────────► [ Cloudflare WAF ] ──► [ Cloud Run: FastAPI ]
                                                                                  │
          ┌───────────────────────────────────────────────────────────────────────┤
          ▼                                                                       ▼
[ PostgreSQL (pgvector 384d + FTS) ]                                  [ Orquestrador Sem Custo Fixo ]
• RBAC + Cota + Impersonation                                         • FastEmbed ONNX (384d) + Cross-Encoder
• Cache Semântico (isolado por ACL)                                   • Modo Canônico: Motor Extrativo (<200ms)
• Busca Híbrida RRF + Glossário + ACL                                 • Modo Síntese (sem WebGPU):
                                                                        └──► [ Cloudflare Workers AI ]
[ Ingestão OSS (CLI Local ou Worker) ]
• Drive API (changes.list) ──► Docling / PaddleOCR / Faster-Whisper / spaCy
• Espelha mídia otimizada no R2 + grava Parent-Child chunks (384d) no PostgreSQL
```

### Variáveis de Ambiente (`.env.example`)

```env
# === FRONTEND (apps/web-pwa/.env.local) ===
NEXT_PUBLIC_API_BASE_URL=https://api.seu-dominio.com
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_WEBGPU_DEFAULT_MODEL=Qwen2.5-1.5B-Instruct-q4f16_1-MLC

# === BACKEND & WORKER (apps/api-orchestrator/.env) ===
ENV=development
DATABASE_URL=postgresql+asyncpg://user:pass@host:5432/acervo_vivo
FIREBASE_PROJECT_ID=
FIREBASE_SERVICE_ACCOUNT_JSON_B64=

# Modelos Open-Source Locais (CPU / ONNX)
FASTEMBED_MODEL=intfloat/multilingual-e5-small
EMBEDDING_DIM=384
RERANKER_ONNX_MODEL=Xenova/ms-marco-MiniLM-L-6-v2
SEMANTIC_CACHE_THRESHOLD=0.94

# Cloudflare Workers AI (Fallback de Síntese)
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_WORKERS_AI_TOKEN=
WORKERS_AI_MODEL=@cf/meta/llama-3.1-8b-instruct-fast

# Google Drive Service Account / OAuth Offline
GOOGLE_DRIVE_CREDENTIALS_JSON_B64=
GOOGLE_DRIVE_WEBHOOK_SECRET=

# Cloudflare R2 (S3 Compatible)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=acervo-vivo-media
R2_SIGNED_URL_TTL_SECONDS=900

# Segurança & Filas
WORKER_INTERNAL_URL=https://worker.seu-dominio.com
WORKER_AUTH_SECRET=
ALLOWED_ORIGINS=http://localhost:3000,https://app.seu-dominio.com
```

---

## 3. Estrutura do Monorepo

```text
acervo-vivo-ia/
├── apps/
│   ├── web-pwa/
│   │   ├── public/icons/                  # icon-192.png, icon-512.png, maskable-512.png
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── manifest.ts            # Manifest PWA dinâmico (White-Label)
│   │   │   │   ├── sw.ts                  # Service Worker (Serwist — NetworkOnly para /v1/*)
│   │   │   │   ├── (auth)/login/page.tsx
│   │   │   │   ├── (workspace)/
│   │   │   │   │   ├── layout.tsx         # Sidebar + Selo RBAC + Faixa "Visualizar como..."
│   │   │   │   │   ├── page.tsx           # Chat (Canônico Extrativo + Síntese WebGPU/Workers AI)
│   │   │   │   │   └── graph/page.tsx     # Grafo Vivo Determinístico
│   │   │   │   └── admin/page.tsx         # Módulo Administrativo (5 Abas)
│   │   │   ├── components/
│   │   │   │   ├── chat/                  # MessageList, Composer, CitationChip, RigorToggle, WebGPUBadge
│   │   │   │   ├── drawers/               # RaioXDrawer, CanvasStudioDrawer, AudioPlayer
│   │   │   │   ├── graph/                 # KnowledgeGraphCanvas, NodeInspector
│   │   │   │   └── admin/                 # UsersTab, DriveTab, QuotasTab, QualityTab, WhiteLabelTab
│   │   │   ├── hooks/                     # useAuth, useChatStream, useWebGPU, useImpersonation, useWhiteLabel
│   │   │   └── lib/                       # firebase.ts, api.ts, webgpuSynthesizer.ts, types.ts
│   │   └── package.json
│   │
│   ├── api-orchestrator/
│   │   ├── alembic/                       # Migrations PostgreSQL
│   │   ├── app/
│   │   │   ├── main.py
│   │   │   ├── config.py
│   │   │   ├── api/v1/
│   │   │   │   ├── public.py              # /public/branding (white-label + aviso LGPD pré-login)
│   │   │   │   ├── auth.py                # /me, /lgpd-accept, /access-requests
│   │   │   │   ├── chat.py                # /chat/stream (SSE), /conversations, /conversations/{id}/messages
│   │   │   │   ├── media.py               # /media/{doc_id}/signed-url
│   │   │   │   ├── graph.py               # /graph
│   │   │   │   ├── feedback.py            # /feedback/flag
│   │   │   │   ├── admin.py               # /admin/* (5 módulos + Cache Semântico)
│   │   │   │   └── webhooks.py            # /webhooks/drive
│   │   │   ├── core/
│   │   │   │   ├── security.py            # Firebase JWT verify, RBAC, Impersonation
│   │   │   │   └── quotas.py              # Controle diário (Extrativo ilimitado/alto vs Workers AI)
│   │   │   ├── rag/
│   │   │   │   ├── embedder.py            # FastEmbed ONNX (multilingual-e5-small 384d)
│   │   │   │   ├── expander.py            # Expansão determinística via Glossário SQL
│   │   │   │   ├── retriever.py           # Busca Híbrida RRF (384d + BM25 + Trigram + ACL)
│   │   │   │   ├── reranker.py            # Cross-Encoder ONNX leve em CPU
│   │   │   │   ├── semantic_cache.py      # Cache Semântico isolado por effective_level
│   │   │   │   ├── extractive_composer.py # Motor Canônico determinístico (TextRank + Diff + Glossário)
│   │   │   │   ├── synthesizer.py         # Interface TextSynthesizer + CloudflareWorkersAISynthesizer
│   │   │   │   └── pipeline.py            # Orquestrador SSE (Extrativo / WebGPU pack / Workers AI)
│   │   │   ├── services/
│   │   │   │   ├── r2.py                  # Boto3 S3 signer Cloudflare R2
│   │   │   │   └── regression.py          # Regressão determinística (Recall@K + F1/Cosine)
│   │   │   └── db/
│   │   │       ├── session.py
│   │   │       └── models.py
│   │   ├── tests/
│   │   └── pyproject.toml
│   │
│   └── worker-ingestion/
│       ├── worker/
│       │   ├── ingest_local.py            # CLI local gratuita (processa pasta local/Drive e sobe p/ DB+R2)
│       │   ├── main.py                    # Endpoint opcional Cloud Run para webhooks Drive
│       │   ├── drive_sync.py              # changes.list + permissions.list (espelhamento ACL)
│       │   ├── extractors.py              # Docling + PyMuPDF + PaddleOCR + Faster-Whisper
│       │   ├── chunker.py                 # Parent-Child chunking + FastEmbed 384d
│       │   ├── graph_builder.py           # spaCy (pt_core_news_md) + co-ocorrência Glossário + TF-IDF
│       │   └── r2_mirror.py               # Compressão Opus/PDF e upload para R2
│       └── pyproject.toml
│
├── infra/
│   ├── docker-compose.yml                 # PostgreSQL pgvector local + API
│   ├── Dockerfile.api
│   └── seed.sql
└── espec_tecnica_playbook_sprints_oraculo_virtual_2.md
```

---

## 4. Modelagem Completa do Banco de Dados (PostgreSQL + `pgvector` 384d)

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Perfis / Níveis de Acesso (RBAC Configurável)
CREATE TABLE roles (
    id                    SERIAL PRIMARY KEY,
    slug                  TEXT UNIQUE NOT NULL,
    label                 TEXT NOT NULL,
    access_level          INT NOT NULL,               -- 10=Geral, 20=Estudante, 30=Coordenação, 100=Admin
    daily_extractive_cap  INT NOT NULL DEFAULT 200,   -- Modo Canônico (custo ~R$ 0)
    daily_workers_ai_cap  INT NOT NULL DEFAULT 20,    -- Fallback Cloudflare Workers AI
    is_admin              BOOLEAN NOT NULL DEFAULT FALSE
);

-- 2. Usuários (Identidade Firebase + Autorização Local)
CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    firebase_uid        TEXT UNIQUE,
    email               TEXT UNIQUE NOT NULL,
    full_name           TEXT,
    avatar_url          TEXT,
    role_id             INT NOT NULL REFERENCES roles(id),
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'pending', 'revoked', 'whitelisted')),
    lgpd_accepted_at             TIMESTAMPTZ,
    custom_daily_workers_ai_cap  INT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Solicitações de Ingresso ou Elevação de Nível
CREATE TABLE access_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_role_id   INT NOT NULL REFERENCES roles(id),
    justification       TEXT,
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by         UUID REFERENCES users(id),
    reviewed_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Pastas do Google Drive Monitoradas
CREATE TABLE drive_folders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drive_folder_id     TEXT UNIQUE NOT NULL,
    name                TEXT NOT NULL,
    min_access_level    INT NOT NULL DEFAULT 10,
    authority_weight    INT NOT NULL DEFAULT 2 CHECK (authority_weight BETWEEN 1 AND 3),
                        -- 3=Oficial/Primária, 2=Complementar, 1=Anotação
    mirror_drive_acl    BOOLEAN NOT NULL DEFAULT FALSE,
    sync_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
    drive_page_token    TEXT,
    watch_channel_id    TEXT,
    watch_expiration    TIMESTAMPTZ,
    last_synced_at      TIMESTAMPTZ
);

CREATE TABLE drive_folder_members (
    folder_id           UUID NOT NULL REFERENCES drive_folders(id) ON DELETE CASCADE,
    email               TEXT NOT NULL,
    synced_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (folder_id, email)
);

-- 5. Documentos Indexados
CREATE TABLE documents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    folder_id           UUID NOT NULL REFERENCES drive_folders(id) ON DELETE CASCADE,
    drive_file_id       TEXT UNIQUE NOT NULL,
    title               TEXT NOT NULL,
    mime_type           TEXT NOT NULL,
    file_hash           TEXT NOT NULL,
    doc_year            INT,
    authority_weight    INT NOT NULL CHECK (authority_weight BETWEEN 1 AND 3),
    r2_object_key       TEXT,
    drive_web_url       TEXT,
    media_duration_sec  INT,
    ingestion_status    TEXT NOT NULL DEFAULT 'queued'
                        CHECK (ingestion_status IN ('queued', 'processing', 'indexed', 'error', 'deleted')),
    error_message       TEXT,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Chunks Hierárquicos (Parent-Child) + Embeddings 384d (FastEmbed) + FTS
CREATE TABLE document_chunks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id         UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_index         INT NOT NULL,
    content             TEXT NOT NULL,
    parent_content      TEXT NOT NULL,
    citation_label      TEXT NOT NULL,                -- Ex: "Pág. 14", "Áudio 14:32-15:08"
    start_second        INT,
    embedding           vector(384) NOT NULL,         -- intfloat/multilingual-e5-small (usar prefixo "passage: ")
    fts_vector          tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED,
    CONSTRAINT uq_doc_chunk UNIQUE (document_id, chunk_index)
);

CREATE INDEX idx_chunks_embedding ON document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_chunks_fts       ON document_chunks USING gin (fts_vector);
CREATE INDEX idx_chunks_trgm      ON document_chunks USING gin (content gin_trgm_ops);
CREATE INDEX idx_chunks_doc       ON document_chunks (document_id);

-- 7. Cache Semântico (Isolado por Nível ACL para Zero Vazamento)
-- REGRA DE SEGURANÇA: nunca gravar no cache respostas que utilizem chunks de pastas com mirror_drive_acl = TRUE.
CREATE TABLE semantic_cache (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    effective_level     INT NOT NULL,                 -- Garante que cache de Admin nunca vaze para Geral
    rigor_mode          TEXT NOT NULL CHECK (rigor_mode IN ('canonical', 'synthesis')),
    question_text       TEXT NOT NULL,
    question_embedding  vector(384) NOT NULL,
    answer_markdown     TEXT NOT NULL,
    citations           JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_curated_pin      BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE quando fixado pelo Admin como gabarito
    cache_version       INT NOT NULL DEFAULT 1,       -- Incrementado/invalidado ao re-indexar ou elevar ACL de pastas
    hit_count           INT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_semcache_embedding ON semantic_cache USING hnsw (question_embedding vector_cosine_ops);
CREATE INDEX idx_semcache_level ON semantic_cache (effective_level, rigor_mode);

-- 8. Grafo Vivo Determinístico (Co-ocorrência + spaCy + Glossário)
CREATE TABLE graph_concepts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                TEXT UNIQUE NOT NULL,
    category            TEXT NOT NULL DEFAULT 'conceito',
    summary             TEXT
);

CREATE TABLE graph_document_concepts (
    concept_id          UUID NOT NULL REFERENCES graph_concepts(id) ON DELETE CASCADE,
    document_id         UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    relevance           NUMERIC(4,3) NOT NULL DEFAULT 0.800,
    PRIMARY KEY (concept_id, document_id)
);

CREATE TABLE graph_edges (
    source_concept_id   UUID NOT NULL REFERENCES graph_concepts(id) ON DELETE CASCADE,
    target_concept_id   UUID NOT NULL REFERENCES graph_concepts(id) ON DELETE CASCADE,
    cooccurrence_weight INT NOT NULL DEFAULT 1,
    PRIMARY KEY (source_concept_id, target_concept_id)
);

-- 9. Glossário Oficial
CREATE TABLE glossary_terms (
    id                  SERIAL PRIMARY KEY,
    canonical_term      TEXT UNIQUE NOT NULL,
    variants            TEXT[] NOT NULL DEFAULT '{}',
    definition          TEXT NOT NULL,
    active              BOOLEAN NOT NULL DEFAULT TRUE
);

-- 10. Conversas, Mensagens e Cotas
CREATE TABLE conversations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    gem_slug            TEXT NOT NULL DEFAULT 'oraculo_literal',
    title               TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE messages (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id     UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role                TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content             TEXT NOT NULL,
    rigor_mode          TEXT CHECK (rigor_mode IN ('canonical', 'synthesis')),
    engine_used         TEXT,                         -- 'extractive', 'semantic_cache', 'webgpu_local', 'workers_ai'
    citations           JSONB NOT NULL DEFAULT '[]'::jsonb,
    canvas_payload      JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE quota_usage_daily (
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    usage_date          DATE NOT NULL DEFAULT CURRENT_DATE,
    extractive_count    INT NOT NULL DEFAULT 0,
    webgpu_count        INT NOT NULL DEFAULT 0,
    workers_ai_count    INT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, usage_date)
);

-- 11. Auditoria, Regressão e Configurações White-Label
CREATE TABLE audit_flags (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id          UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id),
    reason              TEXT NOT NULL,
    retrieved_snapshot  JSONB NOT NULL,
    status              TEXT NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'resolved', 'dismissed')),
    admin_notes         TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE regression_tests (
    id                  SERIAL PRIMARY KEY,
    question            TEXT NOT NULL,
    expected_keywords   TEXT[] NOT NULL DEFAULT '{}',
    required_doc_ids    UUID[] NOT NULL DEFAULT '{}',
    rigor_mode          TEXT NOT NULL DEFAULT 'canonical',
    last_score          NUMERIC(5,2),
    last_verdict        TEXT,
    last_run_at         TIMESTAMPTZ
);

CREATE TABLE system_settings (
    key                 TEXT PRIMARY KEY,
    value               JSONB NOT NULL,
    updated_by          UUID REFERENCES users(id),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
    id                  BIGSERIAL PRIMARY KEY,
    actor_user_id       UUID REFERENCES users(id),
    action              TEXT NOT NULL,
    target_ref          TEXT,
    payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed Inicial Obrigatório
INSERT INTO roles (slug, label, access_level, daily_extractive_cap, daily_workers_ai_cap, is_admin) VALUES
('geral',       'Visitante / Geral',       10,  100, 10, FALSE),
('estudante',   'Estudante / Pesquisador', 20,  250, 25, FALSE),
('coordenacao', 'Coordenação / Instrutor', 30,  500, 50, FALSE),
('admin',       'Administrador',           100, 9999, 500, TRUE)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO system_settings (key, value) VALUES
('white_label', '{
  "app_name": "Acervo Vivo IA",
  "subtitle": "Inteligência Doutrinária",
  "primary_color": "#4f8cff",
  "accent_color": "#a855f7",
  "lgpd_notice": "Ao acessar este acervo, você concorda em respeitar os níveis de confidencialidade das pastas autorizadas ao seu perfil e não redistribuir materiais restritos."
}'::jsonb),
('entry_policy', '{"mode": "base_plus_approval", "default_role_slug": "geral"}'::jsonb),
('synthesis_policy', '{"prefer_webgpu": true, "enable_workers_ai_fallback": true, "semantic_cache_enabled": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;
```

---

## 5. Query Obrigatória de Busca Híbrida (RRF 384d + BM25 + ACL)

> **Notas Obrigatórias de Execução:**
> 1. Execute `SET LOCAL hnsw.iterative_scan = 'strict_order';` na transação (`pgvector >= 0.8.0`) para evitar perda de recall quando o filtro ACL de `authorized_docs` descartar vizinhos de pastas restritas.
> 2. O embedding `:query_embedding` deve ser gerado com prefixo `"query: "` (e os chunks indexados com `"passage: "`), exigência do `intfloat/multilingual-e5-small`.
> 3. O `:expanded_query` do `expander.py` deve unir sinônimos com `OR` (ex.: `passe OR fluidoterapia`) para que `websearch_to_tsquery` não exija todos os sinônimos simultaneamente.
> 4. `:top_k` nesta query deve ser `25` (candidatos para o `reranker.py`, que reduz para 5–8 trechos finais).

```sql
WITH authorized_docs AS (
    SELECT d.id, d.title, d.doc_year, d.authority_weight, d.mime_type,
           d.r2_object_key, d.drive_web_url, f.name AS folder_name
    FROM documents d
    JOIN drive_folders f ON f.id = d.folder_id
    WHERE d.ingestion_status = 'indexed'
      AND f.sync_enabled = TRUE
      AND (
          (f.mirror_drive_acl = FALSE AND f.min_access_level <= :effective_level)
          OR (f.mirror_drive_acl = TRUE AND (
              :is_admin = TRUE OR EXISTS (
                  SELECT 1 FROM drive_folder_members m
                  WHERE m.folder_id = f.id AND LOWER(m.email) = LOWER(:user_email)
              )
          ))
      )
),
vector_rank AS (
    SELECT c.id,
           ROW_NUMBER() OVER (ORDER BY c.embedding <=> :query_embedding) AS r_vec,
           (1 - (c.embedding <=> :query_embedding)) AS cosine_sim
    FROM document_chunks c
    JOIN authorized_docs ad ON ad.id = c.document_id
    ORDER BY c.embedding <=> :query_embedding
    LIMIT 25
),
lexical_rank AS (
    SELECT c.id,
           ROW_NUMBER() OVER (
               ORDER BY ts_rank_cd(c.fts_vector, websearch_to_tsquery('portuguese', :expanded_query))
                      + word_similarity(:raw_query, c.content) DESC
           ) AS r_lex
    FROM document_chunks c
    JOIN authorized_docs ad ON ad.id = c.document_id
    WHERE c.fts_vector @@ websearch_to_tsquery('portuguese', :expanded_query)
       OR :raw_query <% c.content
    LIMIT 25
),
rrf AS (
    SELECT COALESCE(v.id, l.id) AS chunk_id,
           COALESCE(1.0 / (60 + v.r_vec), 0.0) + COALESCE(1.0 / (60 + l.r_lex), 0.0) AS rrf_score,
           COALESCE(v.cosine_sim, 0.0) AS cosine_sim
    FROM vector_rank v
    FULL OUTER JOIN lexical_rank l ON l.id = v.id
)
SELECT c.id AS chunk_id,
       c.document_id,
       ad.title,
       ad.folder_name,
       ad.doc_year,
       ad.authority_weight,
       ad.mime_type,
       ad.drive_web_url,
       (ad.r2_object_key IS NOT NULL) AS has_r2_media,
       c.content AS snippet,
       c.parent_content,
       c.citation_label,
       c.start_second,
       r.rrf_score,
       r.cosine_sim
FROM rrf r
JOIN document_chunks c ON c.id = r.chunk_id
JOIN authorized_docs ad ON ad.id = c.document_id
ORDER BY (r.rrf_score * (1.0 + (ad.authority_weight - 1) * 0.12)) DESC
LIMIT :top_k;
```

---

## 6. Contratos de API e Fluxo de Cascata (Extrativo / WebGPU / Workers AI)

### Contrato `POST /v1/chat/stream`

**Request JSON:**
```json
{
  "conversation_id": "uuid-opcional",
  "message": "string",
  "rigor_mode": "canonical | synthesis",
  "gem_slug": "oraculo_literal | tutor_estudo | comparador_versoes | estruturador_roteiros",
  "client_webgpu_ready": true
}
```

**Comportamento por Modo (SSE `text/event-stream`):**
1. **Cache Semântico Hit:** Emite `citations` + `token` (resposta cacheada) + `done` com `engine_used: "semantic_cache"`. Nunca armazena nem serve respostas cujo contexto inclua documentos de pastas com `mirror_drive_acl = TRUE`.
2. **Modo `canonical` (Padrão):** Roda `extractive_composer.py` (0% LLM). Emite `citations` + `token` (Dossiê estruturado: Definição do Glossário, Trechos-chave com frase central destacada, Alerta cronológico se houver anos distintos, links de Áudio) + `done` com `engine_used: "extractive"`.
3. **Modo `synthesis` + `client_webgpu_ready: true`:** O backend **não chama Workers AI**. Emite `citations` + evento `webgpu_context` contendo o `system_prompt` travado (com instrução anti-prompt-injection tratando trechos apenas como dados) e os top 5 `parent_content` autorizados. O PWA executa a síntese localmente na GPU do usuário via `@mlc-ai/web-llm` e, ao terminar, envia `POST /v1/conversations/{id}/messages/save-local` (validado por ownership da conversa, `engine_used == 'webgpu_local'`, limite de tamanho e sem gravar no `semantic_cache`).
4. **Modo `synthesis` + `client_webgpu_ready: false`:** O backend aciona `CloudflareWorkersAISynthesizer` em streaming SSE, emite `citations` + `token` + `done` com `engine_used: "workers_ai"`, grava no `semantic_cache` (apenas se `citations` não vazio e sem pastas `mirror_drive_acl = TRUE`) e incrementa `workers_ai_count`.

**Endpoints Auxiliares de Bootstrap:**
* `GET /v1/public/branding`: Endpoint público (sem JWT) retornando `white_label` (`app_name`, `subtitle`, `primary_color`, `accent_color`, `lgpd_notice`) e `entry_policy` para renderizar `/login` e `manifest.ts` antes da autenticação.
* `GET /v1/conversations/{id}/messages`: Lista histórico paginado validando ownership (`user_id`).

---

## 7. Playbook de Execução por Sprints (Prompts Prontos para Agentes de Código)

> **Como usar:** Anexe este arquivo (`espec_tecnica_playbook_sprints_oraculo_virtual_2.md`) no seu agente de código e execute um sprint por vez.
> **Diretriz FinOps para Agentes:** Localize símbolos/linhas antes de ler (`rg`/`Select-String`), agrupe leituras e edições em paralelo, execute testes com saída compacta (`pytest -q --tb=short`) e evite reler este documento inteiro em turnos subsequentes do mesmo sprint.

### SPRINT 1 — Fundação do Monorepo, PostgreSQL 384d, Firebase Auth e RBAC/ACL

#### Prompt para o Agente de Código
```text
Atue como Arquiteto Full-Stack Sênior. Leia integralmente `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` (Cenário B).

Execute exclusivamente o SPRINT 1 — Fundação, Banco, Auth e RBAC:

1. Crie a estrutura do monorepo conforme a Seção 3 (`apps/web-pwa`, `apps/api-orchestrator`, `apps/worker-ingestion`, `infra/`).
2. Configure `infra/docker-compose.yml` com PostgreSQL 16 (`pgvector/pgvector:pg16`), serviço `api-orchestrator` e `.env.example` da Seção 2.
3. Em `apps/api-orchestrator`:
   - Configure FastAPI + SQLAlchemy 2.0 Async (`asyncpg`) + Alembic.
   - Crie a migration inicial reproduzindo exatamente todo o DDL (`vector(384)`, `semantic_cache`, `graph_edges`, índices HNSW/GIN/trigram e Seed) da Seção 4.
   - Implemente `app/core/security.py` validando JWT do Firebase via `firebase-admin` (com mock controlado apenas em `ENV=test`).
   - Implemente `GET /v1/public/branding`, `GET /v1/auth/me`, `POST /v1/auth/lgpd-accept`, `POST /v1/access-requests` e suporte auditado ao header `X-Impersonate-Level` exclusivo para `is_admin == True`.
4. Em `apps/web-pwa`:
   - Inicialize Next.js 15 (App Router + TypeScript + Tailwind CSS + Lucide Icons) em tema escuro inspirado no Google Gemini.
   - Integre Firebase Auth (Google), tela `/login` com termo LGPD dinâmico e layout protegido exibindo selo estático de perfil (sem dropdown de troca para usuários comuns) e barra de cota.
5. Escreva testes `pytest` validando Whitelist, criação em nível base, bloqueio de `X-Impersonate-Level` para não-admin (403) e aceite LGPD.
```

---

### SPRINT 2 — Pipeline de Ingestão 100% Open-Source (CLI Local + Drive + R2)

#### Prompt para o Agente de Código
```text
Leia `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` e o código do Sprint 1.

Execute exclusivamente o SPRINT 2 — Ingestão Open-Source (Custo R$ 0 em IA):

1. Em `apps/worker-ingestion/worker/`:
   - `extractors.py`:
     - PDFs digitais, DOCX, MD e TXT via `docling` / `pymupdf` preservando títulos e números de página.
     - Fallback automático via `paddleocr` apenas para páginas PDF sem camada de texto ou imagens.
     - Áudios (MP3/M4A/WAV/OGG) via `faster-whisper` (modelo configurável, padrão `small` int8 em CPU) retornando segmentos `{start_second, end_second, text}`.
   - `chunker.py`: chunking hierárquico Parent-Child (~400 / ~1600 tokens) + geração de embeddings em CPU usando `fastembed` (`intfloat/multilingual-e5-small`, 384 dimensões, aplicando o prefixo obrigatório `"passage: "` antes de gerar o vetor).
   - `graph_builder.py`: extração determinística de conceitos usando `spaCy` (`pt_core_news_md`) + termos do `glossary_terms` + TF-IDF, populando `graph_concepts`, `graph_document_concepts` e `graph_edges` (co-ocorrência).
   - `r2_mirror.py`: upload de PDFs e áudios otimizados para o Cloudflare R2 via `boto3`.
   - `drive_sync.py`: sync incremental via Drive API (`changes.list`) com deduplicação por `md5Checksum` e espelhamento opcional de ACL (`drive_folder_members`).
   - `ingest_local.py`: CLI executável (`python -m worker.ingest_local --folder-path ./meu-drive --folder-id <uuid>`) que permite rodar toda a ingestão pesada no computador local do operador a custo zero (gerando `drive_file_id` determinístico `local:<sha256_relpath>` quando não houver ID do Drive), gravando direto no PostgreSQL e no R2.
2. Em `apps/api-orchestrator`:
   - Implemente `GET /v1/media/{document_id}/signed-url` validando ACL e retornando URL assinada do R2 (TTL 15 min), além de `POST /v1/webhooks/drive` validando `X-Goog-Channel-Token` com `hmac.compare_digest`.
3. Crie testes unitários validando deduplicação por hash, geração de embeddings 384d, criação de arestas no grafo e bloqueio 403 em `/v1/media/{id}/signed-url`.
```

---

### SPRINT 3 — Motor Extrativo Canônico, Busca Híbrida RRF, Cache Semântico e Cloudflare Workers AI

#### Prompt para o Agente de Código
```text
Leia `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` e os Sprints 1 e 2.

Execute exclusivamente o SPRINT 3 — Motor Híbrido + Extrativo Canônico + Workers AI Fallback:

1. Em `apps/api-orchestrator/app/rag/`:
   - `embedder.py`: singleton FastEmbed ONNX (`intfloat/multilingual-e5-small`, 384d) carregado no startup, aplicando o prefixo obrigatório `"query: "` nas consultas.
   - `expander.py`: expansão determinística consultando `glossary_terms` ativos (injeta sinônimos e grafias variantes unidos com `OR` na query lexical sem usar LLM).
   - `retriever.py`: implemente EXATAMENTE a query SQL da Seção 5 (`SET LOCAL hnsw.iterative_scan = 'strict_order'`, RRF 384d + BM25 + `word_similarity` + ACL obrigatório, retornando 25 candidatos).
   - `reranker.py`: Cross-Encoder ONNX leve em CPU reordenando os top 25 candidatos para os 5–8 melhores trechos.
   - `semantic_cache.py`: consulta `semantic_cache` filtrando obrigatoriamente `WHERE effective_level = :effective_level AND rigor_mode = :rigor_mode` e similaridade > 0.94. Nunca grava no cache respostas com chunks oriundos de pastas `mirror_drive_acl = TRUE`.
   - `extractive_composer.py`: constrói a resposta do **Modo Canônico** 100% em Python (0% LLM):
     - Se nenhum trecho atingir o limiar mínimo de relevância, retorna literalmente *"Não encontrado nas fontes autorizadas para o seu nível de acesso."*
     - Caso contrário, monta Markdown estruturado com: (a) Definição do Glossário se houver match, (b) Top trechos com a sentença mais relevante em negrito e citação `[1]`, `[Áudio 14:32]`, (c) Bloco de alerta cronológico se houver documentos de anos diferentes comparando versões por `difflib`.
   - `synthesizer.py`: interface `TextSynthesizer` + implementação `CloudflareWorkersAISynthesizer` chamando a REST API do Cloudflare Workers AI em streaming (`stream: true`) com prompt restrito aos trechos recuperados.
   - `pipeline.py`: orquestra SSE conforme Seção 6 (`semantic_cache` → `extractive` → `webgpu_context` se `client_webgpu_ready=true` → `workers_ai` fallback).
2. Implemente `POST /v1/chat/stream`, `POST /v1/conversations/{id}/messages/save-local`, `GET /v1/conversations`, `GET /v1/conversations/{id}/messages`, `POST /v1/feedback/flag`, `GET /v1/graph` e controle de cotas em `app/core/quotas.py`.
3. Crie testes `pytest` validando: isolamento ACL na busca RRF e no `semantic_cache`, resposta canônica sem LLM em <200ms, retorno de `webgpu_context` quando `client_webgpu_ready=true` e bloqueio de cota 429 no Workers AI.
```

---

### SPRINT 4 — Frontend PWA Completo (Chat Gemini + WebGPU Local + Raio-X + Canvas + Grafo)

#### Prompt para o Agente de Código
```text
Leia `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` e os Sprints 1–3.

Execute exclusivamente o SPRINT 4 — Frontend PWA Completo com WebGPU:

1. Configure o PWA em `apps/web-pwa`:
   - `src/app/manifest.ts` dinâmico (White-Label) + `src/app/sw.ts` (Serwist) com `NetworkOnly` obrigatório para `/v1/*` e URLs assinadas do R2.
2. Implemente `src/lib/webgpuSynthesizer.ts` e hook `useWebGPU`:
   - Detecta suporte real a `navigator.gpu` (WebGPU).
   - Permite ao usuário ativar/baixar sob demanda o modelo leve (`@mlc-ai/web-llm`, com barra de progresso em cache no navegador) para rodar o **Modo Síntese** localmente a custo zero no servidor.
   - Se o dispositivo não suportar WebGPU ou o usuário preferir não baixar, envia `client_webgpu_ready: false` automaticamente para usar o fallback Cloudflare Workers AI.
3. Implemente o Workspace de Chat (`src/app/(workspace)/page.tsx`):
   - Seletor **Modo Canônico (Instantâneo / 0% Alucinação)** vs **Modo Síntese (WebGPU / Workers AI)** + badge discreto indicando o motor usado (`Extrativo`, `Cache`, `WebGPU Local` ou `Workers AI`).
   - Streaming SSE suave, citações clicáveis `[1]`, `[Áudio 14:32]`, faixa âmbar de *"Visualizar como..."*, botão *"Solicitar elevação de nível"* e *"Sinalizar imprecisão"*.
4. Implemente `RaioXDrawer.tsx` (com player HTML5 iniciando no `start_second` exato via URL assinada R2), `CanvasStudioDrawer.tsx` (editor Markdown + exportação `.md`/`.pdf`) e `graph/page.tsx` (Grafo Vivo interativo consumindo `GET /v1/graph`).
5. Garanta build limpo (`npm run build`) e layout mobile *Edge-to-Edge*.
```

---

### SPRINT 5 — Módulo Administrativo (5 Abas), Curadoria de Cache Semântico e White-Label

#### Prompt para o Agente de Código
```text
Leia `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` e os Sprints 1–4.

Execute exclusivamente o SPRINT 5 — Módulo Administrativo Completo:

1. Em `apps/api-orchestrator/app/api/v1/admin.py` (protegido por `require_admin` + `audit_logs`):
   - **Aba 1 (Usuários & Aprovações):** CRUD de usuários, Whitelist, revogação, fila `access_requests` e suporte ao modo *"Visualizar como..."*.
   - **Aba 2 (Acervo Drive & ACL):** gestão de pastas (`min_access_level`, `authority_weight`, `mirror_drive_acl`), status de ingestão e instruções/token para rodar o `ingest_local.py` ou sync remoto.
   - **Aba 3 (Cotas & Motores):** métricas de uso por motor (`Extrativo`, `Cache`, `WebGPU Local`, `Workers AI`), toggles de `synthesis_policy` e limites diários por `role`.
   - **Aba 4 (Qualidade, Glossário, Cache & Regressão):** fila `audit_flags` com botão **"Fixar resposta corrigida no Cache Semântico"** (`is_curated_pin = TRUE`), CRUD do `glossary_terms` e executor `POST /v1/admin/regression/run` usando avaliação determinística (Recall@K dos `required_doc_ids` + presença de `expected_keywords`, custo R$ 0).
   - **Aba 5 (White-Label & Políticas):** edição ao vivo de nome, subtítulo, cores CSS, aviso LGPD e política de ingresso.
2. Em `apps/web-pwa/src/app/admin/page.tsx`, implemente as 5 abas completas protegidas por `user.role.is_admin`.
3. Escreva testes validando 403 para não-admins em `/v1/admin/*` e fixação de gabarito no `semantic_cache`.
```

---

### SPRINT 6 — Blindagem, Deploy Produção (Cloudflare + Cloud Run) e QA Final

#### Prompt para o Agente de Código
```text
Leia `espec_tecnica_playbook_sprints_oraculo_virtual_2.md` e os Sprints 1–5.

Execute exclusivamente o SPRINT 6 — Blindagem, Deploy e QA Final:

1. Crie `infra/Dockerfile.api` multi-stage (Python 3.12-slim, pré-download dos pesos ONNX do FastEmbed e Cross-Encoder no build da imagem para cold-start rápido no Cloud Run, usuário não-root, `/healthz`, `uvicorn --workers 1` para não duplicar modelos ONNX em RAM). Documente no deploy do Cloud Run o mínimo de **1–2 GiB RAM e 2 vCPU** (mantendo `worker-ingestion` separado/local para não inflar a imagem da API).
2. Configure headers de segurança na Cloudflare Pages (CSP, HSTS, `X-Frame-Options: DENY`, e `Cross-Origin-Opener-Policy: same-origin-allow-popups` — **nunca** `same-origin` estrito, para não quebrar o popup OAuth do Firebase Auth) e workflows GitHub Actions para deploy do PWA e da API.
3. Crie `apps/api-orchestrator/tests/test_security_redteam.py` validando: isolamento de ACL na busca RRF, isolamento de ACL no `semantic_cache` (incluindo bloqueio de cache para pastas `mirror_drive_acl = TRUE`), bloqueio de `X-Impersonate-Level` para não-admin e bloqueio de URL assinada R2 sem permissão.
4. Gere `DEPLOY_CHECKLIST.md` com o passo a passo enxuto: Firebase Auth → PostgreSQL (Supabase/Neon) → Cloudflare R2 + Workers AI + Pages → Cloud Run → Execução inicial do `ingest_local.py`.
```

---

## 8. Resumo Financeiro Estimado (Cenário B — Operação Mensal)

| Serviço | MVP (até 50 usuários ativos) | Escala (300 usuários ativos) |
| :--- | :--- | :--- |
| **Ingestão, OCR, Áudio e Embeddings (OSS Local/CPU)** | **US$ 0** | **US$ 0** |
| **Modo Canônico + Busca Híbrida + Grafo + Cache** | **US$ 0** | **US$ 0** |
| **Síntese WebGPU (Navegador) + Workers AI (Fallback)** | **US$ 0** (Free Tier) | **US$ 0 – US$ 5** |
| **Cloudflare Pages + WAF + R2 (Egress zero)** | **US$ 0** | **US$ 1 – US$ 5** |
| **Firebase Authentication** | **US$ 0** | **US$ 0** |
| **PostgreSQL + `pgvector` 384d (Supabase/Neon)** | **US$ 0 – US$ 25** | **US$ 25 – US$ 45** |
| **Google Cloud Run (API FastAPI, scale-to-zero)** | **US$ 0 – US$ 5** | **US$ 5 – US$ 15** |
| **Total Estimado / Mês** | **US$ 0 – US$ 30 / mês** | **US$ 31 – US$ 70 / mês** |