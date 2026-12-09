"""Initial schema (PostgreSQL + pgvector 384d + ACL + Seed)

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-09
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE EXTENSION IF NOT EXISTS vector;
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        CREATE EXTENSION IF NOT EXISTS pgcrypto;

        CREATE TABLE roles (
            id                    SERIAL PRIMARY KEY,
            slug                  TEXT UNIQUE NOT NULL,
            label                 TEXT NOT NULL,
            access_level          INT NOT NULL,
            daily_extractive_cap  INT NOT NULL DEFAULT 200,
            daily_workers_ai_cap  INT NOT NULL DEFAULT 20,
            is_admin              BOOLEAN NOT NULL DEFAULT FALSE
        );

        CREATE TABLE users (
            id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            firebase_uid                 TEXT UNIQUE,
            email                        TEXT UNIQUE NOT NULL,
            full_name                    TEXT,
            avatar_url                   TEXT,
            role_id                      INT NOT NULL REFERENCES roles(id),
            status                       TEXT NOT NULL DEFAULT 'active'
                                         CHECK (status IN ('active', 'pending', 'revoked', 'whitelisted')),
            lgpd_accepted_at             TIMESTAMPTZ,
            custom_daily_workers_ai_cap  INT,
            created_at                   TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at                   TIMESTAMPTZ NOT NULL DEFAULT now()
        );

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

        CREATE TABLE drive_folders (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            drive_folder_id     TEXT UNIQUE NOT NULL,
            name                TEXT NOT NULL,
            min_access_level    INT NOT NULL DEFAULT 10,
            authority_weight    INT NOT NULL DEFAULT 2 CHECK (authority_weight BETWEEN 1 AND 3),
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

        CREATE TABLE document_chunks (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            document_id         UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
            chunk_index         INT NOT NULL,
            content             TEXT NOT NULL,
            parent_content      TEXT NOT NULL,
            citation_label      TEXT NOT NULL,
            start_second        INT,
            embedding           vector(384) NOT NULL,
            fts_vector          tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED,
            CONSTRAINT uq_doc_chunk UNIQUE (document_id, chunk_index)
        );

        CREATE INDEX idx_chunks_embedding ON document_chunks USING hnsw (embedding vector_cosine_ops);
        CREATE INDEX idx_chunks_fts       ON document_chunks USING gin (fts_vector);
        CREATE INDEX idx_chunks_trgm      ON document_chunks USING gin (content gin_trgm_ops);
        CREATE INDEX idx_chunks_doc       ON document_chunks (document_id);

        CREATE TABLE semantic_cache (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            effective_level     INT NOT NULL,
            rigor_mode          TEXT NOT NULL CHECK (rigor_mode IN ('canonical', 'synthesis')),
            question_text       TEXT NOT NULL,
            question_embedding  vector(384) NOT NULL,
            answer_markdown     TEXT NOT NULL,
            citations           JSONB NOT NULL DEFAULT '[]'::jsonb,
            is_curated_pin      BOOLEAN NOT NULL DEFAULT FALSE,
            cache_version       INT NOT NULL DEFAULT 1,
            hit_count           INT NOT NULL DEFAULT 0,
            created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE INDEX idx_semcache_embedding ON semantic_cache USING hnsw (question_embedding vector_cosine_ops);
        CREATE INDEX idx_semcache_level ON semantic_cache (effective_level, rigor_mode);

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

        CREATE TABLE glossary_terms (
            id                  SERIAL PRIMARY KEY,
            canonical_term      TEXT UNIQUE NOT NULL,
            variants            TEXT[] NOT NULL DEFAULT '{}',
            definition          TEXT NOT NULL,
            active              BOOLEAN NOT NULL DEFAULT TRUE
        );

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
            engine_used         TEXT,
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
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS audit_logs, system_settings, regression_tests, audit_flags,
            quota_usage_daily, messages, conversations, glossary_terms, graph_edges,
            graph_document_concepts, graph_concepts, semantic_cache, document_chunks,
            documents, drive_folder_members, drive_folders, access_requests, users, roles CASCADE;
        """
    )
