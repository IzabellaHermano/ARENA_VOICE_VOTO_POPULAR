-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- SCRIPT DE ROLLBACK: APURAÇÃO DE PERGUNTAS E PESO DO VOTO POPULAR
-- Arquivo: supabase/rollback_questions_apuracao.sql
-- Autor: Engenharia Arena Voice
-- Data: 27/11/2026
-- =============================================================================
-- Finalidade:
-- Reverte as alterações realizadas pelo patch patch_questions_apuracao.sql,
-- restaurando o estado anterior das funções submit_vote, reconcile_results
-- e get_admin_results sem utilizar DROP ... CASCADE.
-- =============================================================================

-- 1. Restaura reconcile_results anterior da Etapa 4
CREATE OR REPLACE FUNCTION public.reconcile_results(
  p_event_id text,
  p_project_id text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec record;
  v_weight_setting numeric(5,2);
  v_weight numeric(5,2);
  v_avg_general numeric(5,2);
  v_percentage numeric(5,2);
  v_popular_pts numeric(5,2);
  v_q_metrics jsonb := '[]'::jsonb;
  v_has_dynamic boolean := false;
  v_all_results json;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado: Administrador não autorizado para este evento.'
      USING ERRCODE = '42501';
  END IF;

  IF p_project_id IS NULL THEN
    SELECT COALESCE(json_agg(public.reconcile_results(p_event_id, p.id)), '[]'::json)
      INTO v_all_results
      FROM public.projects p
     WHERE p.event_id = p_event_id;

    RETURN json_build_object('success', true, 'event_id', p_event_id, 'results', v_all_results);
  END IF;

  SELECT popular_vote_weight INTO v_weight_setting
  FROM public.event_settings
  WHERE event_id = p_event_id;

  v_weight := COALESCE(v_weight_setting, 20.00);

  IF EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.results_published = true) THEN
    RAISE EXCEPTION 'Os resultados deste evento já foram publicados; a reapuração exige procedimento explícito e auditável.'
      USING ERRCODE = '55000';
  END IF;

  SELECT
    p_event_id AS event_id,
    p_project_id AS project_id,
    COUNT(v.id)::int AS total_votes,
    COALESCE(SUM(v.innovation_score), 0)::int AS sum_inno,
    COALESCE(SUM(v.cptm_impact_score), 0)::int AS sum_imp,
    COALESCE(SUM(v.development_score), 0)::int AS sum_dev
  INTO v_rec
  FROM public.votes v
  WHERE v.event_id = p_event_id
    AND v.project_id = p_project_id;

  IF to_regclass('public.vote_answers') IS NOT NULL THEN
    EXECUTE '
      SELECT EXISTS (
        SELECT 1 FROM public.vote_answers va
        JOIN public.votes v ON v.id = va.vote_id
        WHERE v.event_id = $1 AND v.project_id = $2
      )'
    INTO v_has_dynamic
    USING p_event_id, p_project_id;

    IF v_has_dynamic THEN
      EXECUTE '
        SELECT COALESCE(ROUND(AVG(va.score)::numeric, 2), 0)
        FROM public.vote_answers va
        JOIN public.votes v ON v.id = va.vote_id
        WHERE v.event_id = $1 AND v.project_id = $2'
      INTO v_avg_general
      USING p_event_id, p_project_id;
    END IF;
  END IF;

  IF NOT v_has_dynamic THEN
    IF v_rec.total_votes > 0 THEN
      v_avg_general := ROUND(
        ((v_rec.sum_inno + v_rec.sum_imp + v_rec.sum_dev)::numeric / 3.0) / v_rec.total_votes,
        2
      );
    ELSE
      v_avg_general := 0;
    END IF;
  END IF;

  IF v_avg_general IS NULL THEN
    v_avg_general := 0;
  END IF;

  v_percentage := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * 100.0, 2)
    ELSE 0
  END;

  v_popular_pts := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * v_weight, 2)
    ELSE 0
  END;

  INSERT INTO public.results (
    id,
    event_id,
    project_id,
    total_votes,
    sum_innovation,
    sum_impact,
    sum_development,
    average_innovation,
    average_impact,
    average_development,
    average_general,
    percentage,
    popular_points,
    popular_vote_weight,
    questions_metrics,
    updated_at
  )
  VALUES (
    v_rec.event_id || '_' || v_rec.project_id,
    v_rec.event_id,
    v_rec.project_id,
    v_rec.total_votes,
    v_rec.sum_inno,
    v_rec.sum_imp,
    v_rec.sum_dev,
    CASE WHEN v_rec.total_votes > 0 THEN ROUND(v_rec.sum_inno::numeric / v_rec.total_votes, 2) ELSE 0 END,
    CASE WHEN v_rec.total_votes > 0 THEN ROUND(v_rec.sum_imp::numeric / v_rec.total_votes, 2) ELSE 0 END,
    CASE WHEN v_rec.total_votes > 0 THEN ROUND(v_rec.sum_dev::numeric / v_rec.total_votes, 2) ELSE 0 END,
    v_avg_general,
    v_percentage,
    v_popular_pts,
    v_weight,
    COALESCE(v_q_metrics, '[]'::jsonb),
    now()
  )
  ON CONFLICT (id) DO UPDATE
    SET total_votes = EXCLUDED.total_votes,
        sum_innovation = EXCLUDED.sum_innovation,
        sum_impact = EXCLUDED.sum_impact,
        sum_development = EXCLUDED.sum_development,
        average_innovation = EXCLUDED.average_innovation,
        average_impact = EXCLUDED.average_impact,
        average_development = EXCLUDED.average_development,
        average_general = EXCLUDED.average_general,
        percentage = EXCLUDED.percentage,
        popular_points = EXCLUDED.popular_points,
        popular_vote_weight = EXCLUDED.popular_vote_weight,
        questions_metrics = EXCLUDED.questions_metrics,
        updated_at = now();

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'project_id', p_project_id,
    'total_votes', v_rec.total_votes,
    'average_general', v_avg_general,
    'popular_points', v_popular_pts,
    'popular_vote_weight', v_weight
  );
