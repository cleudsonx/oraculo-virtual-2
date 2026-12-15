"""Schema parity (drive_folders.resource_key, semantic_cache.gem_slug) and covering FK/query indexes.

Revision ID: 0002_schema_parity_and_indexes
Revises: 0001_initial_schema
Create Date: 2026-12-15
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0002_schema_parity_and_indexes"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE drive_folders ADD COLUMN IF NOT EXISTS resource_key TEXT;
        ALTER TABLE semantic_cache ADD COLUMN IF NOT EXISTS gem_slug TEXT NOT NULL DEFAULT 'oraculo_literal';

        CREATE INDEX IF NOT EXISTS idx_semcache_level_gem ON semantic_cache (effective_level, rigor_mode, gem_slug);
        CREATE INDEX IF NOT EXISTS idx_documents_folder_status ON documents (folder_id, ingestion_status);
        CREATE INDEX IF NOT EXISTS idx_conv_user_updated ON conversations (user_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_msg_conv_created ON messages (conversation_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_audit_flags_message ON audit_flags (message_id);
        CREATE INDEX IF NOT EXISTS idx_audit_flags_user ON audit_flags (user_id);
        CREATE INDEX IF NOT EXISTS idx_audit_flags_status_created ON audit_flags (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_user_id);
        CREATE INDEX IF NOT EXISTS idx_access_req_user_status ON access_requests (user_id, status);
        CREATE INDEX IF NOT EXISTS idx_access_req_role ON access_requests (requested_role_id);
        CREATE INDEX IF NOT EXISTS idx_access_req_reviewer ON access_requests (reviewed_by);
        CREATE INDEX IF NOT EXISTS idx_gdc_document ON graph_document_concepts (document_id);
        CREATE INDEX IF NOT EXISTS idx_graph_edges_target ON graph_edges (target_concept_id);
        CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by ON system_settings (updated_by);
        CREATE INDEX IF NOT EXISTS idx_users_role_id ON users (role_id);
        CREATE INDEX IF NOT EXISTS idx_drive_members_lower_email ON drive_folder_members (LOWER(email));
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS idx_drive_members_lower_email;
        DROP INDEX IF EXISTS idx_users_role_id;
        DROP INDEX IF EXISTS idx_system_settings_updated_by;
        DROP INDEX IF EXISTS idx_graph_edges_target;
        DROP INDEX IF EXISTS idx_gdc_document;
        DROP INDEX IF EXISTS idx_access_req_reviewer;
        DROP INDEX IF EXISTS idx_access_req_role;
        DROP INDEX IF EXISTS idx_access_req_user_status;
        DROP INDEX IF EXISTS idx_audit_logs_actor;
        DROP INDEX IF EXISTS idx_audit_flags_status_created;
        DROP INDEX IF EXISTS idx_audit_flags_user;
        DROP INDEX IF EXISTS idx_audit_flags_message;
        DROP INDEX IF EXISTS idx_msg_conv_created;
        DROP INDEX IF EXISTS idx_conv_user_updated;
        DROP INDEX IF EXISTS idx_documents_folder_status;
        DROP INDEX IF EXISTS idx_semcache_level_gem;
        ALTER TABLE semantic_cache DROP COLUMN IF EXISTS gem_slug;
        """
    )
