-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- PATCH DEFINITIVO DE APURAÇÃO DE PERGUNTAS PERSONALIZADAS E PESO DO VOTO POPULAR
-- Arquivo: supabase/patch_questions_apuracao.sql
-- Autor: Engenharia Arena Voice
-- Data: 27/11/2026
-- =============================================================================
-- Finalidade:
-- 1. Elimina a sobrecarga ambígua de 6 argumentos de submit_vote (PGRST203) sem CASCADE.
-- 2. Atualiza a RPC canônica submit_vote (7 parâmetros) com suporte completo a vote_answers,
--    peso configurado dinâmico do evento (event_settings.popular_vote_weight) e atualização
--    atômica em tempo real de questions_metrics em public.results.
-- 3. Corrige o erro crítico "aggregate function calls cannot be nested" (código 42803)
--    em reconcile_results() utilizando subquery limpa para agregação das métricas.
-- 4. Atualiza get_admin_results() para realizar LEFT JOIN a partir de public.projects,
--    assegurando que todos os projetos do evento sejam exibidos no painel administrativo.
-- 5. Recalcula imediatamente todos os projetos do evento ativo preservando a integridade.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DESAMBIGUAÇÃO: REMOVE A ASSINATURA LEGADA DE 6 PARÂMETROS (SEM CASCADE)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.submit_vote(text, uuid, text, integer, integer, integer);

