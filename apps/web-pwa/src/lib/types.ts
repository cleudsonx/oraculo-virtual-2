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
