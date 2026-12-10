-- =============================================================================
-- ARENA VOICE — RPC PÚBLICA SEGURA PARA O TELÃO OFICIAL (PÓDIO UNIFICADO)
-- Arquivo: supabase/arena_voice_public_podium_rpc.sql
-- =============================================================================
-- OBJETIVO:
-- - Garantir que o Telão Oficial (/telao, /telao/:eventId, /resultados/telao)
--   receba exatamente os mesmos resultados combinados (Voto Popular + Arena Voice)
--   que o Painel Administrativo, calculados diretamente a partir das tabelas
--   event_settings, event_questions, votes, vote_answers, event_arena_chairs e
--   project_chair_evaluations.
-- - Segurança estrita:
--   * Só retorna os resultados quando events.results_published = true
--     (ou quando chamado por Administrador/Superadmin autenticado com acesso ao evento).
--   * NÃO expõe logs de auditoria, identidades administrativas nem UIDs de eleitores.
-- - NÃO EXECUTAR AUTOMATICAMENTE SEM REVISÃO E AUTORIZAÇÃO DO SUPERADMIN.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_public_podium(
  p_event_id text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event record;
  v_settings public.event_settings;
  v_event_weight numeric(5,2);
  v_use_arena boolean := false;
  v_arena_weight numeric(5,2) := 0.00;
  v_chairs_count integer := 0;
  v_is_allowed boolean := false;
  v_results json;
BEGIN
  IF p_event_id IS NULL OR trim(p_event_id) = '' THEN
    RAISE EXCEPTION 'ID do evento é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT id, results_published INTO v_event
  FROM public.events
  WHERE id = p_event_id;

  IF NOT FOUND THEN
    RETURN json_build_object(
      'success', false,
      'published', false,
      'results', '[]'::json
    );
  END IF;

  v_is_allowed := COALESCE(v_event.results_published, false)
    OR (auth.uid() IS NOT NULL AND public.is_admin() AND public.has_event_access(p_event_id));

  SELECT * INTO v_settings
  FROM public.event_settings
  WHERE event_id = p_event_id;

  v_event_weight := COALESCE(v_settings.popular_vote_weight, 20.00);
  v_use_arena := COALESCE(v_settings.use_arena_voice, false);
  v_arena_weight := CASE WHEN v_use_arena THEN COALESCE(v_settings.arena_voice_weight, 0.00) ELSE 0.00 END;
  v_chairs_count := CASE WHEN v_use_arena THEN COALESCE(v_settings.chairs_count, 0) ELSE 0 END;

  -- Nunca vaza resultados públicos antes da liberação oficial
  IF NOT v_is_allowed THEN
    RETURN json_build_object(
      'success', true,
      'published', false,
      'event_id', p_event_id,
      'popular_vote_weight', v_event_weight,
      'use_arena_voice', v_use_arena,
      'arena_voice_weight', v_arena_weight,
      'chairs_count', v_chairs_count,
      'results', '[]'::json
    );
  END IF;

  SELECT json_agg(row_to_json(r))
  INTO v_results
  FROM (
    SELECT
      COALESCE(res.id, p.event_id || '_' || p.id) AS id,
      p.event_id,
      p.id AS project_id,
      COALESCE(res.total_votes, 0) AS total_votes,
      COALESCE(res.sum_innovation, 0) AS sum_innovation,
      COALESCE(res.sum_impact, 0) AS sum_impact,
      COALESCE(res.sum_development, 0) AS sum_development,
      res.average_innovation,
      res.average_impact,
      res.average_development,
      res.average_general,
      res.percentage,
      res.popular_points,
      v_event_weight AS popular_vote_weight,
      COALESCE(res.questions_metrics, '[]'::jsonb) AS questions_metrics,
      CASE
        WHEN v_use_arena THEN COALESCE(chair_agg.turned_count, res.arena_voice_turned_count, 0)
        ELSE 0
      END AS arena_voice_turned_count,
      CASE
        WHEN v_use_arena THEN COALESCE(chair_agg.turned_weight, res.arena_voice_turned_weight, 0.00)
        ELSE 0.00
      END AS arena_voice_turned_weight,
      CASE
        WHEN v_use_arena THEN COALESCE(chair_agg.total_weight, res.arena_voice_total_weight, 0.00)
        ELSE 0.00
      END AS arena_voice_total_weight,
      CASE
        WHEN v_use_arena AND COALESCE(chair_agg.total_weight, 0) > 0
          THEN ROUND((chair_agg.turned_weight / chair_agg.total_weight) * 100.0, 2)
        WHEN v_use_arena THEN COALESCE(res.arena_voice_percentage, 0.00)
        ELSE 0.00
      END AS arena_voice_percentage,
      CASE
        WHEN v_use_arena AND COALESCE(chair_agg.total_weight, 0) > 0
          THEN ROUND((chair_agg.turned_weight / chair_agg.total_weight) * v_arena_weight, 2)
        WHEN v_use_arena THEN COALESCE(res.arena_voice_points, 0.00)
        ELSE 0.00
      END AS arena_voice_points,
      v_arena_weight AS arena_voice_weight,
      CASE
        WHEN v_use_arena THEN
          CASE
            WHEN COALESCE(res.total_votes, 0) = 0 AND NOT COALESCE(chair_agg.has_record, false) THEN NULL
            ELSE ROUND(
              COALESCE(CASE WHEN COALESCE(res.total_votes, 0) > 0 THEN res.popular_points ELSE 0.00 END, 0.00) +
              COALESCE(
                CASE
                  WHEN COALESCE(chair_agg.total_weight, 0) > 0
                    THEN (chair_agg.turned_weight / chair_agg.total_weight) * v_arena_weight
                  ELSE res.arena_voice_points
                END,
                0.00
              ),
              2
            )
          END
        ELSE CASE WHEN COALESCE(res.total_votes, 0) > 0 THEN res.popular_points ELSE NULL END
      END AS final_score,
      CASE
        WHEN v_use_arena AND jsonb_array_length(COALESCE(chair_agg.breakdown, '[]'::jsonb)) > 0
          THEN chair_agg.breakdown
        WHEN v_use_arena THEN COALESCE(res.chairs_breakdown, '[]'::jsonb)
        ELSE '[]'::jsonb
      END AS chairs_breakdown,
      CASE
        WHEN v_use_arena THEN COALESCE(chair_agg.has_record, false)
        ELSE false
      END AS has_chair_record,
      COALESCE(res.updated_at, now()) AS updated_at
    FROM public.projects p
    LEFT JOIN public.results res
      ON res.project_id = p.id
     AND res.event_id = p.event_id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(SUM(c.weight), 0)::numeric(10,2) AS total_weight,
        COALESCE(SUM(c.weight) FILTER (WHERE COALESCE(e.turned, false) = true), 0)::numeric(10,2) AS turned_weight,
        COUNT(*) FILTER (WHERE COALESCE(e.turned, false) = true)::int AS turned_count,
        EXISTS (
          SELECT 1 FROM public.project_chair_evaluations e0
          WHERE e0.event_id = p.event_id AND e0.project_id = p.id
        ) AS has_record,
        COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'chair_number', c.chair_number,
              'label', c.label,
              'weight', c.weight,
              'turned', COALESCE(e.turned, false)
            ) ORDER BY c.chair_number ASC
          ),
          '[]'::jsonb
        ) AS breakdown
      FROM public.event_arena_chairs c
      LEFT JOIN public.project_chair_evaluations e
        ON e.chair_id = c.id
       AND e.event_id = p.event_id
       AND e.project_id = p.id
      WHERE c.event_id = p.event_id
    ) chair_agg ON true
    WHERE p.event_id = p_event_id
    ORDER BY p."order" ASC
  ) r;

  RETURN json_build_object(
    'success', true,
    'published', true,
    'event_id', p_event_id,
    'popular_vote_weight', v_event_weight,
    'use_arena_voice', v_use_arena,
    'arena_voice_weight', v_arena_weight,
    'chairs_count', v_chairs_count,
    'results', COALESCE(v_results, '[]'::json)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_podium(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_podium(text) TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
