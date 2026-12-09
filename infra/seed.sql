-- Extensões e Seed Inicial Obrigatório (Acervo Vivo IA - Cenário B)
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Executado de forma idempotente caso as tabelas já existam via Alembic
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'roles') THEN
        INSERT INTO roles (slug, label, access_level, daily_extractive_cap, daily_workers_ai_cap, is_admin) VALUES
        ('geral',       'Visitante / Geral',       10,  100, 10, FALSE),
        ('estudante',   'Estudante / Pesquisador', 20,  250, 25, FALSE),
        ('coordenacao', 'Coordenação / Instrutor', 30,  500, 50, FALSE),
        ('admin',       'Administrador',           100, 9999, 500, TRUE)
        ON CONFLICT (slug) DO NOTHING;
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'system_settings') THEN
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
    END IF;
END $$;
