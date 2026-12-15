import uuid
from datetime import date, datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.db.session import Base


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    access_level: Mapped[int] = mapped_column(Integer, nullable=False)
    daily_extractive_cap: Mapped[int] = mapped_column(Integer, nullable=False, default=200)
    daily_workers_ai_cap: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    is_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    users: Mapped[list["User"]] = relationship(back_populates="role")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'pending', 'revoked', 'whitelisted')", name="ck_users_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    firebase_uid: Mapped[str | None] = mapped_column(Text, unique=True, nullable=True)
    email: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    full_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="active")
    lgpd_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    custom_daily_workers_ai_cap: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    role: Mapped["Role"] = relationship(back_populates="users", lazy="joined")


class AccessRequest(Base):
    __tablename__ = "access_requests"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected')", name="ck_access_requests_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    requested_role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), nullable=False)
    justification: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="pending")
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class DriveFolder(Base):
    __tablename__ = "drive_folders"
    __table_args__ = (
        CheckConstraint("authority_weight BETWEEN 1 AND 3", name="ck_drive_folders_authority"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    drive_folder_id: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    min_access_level: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    authority_weight: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    mirror_drive_acl: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sync_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    drive_page_token: Mapped[str | None] = mapped_column(Text, nullable=True)
    resource_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    watch_channel_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    watch_expiration: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DriveFolderMember(Base):
    __tablename__ = "drive_folder_members"

    folder_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drive_folders.id", ondelete="CASCADE"), primary_key=True)
    email: Mapped[str] = mapped_column(Text, primary_key=True)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint("authority_weight BETWEEN 1 AND 3", name="ck_documents_authority"),
        CheckConstraint(
            "ingestion_status IN ('queued', 'processing', 'indexed', 'error', 'deleted')",
            name="ck_documents_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    folder_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drive_folders.id", ondelete="CASCADE"), nullable=False)
    drive_file_id: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    file_hash: Mapped[str] = mapped_column(Text, nullable=False)
    doc_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    authority_weight: Mapped[int] = mapped_column(Integer, nullable=False)
    r2_object_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    drive_web_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    media_duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ingestion_status: Mapped[str] = mapped_column(Text, nullable=False, default="queued")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB().with_variant(JSON, "sqlite"), nullable=False, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class DocumentChunk(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        UniqueConstraint("document_id", "chunk_index", name="uq_doc_chunk"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    parent_content: Mapped[str] = mapped_column(Text, nullable=False)
    citation_label: Mapped[str] = mapped_column(Text, nullable=False)
    start_second: Mapped[int | None] = mapped_column(Integer, nullable=True)
    embedding: Mapped[Any] = mapped_column(Vector(384), nullable=False)
    # fts_vector é coluna GENERATED ALWAYS STORED no PostgreSQL, consultada via _HYBRID_SQL


class SemanticCache(Base):
    __tablename__ = "semantic_cache"
    __table_args__ = (
        CheckConstraint("rigor_mode IN ('canonical', 'synthesis')", name="ck_semcache_rigor"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    effective_level: Mapped[int] = mapped_column(Integer, nullable=False)
    rigor_mode: Mapped[str] = mapped_column(Text, nullable=False)
    gem_slug: Mapped[str] = mapped_column(Text, nullable=False, default="oraculo_literal")
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    question_embedding: Mapped[Any] = mapped_column(Vector(384), nullable=False)
    answer_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[list[Any]] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=False, default=list)
    is_curated_pin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    cache_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    hit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class GraphConcept(Base):
    __tablename__ = "graph_concepts"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False, default="conceito")
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)


class GraphDocumentConcept(Base):
    __tablename__ = "graph_document_concepts"

    concept_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("graph_concepts.id", ondelete="CASCADE"), primary_key=True)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True)
    relevance: Mapped[float] = mapped_column(Numeric(4, 3), nullable=False, default=0.800)


class GraphEdge(Base):
    __tablename__ = "graph_edges"

    source_concept_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("graph_concepts.id", ondelete="CASCADE"), primary_key=True)
    target_concept_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("graph_concepts.id", ondelete="CASCADE"), primary_key=True)
    cooccurrence_weight: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class GlossaryTerm(Base):
    __tablename__ = "glossary_terms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    canonical_term: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    variants: Mapped[list[str]] = mapped_column(ARRAY(Text).with_variant(JSON, "sqlite"), nullable=False, default=list)
    definition: Mapped[str] = mapped_column(Text, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    gem_slug: Mapped[str] = mapped_column(Text, nullable=False, default="oraculo_literal")
    title: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="ck_messages_role"),
        CheckConstraint("rigor_mode IN ('canonical', 'synthesis')", name="ck_messages_rigor"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    rigor_mode: Mapped[str | None] = mapped_column(Text, nullable=True)
    engine_used: Mapped[str | None] = mapped_column(Text, nullable=True)
    citations: Mapped[list[Any]] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=False, default=list)
    canvas_payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class QuotaUsageDaily(Base):
    __tablename__ = "quota_usage_daily"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    usage_date: Mapped[date] = mapped_column(Date, primary_key=True, default=date.today)
    extractive_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    webgpu_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    workers_ai_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class AuditFlag(Base):
    __tablename__ = "audit_flags"
    __table_args__ = (
        CheckConstraint("status IN ('open', 'resolved', 'dismissed')", name="ck_audit_flags_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    retrieved_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="open")
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class RegressionTest(Base):
    __tablename__ = "regression_tests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    expected_keywords: Mapped[list[str]] = mapped_column(ARRAY(Text).with_variant(JSON, "sqlite"), nullable=False, default=list)
    required_doc_ids: Mapped[list[uuid.UUID]] = mapped_column(ARRAY(UUID(as_uuid=True)).with_variant(JSON, "sqlite"), nullable=False, default=list)
    rigor_mode: Mapped[str] = mapped_column(Text, nullable=False, default="canonical")
    last_score: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    last_verdict: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[dict[str, Any]] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    target_ref: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB().with_variant(JSON, "sqlite"), nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
