-- =============================================================================
-- ARENA VOICE — INTEGRAÇÃO DAS CADEIRAS COM VOTO POPULAR E PÓDIO UNIFICADO
-- ETAPA 1 DE 3: EXTENSÃO DE TABELAS E ESTRUTURA DE DADOS
-- Arquivo: supabase/arena_voice_etapa1_schema.sql
-- =============================================================================
-- DIRETRIZES:
-- - Script estritamente aditivo e retrocompatível.
-- - Eventos existentes permanecem com use_arena_voice = false por padrão.
-- - Não altera, apaga ou recria votos, resultados, perguntas ou eventos existentes.
-- - NÃO EXECUTAR AUTOMATICAMENTE SEM REVISÃO E AUTORIZAÇÃO DO SUPERADMIN.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. PRÉ-VALIDAÇÃO DE TABELAS-BASE EXISTENTES
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.events') IS NULL THEN
    RAISE EXCEPTION 'Abortando: tabela public.events não encontrada.' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.projects') IS NULL THEN
    RAISE EXCEPTION 'Abortando: tabela public.projects não encontrada.' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.event_settings') IS NULL THEN
    RAISE EXCEPTION 'Abortando: tabela public.event_settings não encontrada. Aplique a Etapa 4 antes.' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.results') IS NULL THEN
    RAISE EXCEPTION 'Abortando: tabela public.results não encontrada.' USING ERRCODE = 'P0001';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. EXTENSÃO DA TABELA public.event_settings (1:1 POR EVENTO)
-- -----------------------------------------------------------------------------
ALTER TABLE public.event_settings
  ADD COLUMN IF NOT EXISTS use_arena_voice boolean NOT NULL DEFAULT false;

ALTER TABLE public.event_settings
  ADD COLUMN IF NOT EXISTS arena_voice_weight numeric(5,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.event_settings
  ADD COLUMN IF NOT EXISTS chairs_count integer NOT NULL DEFAULT 0;

-- Constraints de integridade para os novos campos em event_settings
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_event_settings_arena_voice_weight'
      AND conrelid = 'public.event_settings'::regclass
  ) THEN
    ALTER TABLE public.event_settings
      ADD CONSTRAINT chk_event_settings_arena_voice_weight
      CHECK (arena_voice_weight BETWEEN 0.00 AND 100.00);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_event_settings_chairs_count'
      AND conrelid = 'public.event_settings'::regclass
  ) THEN
    ALTER TABLE public.event_settings
      ADD CONSTRAINT chk_event_settings_chairs_count
      CHECK (chairs_count BETWEEN 0 AND 5);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_event_settings_arena_voice_consistency'
      AND conrelid = 'public.event_settings'::regclass
  ) THEN
    ALTER TABLE public.event_settings
      ADD CONSTRAINT chk_event_settings_arena_voice_consistency
      CHECK (
        NOT use_arena_voice
        OR (
          chairs_count BETWEEN 1 AND 5
          AND popular_vote_weight > 0.00
          AND arena_voice_weight > 0.00
          AND ROUND(popular_vote_weight + arena_voice_weight, 2) = 100.00
        )
      );
  END IF;
END $$;

COMMENT ON COLUMN public.event_settings.use_arena_voice IS 'Define se o evento combina pontuação das cadeiras do Arena Voice com o Voto Popular.';
COMMENT ON COLUMN public.event_settings.arena_voice_weight IS 'Peso percentual do Arena Voice (cadeiras) na nota final (0.00% a 100.00%).';
COMMENT ON COLUMN public.event_settings.chairs_count IS 'Quantidade de cadeiras configuradas para o evento (0 se desativado, 1 a 5 se ativado).';

-- -----------------------------------------------------------------------------
-- 2. TABELA public.event_arena_chairs (PESOS INDIVIDUAIS POR CADEIRA DO EVENTO)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_arena_chairs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  chair_number integer NOT NULL CHECK (chair_number BETWEEN 1 AND 5),
  label text NOT NULL DEFAULT '',
  weight numeric(10,2) NOT NULL CHECK (weight > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_event_arena_chairs_event_number UNIQUE (event_id, chair_number)
);