END;
$$;

-- 2. Restaura get_admin_results anterior da Etapa 4
CREATE OR REPLACE FUNCTION public.get_admin_results(
  p_event_id text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_results json;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado aos resultados deste evento.' USING ERRCODE = '42501';
  END IF;

  SELECT json_agg(row_to_json(r))
  INTO v_results
  FROM (
    SELECT
      res.id,
      res.event_id,
      res.project_id,
      res.total_votes,
      res.sum_innovation,
      res.sum_impact,
      res.sum_development,
      res.average_innovation,
      res.average_impact,
      res.average_development,
      res.average_general,
      res.percentage,
      res.popular_points,
      COALESCE(res.popular_vote_weight, 20.00) AS popular_vote_weight,
      COALESCE(res.questions_metrics, '[]'::jsonb) AS questions_metrics,
      res.updated_at,
      p.name AS project_name,
      p.category AS project_category,
      p.banner_url AS project_banner,
      p."order" AS project_order
    FROM public.results res
    JOIN public.projects p
      ON p.id = res.project_id
     AND p.event_id = res.event_id
    WHERE res.event_id = p_event_id
    ORDER BY res.average_general DESC NULLS LAST
  ) r;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'results', COALESCE(v_results, '[]'::json)
  );
END;
$$;

-- 3. Restaura submit_vote anterior da Etapa 3
CREATE OR REPLACE FUNCTION public.submit_vote(
  p_event_id text,
  p_round_id uuid,
  p_project_id text,
  p_innovation int DEFAULT NULL,
  p_impact int DEFAULT NULL,
  p_development int DEFAULT NULL,
  p_answers jsonb DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_voter_id uuid;
  v_event record;
  v_project record;
  v_round record;
  v_vote_id text;
  v_result_id text;
  v_item jsonb;
  v_qid uuid;
  v_score int;
  v_sum_scores numeric := 0;
  v_count_answers int := 0;
  v_avg_vote numeric := 0;
  v_inno int := 0;
  v_imp int := 0;
  v_dev int := 0;
  v_required_count int := 0;
BEGIN
  v_voter_id := auth.uid();
  IF v_voter_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida. Autentique-se novamente.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  IF NOT FOUND OR v_event.status <> 'active' THEN
    RAISE EXCEPTION 'Evento inexistente ou não ativo para votação.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND event_id = p_event_id FOR SHARE;
  IF NOT FOUND OR v_project.active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Projeto inexistente, inativo ou incompatível.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_round FROM public.rounds WHERE id = p_round_id FOR SHARE;
  IF NOT FOUND OR v_round.status <> 'open' THEN
    RAISE EXCEPTION 'Não existe rodada aberta para este voto.' USING ERRCODE = '23514';
  END IF;

  IF v_round.event_id <> p_event_id OR v_round.project_id <> p_project_id THEN
    RAISE EXCEPTION 'A rodada não corresponde ao evento e projeto informados.' USING ERRCODE = '23514';
  END IF;

  IF v_event.current_round_id IS DISTINCT FROM p_round_id THEN
    RAISE EXCEPTION 'A rodada informada não é a rodada atualmente liberada para votação.' USING ERRCODE = '23514';
  END IF;

  v_vote_id := p_event_id || '_' || p_project_id || '_' || v_voter_id::text;
  v_result_id := p_event_id || '_' || p_project_id;

  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers) LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;
      IF v_qid IS NULL OR v_score IS NULL OR v_score NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Resposta inválida' USING ERRCODE = '22023';
      END IF;
      v_sum_scores := v_sum_scores + v_score;
      v_count_answers := v_count_answers + 1;
    END LOOP;

    v_avg_vote := round(v_sum_scores / v_count_answers::numeric, 2);
    v_inno := round(v_avg_vote);
    v_imp := round(v_avg_vote);
    v_dev := round(v_avg_vote);
  ELSE
    v_inno := p_innovation;
    v_imp := p_impact;
    v_dev := p_development;
    v_sum_scores := p_innovation + p_impact + p_development;
    v_count_answers := 3;
    v_avg_vote := round(v_sum_scores / 3.0, 2);
  END IF;

  INSERT INTO public.votes (
    id, event_id, project_id, round_id, voter_id, voter_uid,
    innovation_score, cptm_impact_score, development_score,
    innovation, impact, development
  )
  VALUES (
    v_vote_id, p_event_id, p_project_id, p_round_id, v_voter_id, v_voter_id,
    v_inno, v_imp, v_dev, v_inno, v_imp, v_dev
  );

  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers) LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;
      INSERT INTO public.vote_answers (vote_id, question_id, score, created_at)
      VALUES (v_vote_id, v_qid, v_score, now())
      ON CONFLICT (vote_id, question_id) DO UPDATE SET score = EXCLUDED.score;
    END LOOP;
  END IF;

  RETURN json_build_object('success', true, 'vote_id', v_vote_id);
END;
$$;

NOTIFY pgrst, 'reload schema';