-- -----------------------------------------------------------------------------
-- 2. RPC CANÔNICA: submit_vote() COM APURAÇÃO ATÔMICA E PESO DINÂMICO
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_vote(
  p_event_id text,
  p_round_id uuid,
  p_project_id text,
  p_innovation int DEFAULT NULL,
  p_impact int DEFAULT NULL,
  p_development int DEFAULT NULL,
  p_answers jsonb DEFAULT '[]'::jsonb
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
  v_event_weight numeric(5,2);
  v_total_votes int := 0;
  v_avg_general numeric(5,2);
  v_percentage numeric(5,2);
  v_popular_pts numeric(5,2);
  v_q_metrics jsonb := '[]'::jsonb;
BEGIN
  -- 1. Identificação do eleitor autenticado
  v_voter_id := auth.uid();
  IF v_voter_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida. Autentique-se novamente.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Bloqueio hierárquico ordenado: evento -> projeto -> rodada
  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id
  FOR SHARE;

  IF NOT FOUND OR v_event.status <> 'active' THEN
    RAISE EXCEPTION 'Evento inexistente ou não ativo para votação.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_project
  FROM public.projects
  WHERE id = p_project_id
    AND event_id = p_event_id
  FOR SHARE;

  IF NOT FOUND OR v_project.active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Projeto inexistente, inativo ou incompatível.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_round
  FROM public.rounds
  WHERE id = p_round_id
  FOR SHARE;

  IF NOT FOUND OR v_round.status <> 'open' THEN
    RAISE EXCEPTION 'Não existe rodada aberta para este voto.'
      USING ERRCODE = '23514';
  END IF;

  IF v_round.event_id <> p_event_id OR v_round.project_id <> p_project_id THEN
    RAISE EXCEPTION 'A rodada não corresponde ao evento e projeto informados.'
      USING ERRCODE = '23514';
  END IF;

  IF v_event.current_round_id IS DISTINCT FROM p_round_id THEN
    RAISE EXCEPTION 'A rodada informada não é a rodada atualmente liberada para votação.'
      USING ERRCODE = '23514';
  END IF;

  -- 3. Recupera o peso oficial do Voto Popular configurado para o evento
  SELECT COALESCE(popular_vote_weight, 20.00) INTO v_event_weight
  FROM public.event_settings
  WHERE event_id = p_event_id;

  IF v_event_weight IS NULL THEN
    v_event_weight := 20.00;
  END IF;

  v_vote_id := p_event_id || '_' || p_project_id || '_' || v_voter_id::text;
  v_result_id := p_event_id || '_' || p_project_id;

  -- 4. Validação rigorosa das respostas (Modo Dinâmico ou Legado)
  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers)
    LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;

      IF v_qid IS NULL THEN
        RAISE EXCEPTION 'Identificador da pergunta ausente no voto.' USING ERRCODE = '22023';
      END IF;

      IF v_score IS NULL OR v_score < 1 OR v_score > 5 THEN
        RAISE EXCEPTION 'Nota inválida para a pergunta %. A nota deve ser um inteiro entre 1 e 5.', v_qid
          USING ERRCODE = '22023';
      END IF;

      -- Assegura que a pergunta pertence ao evento da votação
      IF NOT EXISTS (
        SELECT 1 FROM public.event_questions
        WHERE id = v_qid AND event_id = p_event_id
      ) THEN
        RAISE EXCEPTION 'A pergunta % não pertence a este evento.', v_qid
          USING ERRCODE = '23514';
      END IF;

      v_sum_scores := v_sum_scores + v_score;
      v_count_answers := v_count_answers + 1;
    END LOOP;

    -- Confirma se todas as perguntas ativas/obrigatórias foram respondidas
    SELECT count(*) INTO v_required_count
    FROM public.event_questions
    WHERE event_id = p_event_id AND active = true AND required = true;

    IF v_required_count > 0 AND v_count_answers < v_required_count THEN
      RAISE EXCEPTION 'Voto incompleto: você deve responder todas as % perguntas obrigatórias.', v_required_count
        USING ERRCODE = '23514';
    END IF;

    v_avg_vote := round(v_sum_scores / v_count_answers::numeric, 2);
    v_inno := round(v_avg_vote);
    v_imp := round(v_avg_vote);
    v_dev := round(v_avg_vote);
  ELSE
    -- Modo Legado
    IF p_innovation IS NULL OR p_impact IS NULL OR p_development IS NULL
       OR p_innovation NOT BETWEEN 1 AND 5
       OR p_impact NOT BETWEEN 1 AND 5
       OR p_development NOT BETWEEN 1 AND 5 THEN
      RAISE EXCEPTION 'Notas inválidas. Cada critério deve receber uma nota inteira entre 1 e 5.'
        USING ERRCODE = '22023';
    END IF;

    v_inno := p_innovation;
    v_imp := p_impact;
    v_dev := p_development;
    v_sum_scores := p_innovation + p_impact + p_development;
    v_count_answers := 3;
    v_avg_vote := round(v_sum_scores / 3.0, 2);
  END IF;

  -- 5. Gravação atômica do voto principal
  BEGIN
    INSERT INTO public.votes (
      id,
      event_id,
      project_id,
      round_id,
      voter_id,
      voter_uid,
      innovation_score,
      cptm_impact_score,
      development_score,
      innovation,
      impact,
      development
    )
    VALUES (
      v_vote_id,
      p_event_id,
      p_project_id,
      p_round_id,
      v_voter_id,
      v_voter_id,
      v_inno,
      v_imp,
      v_dev,
      v_inno,
      v_imp,
      v_dev
    );
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Voto duplicado: você já avaliou este projeto neste evento.'
        USING ERRCODE = '23505';
  END;

  -- 6. Gravação atômica das respostas dinâmicas em public.vote_answers
  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers)
    LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;

      INSERT INTO public.vote_answers (
        vote_id,
        question_id,
        score,
        created_at
      )
      VALUES (
        v_vote_id,
        v_qid,
        v_score,
        now()
      )
      ON CONFLICT (vote_id, question_id) DO UPDATE
        SET score = EXCLUDED.score;
    END LOOP;
  END IF;

  -- 7. Total de votos consolidados do projeto
  SELECT COUNT(*)::int INTO v_total_votes
  FROM public.votes
  WHERE event_id = p_event_id AND project_id = p_project_id;

  -- 8. Agregação dinâmica das métricas por critério (subquery limpa sem aggregate aninhado)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'question_id', sub.id,
        'title', sub.title,
        'position', sub.position,
        'total_answers', sub.total_answers,
        'sum_score', sub.sum_score,
        'average_score', sub.average_score
      ) ORDER BY sub.position ASC
    ),
    '[]'::jsonb
  ) INTO v_q_metrics
  FROM (
    SELECT
      q.id,
      q.title,
      q.position,
      COUNT(va.score)::int AS total_answers,
      COALESCE(SUM(va.score), 0)::int AS sum_score,
      CASE
        WHEN COUNT(va.score) > 0 THEN ROUND(AVG(va.score)::numeric, 2)
        ELSE 0
      END AS average_score
    FROM public.event_questions q
    LEFT JOIN public.votes v
      ON v.event_id = p_event_id
     AND v.project_id = p_project_id
    LEFT JOIN public.vote_answers va
      ON va.vote_id = v.id
     AND va.question_id = q.id
    WHERE q.event_id = p_event_id
    GROUP BY q.id, q.title, q.position
  ) sub;

  -- 9. Cálculo da Média Geral (média das perguntas com respostas válidas)
  SELECT ROUND(AVG(sub.q_avg)::numeric, 2)
  INTO v_avg_general
  FROM (
    SELECT AVG(va.score)::numeric AS q_avg
    FROM public.event_questions q
    JOIN public.votes v
      ON v.event_id = p_event_id
     AND v.project_id = p_project_id
    JOIN public.vote_answers va
      ON va.vote_id = v.id
     AND va.question_id = q.id
    WHERE q.event_id = p_event_id
    GROUP BY q.id
    HAVING COUNT(va.score) > 0
  ) sub;

  -- Fallback para modo legado caso não existam vote_answers registradas
  IF v_avg_general IS NULL THEN
    IF v_total_votes > 0 THEN
      SELECT ROUND(((COALESCE(SUM(v.innovation_score), 0) + COALESCE(SUM(v.cptm_impact_score), 0) + COALESCE(SUM(v.development_score), 0))::numeric / 3.0) / v_total_votes, 2)
      INTO v_avg_general
      FROM public.votes v
      WHERE v.event_id = p_event_id AND v.project_id = p_project_id;
    ELSE
      v_avg_general := 0;
    END IF;
  END IF;

  -- 10. Normalização e Pontuação Oficial com Peso Configurado do Evento
  v_percentage := ROUND((v_avg_general / 5.0) * 100.0, 2);
  v_popular_pts := ROUND((v_avg_general / 5.0) * v_event_weight, 2);

  -- 11. Atualização atômica consolidada na tabela public.results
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
    v_result_id,
    p_event_id,
    p_project_id,
    v_total_votes,
    v_inno,
    v_imp,
    v_dev,
    v_inno,
    v_imp,
    v_dev,
    v_avg_general,
    v_percentage,
    v_popular_pts,
    v_event_weight,
    v_q_metrics,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    total_votes = EXCLUDED.total_votes,
    sum_innovation = public.results.sum_innovation + EXCLUDED.sum_innovation,
    sum_impact = public.results.sum_impact + EXCLUDED.sum_impact,
    sum_development = public.results.sum_development + EXCLUDED.sum_development,
    average_general = EXCLUDED.average_general,
    percentage = EXCLUDED.percentage,
    popular_points = EXCLUDED.popular_points,
    popular_vote_weight = EXCLUDED.popular_vote_weight,
    questions_metrics = EXCLUDED.questions_metrics,
    updated_at = now();

  RETURN json_build_object(
    'success', true,
    'vote_id', v_vote_id,
    'average_score', v_avg_general,
    'popular_points', v_popular_pts,
    'popular_vote_weight', v_event_weight
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC RECONCILE: reconcile_results() COM CORREÇÃO DEFINITIVA DO CÓDIGO 42803
-- -----------------------------------------------------------------------------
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
  v_proj record;
  v_reconciled_count int := 0;
BEGIN
  -- 1. Verificação de autorização administrativa
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado: Administrador não autorizado para este evento.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Se p_project_id for nulo, reconcilia sequencialmente todos os projetos do evento
  IF p_project_id IS NULL THEN
    FOR v_proj IN SELECT id FROM public.projects WHERE event_id = p_event_id LOOP
      PERFORM public.reconcile_results(p_event_id, v_proj.id);
      v_reconciled_count := v_reconciled_count + 1;
    END LOOP;

    RETURN json_build_object(
      'success', true,
      'event_id', p_event_id,
      'reconciled_projects', v_reconciled_count
    );
  END IF;

  -- 3. Bloqueia reapuração em eventos cujos resultados já foram oficialmente publicados
  IF EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.results_published = true) THEN
    RAISE EXCEPTION 'Os resultados deste evento já foram publicados; a reapuração exige procedimento explícito e auditável.'
      USING ERRCODE = '55000';
  END IF;

  -- 4. Recupera o peso do Voto Popular configurado para o evento
  SELECT popular_vote_weight INTO v_weight_setting
  FROM public.event_settings
  WHERE event_id = p_event_id;

  v_weight := COALESCE(v_weight_setting, 20.00);

  -- 5. Agrega totais de votos do projeto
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

  -- 6. Agrega métricas detalhadas de cada critério do evento (sem nested aggregates)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'question_id', sub.id,
        'title', sub.title,
        'position', sub.position,
        'total_answers', sub.total_answers,
        'sum_score', sub.sum_score,
        'average_score', sub.average_score
      ) ORDER BY sub.position ASC
    ),
    '[]'::jsonb
  ) INTO v_q_metrics
  FROM (
    SELECT
      q.id,
      q.title,
      q.position,
      COUNT(va.score)::int AS total_answers,
      COALESCE(SUM(va.score), 0)::int AS sum_score,
      CASE
        WHEN COUNT(va.score) > 0 THEN ROUND(AVG(va.score)::numeric, 2)
        ELSE 0
      END AS average_score
    FROM public.event_questions q
    LEFT JOIN public.votes v
      ON v.event_id = p_event_id
     AND v.project_id = p_project_id
    LEFT JOIN public.vote_answers va
      ON va.vote_id = v.id
     AND va.question_id = q.id
    WHERE q.event_id = p_event_id
    GROUP BY q.id, q.title, q.position
  ) sub;

  -- 7. Verifica existência de respostas dinâmicas em vote_answers
  SELECT EXISTS (
    SELECT 1 FROM public.vote_answers va
    JOIN public.votes v ON v.id = va.vote_id
    WHERE v.event_id = p_event_id AND v.project_id = p_project_id
  ) INTO v_has_dynamic;

  IF v_has_dynamic THEN
    -- Média Geral = média das médias dos critérios com respostas válidas
    SELECT ROUND(AVG(sub.q_avg)::numeric, 2)
    INTO v_avg_general
    FROM (
      SELECT AVG(va.score)::numeric AS q_avg
      FROM public.event_questions q
      JOIN public.votes v
        ON v.event_id = p_event_id
       AND v.project_id = p_project_id
      JOIN public.vote_answers va
        ON va.vote_id = v.id
       AND va.question_id = q.id
      WHERE q.event_id = p_event_id
      GROUP BY q.id
      HAVING COUNT(va.score) > 0
    ) sub;
  ELSE
    -- Modo Legado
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

  -- 8. Normalização e Pontuação Oficial
  v_percentage := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * 100.0, 2)
    ELSE 0
  END;

  v_popular_pts := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * v_weight, 2)
    ELSE 0
  END;

  -- 9. Upsert consolidado em public.results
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
    v_q_metrics,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    total_votes = EXCLUDED.total_votes,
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
    'popular_vote_weight', v_weight,
    'questions_metrics', v_q_metrics
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC get_admin_results(): RETORNA TODOS OS PROJETOS COM LEFT JOIN
-- -----------------------------------------------------------------------------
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
  v_event_weight numeric(5,2);
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado aos resultados deste evento.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(popular_vote_weight, 20.00) INTO v_event_weight
  FROM public.event_settings
  WHERE event_id = p_event_id;

  IF v_event_weight IS NULL THEN
    v_event_weight := 20.00;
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
      COALESCE(res.popular_vote_weight, v_event_weight) AS popular_vote_weight,
      COALESCE(res.questions_metrics, '[]'::jsonb) AS questions_metrics,
      COALESCE(res.updated_at, now()) AS updated_at,
      p.name AS project_name,
      p.category AS project_category,
      p.banner_url AS project_banner,
      p."order" AS project_order
    FROM public.projects p
    LEFT JOIN public.results res
      ON res.project_id = p.id
     AND res.event_id = p.event_id
    WHERE p.event_id = p_event_id
    ORDER BY res.average_general DESC NULLS LAST, p."order" ASC
  ) r;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'popular_vote_weight', v_event_weight,
    'results', COALESCE(v_results, '[]'::json)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RECONCILIAÇÃO IMEDIATA DOS EVENTOS ATIVOS EXISTENTES
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_ev record;
  v_pr record;
BEGIN
  FOR v_ev IN SELECT id FROM public.events WHERE status = 'active' LOOP
    FOR v_pr IN SELECT id FROM public.projects WHERE event_id = v_ev.id LOOP
      BEGIN
        PERFORM public.reconcile_results(v_ev.id, v_pr.id);
      EXCEPTION
        WHEN OTHERS THEN
          -- Ignora eventos já publicados
          NULL;
      END;
    END LOOP;
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RECARREGA O SCHEMA CACHE DO POSTGREST
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