COMMENT ON TABLE public.event_arena_chairs IS 'Configuração individual de cadeiras e seus respectivos pesos por evento.';

CREATE INDEX IF NOT EXISTS idx_event_arena_chairs_event
  ON public.event_arena_chairs(event_id, chair_number ASC);

-- -----------------------------------------------------------------------------
-- 3. TABELA public.project_chair_evaluations (REGISTRO INDIVIDUAL POR PROJETO)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_chair_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  chair_id uuid NOT NULL REFERENCES public.event_arena_chairs(id) ON DELETE CASCADE,
  chair_number integer NOT NULL CHECK (chair_number BETWEEN 1 AND 5),
  turned boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_project_chair_eval_project_chair UNIQUE (project_id, chair_id),
  CONSTRAINT uq_project_chair_eval_event_project_num UNIQUE (event_id, project_id, chair_number)
);

COMMENT ON TABLE public.project_chair_evaluations IS 'Registro individual das cadeiras que viraram ou não viraram para cada projeto.';

CREATE INDEX IF NOT EXISTS idx_project_chair_eval_event_project
  ON public.project_chair_evaluations(event_id, project_id);

-- -----------------------------------------------------------------------------
-- 4. TABELA public.arena_chair_audit_logs (AUDITORIA IMUTÁVEL DAS CADEIRAS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.arena_chair_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  chair_number integer NOT NULL CHECK (chair_number BETWEEN 1 AND 5),
  old_turned boolean,
  new_turned boolean NOT NULL,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  action_type text NOT NULL DEFAULT 'chair_toggle',
  reason text
);

COMMENT ON TABLE public.arena_chair_audit_logs IS 'Trilha de auditoria de todas as marcações e correções de cadeiras por evento.';

CREATE INDEX IF NOT EXISTS idx_arena_chair_audit_event_date
  ON public.arena_chair_audit_logs(event_id, changed_at DESC);

-- -----------------------------------------------------------------------------
-- 5. EXTENSÃO DA TABELA public.results PARA PÓDIO UNIFICADO E TELÃO SEGURO
-- -----------------------------------------------------------------------------
-- Amplia popular_points de numeric(4,2) (máx 99.99) para numeric(6,2) para suportar até 100.00 pts
ALTER TABLE public.results
  ALTER COLUMN popular_points TYPE numeric(6,2);

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_turned_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_turned_weight numeric(10,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_total_weight numeric(10,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_percentage numeric(6,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_points numeric(6,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS arena_voice_weight numeric(5,2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS final_score numeric(6,2);

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS chairs_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.results.arena_voice_turned_count IS 'Quantidade de cadeiras que viraram para este projeto.';
COMMENT ON COLUMN public.results.arena_voice_points IS 'Pontuação ponderada do Arena Voice obtida pelo projeto.';
COMMENT ON COLUMN public.results.final_score IS 'Nota final combinada oficial (Voto Popular + Arena Voice quando habilitado).';
COMMENT ON COLUMN public.results.chairs_breakdown IS 'Resumo seguro das cadeiras (número, rótulo, peso e status) sem dados administrativos.';

CREATE INDEX IF NOT EXISTS idx_results_event_final_score
  ON public.results(event_id, final_score DESC NULLS LAST);

-- Garante Replica Identity FULL para eventos Realtime íntegros
ALTER TABLE public.event_arena_chairs REPLICA IDENTITY FULL;
ALTER TABLE public.project_chair_evaluations REPLICA IDENTITY FULL;

-- Adiciona event_arena_chairs e project_chair_evaluations ao Realtime (protegido por RLS)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'event_arena_chairs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.event_arena_chairs;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'project_chair_evaluations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.project_chair_evaluations;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
