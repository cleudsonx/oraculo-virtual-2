export interface RoleInfo {
  slug: string;
  label: string;
  access_level: number;
  is_admin: boolean;
}

export interface QuotaInfo {
  extractive_used: number;
  extractive_cap: number;
  webgpu_used: number;
  workers_ai_used: number;
  workers_ai_cap: number;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  status: string;
  lgpd_accepted_at: string | null;
  role: RoleInfo;
  effective_level: number;
  effective_is_admin: boolean;
  is_impersonating: boolean;
  quota: QuotaInfo;
}

export interface WhiteLabelSettings {
  app_name: string;
  subtitle: string;
  primary_color: string;
  accent_color: string;
  lgpd_notice: string;
}

export interface PublicBranding {
  white_label: WhiteLabelSettings;
  entry_policy: {
    mode: string;
    default_role_slug: string;
  };
}

export type RigorMode = "canonical" | "synthesis";
export type GemSlug =
  | "oraculo_literal"
  | "tutor_estudo"
  | "comparador_versoes"
  | "estruturador_roteiros";

export type EngineUsed =
  | "extractive"
  | "semantic_cache"
  | "webgpu_local"
  | "workers_ai";

export interface CitationItem {
  index: number;
  chunk_id: string;
  document_id: string;
  title: string;
  folder_name: string;
  doc_year: number | null;
  citation_label: string;
  start_second: number | null;
  has_r2_media: boolean;
  drive_web_url: string | null;
  snippet: string;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  rigor_mode?: RigorMode | null;
  engine_used?: EngineUsed | string | null;
  citations: CitationItem[];
  suggestions?: string[];
  created_at?: string;
}

export interface ConversationSummary {
  id: string;
  gem_slug: GemSlug;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface GraphNode {
  id: string;
  name: string;
  category: string;
  summary: string | null;
  document_ids?: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SourceDocument {
  id: string;
  title: string;
  folder_name: string;
  doc_year: number | null;
  authority_weight: number;
  mime_type: string;
  has_r2_media: boolean;
  summary_excerpt?: string | null;
  key_topics?: string[];
}
