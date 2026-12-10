-- =============================================================================
-- ARENA VOICE — INTEGRAÇÃO DAS CADEIRAS COM VOTO POPULAR E PÓDIO UNIFICADO
-- ETAPA 3 DE 3: FUNÇÕES RPC, INTEGRIDADE DE BLOQUEIO E MOTOR DE APURAÇÃO UNIFICADO
-- Arquivo: supabase/arena_voice_etapa3_rpcs.sql
-- =============================================================================
-- DIRETRIZES:
-- - Não utiliza DROP FUNCTION ... CASCADE.
-- - Preserva assinaturas existentes de get_event_settings, update_event_settings,
--   submit_vote (7 parâmetros), reconcile_results e get_admin_results.
-- - Valida RBAC, isolamento multi-eventos, faixa de notas/pesos e travas históricas no servidor.
-- - NÃO EXECUTAR AUTOMATICAMENTE SEM REVISÃO E AUTORIZAÇÃO DO SUPERADMIN.
-- =============================================================================

BEGIN;

-- Remove apenas a sobrecarga legada ambígua de 6 argumentos (sem CASCADE), se existir
DROP FUNCTION IF EXISTS public.submit_vote(text, uuid, text, integer, integer, integer);

-- -----------------------------------------------------------------------------
-- 1. ATUALIZAÇÃO DA RPC get_event_settings(p_event_id)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_event_settings(
  p_event_id text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settings public.event_settings;
BEGIN
  IF p_event_id IS NULL OR trim(p_event_id) = '' THEN
    RAISE EXCEPTION 'ID do evento é obrigatório.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_settings
  FROM public.event_settings
  WHERE event_id = p_event_id;

  IF NOT FOUND THEN
    RETURN json_build_object(
      'event_id', p_event_id,
      'default_round_duration', 60,
      'popular_vote_weight', 20.00,
      'show_realtime_screen', true,
      'use_arena_voice', false,
      'arena_voice_weight', 0.00,
      'chairs_count', 0,
      'created_at', NULL,
      'updated_at', NULL,
      'updated_by', NULL
    );
  END IF;

  RETURN json_build_object(
    'event_id', v_settings.event_id,
    'default_round_duration', v_settings.default_round_duration,
    'popular_vote_weight', v_settings.popular_vote_weight,
    'show_realtime_screen', v_settings.show_realtime_screen,
    'use_arena_voice', COALESCE(v_settings.use_arena_voice, false),
    'arena_voice_weight', COALESCE(v_settings.arena_voice_weight, 0.00),
    'chairs_count', COALESCE(v_settings.chairs_count, 0),
    'created_at', v_settings.created_at,
    'updated_at', v_settings.updated_at,
    'updated_by', v_settings.updated_by
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. ATUALIZAÇÃO DA RPC update_event_settings() PRESERVANDO INTEGRIDADE ARENA VOICE
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_event_settings(
  p_event_id text,
  p_default_round_duration integer DEFAULT NULL,
  p_popular_vote_weight numeric DEFAULT NULL,
  p_show_realtime_screen boolean DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_current public.event_settings;
  v_updated public.event_settings;
  v_new_duration integer;
  v_new_weight numeric(5,2);
  v_new_screen boolean;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Acesso não autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_superadmin() OR public.has_event_access(p_event_id, 'admin')) THEN
    RAISE EXCEPTION 'Você não possui autorização administrativa para gerenciar este evento.'
      USING ERRCODE = '42501';
  END IF;

  SELECT ap.role INTO v_caller_role
  FROM public.admin_profiles ap
  WHERE ap.id = v_caller_id AND ap.active = true;

  IF v_caller_role IS NULL OR v_caller_role = 'operator' THEN
    RAISE EXCEPTION 'Operadores não possuem permissão para alterar configurações do evento.'
      USING ERRCODE = '42501';
  END IF;

  IF p_default_round_duration IS NOT NULL AND (p_default_round_duration < 10 OR p_default_round_duration > 3600) THEN
    RAISE EXCEPTION 'A duração da rodada deve ser um número inteiro entre 10 e 3600 segundos.'
      USING ERRCODE = '23514';
  END IF;

  IF p_popular_vote_weight IS NOT NULL AND (p_popular_vote_weight < 0.00 OR p_popular_vote_weight > 100.00) THEN
    RAISE EXCEPTION 'O peso do Voto Popular deve ser um percentual entre 0.00%% e 100.00%%.'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_current
  FROM public.event_settings
  WHERE event_id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.event_settings (event_id, default_round_duration, popular_vote_weight, show_realtime_screen)
    VALUES (p_event_id, 60, 20.00, true)
    RETURNING * INTO v_current;
  END IF;

  v_new_duration := COALESCE(p_default_round_duration, v_current.default_round_duration);
  v_new_weight := ROUND(COALESCE(p_popular_vote_weight, v_current.popular_vote_weight), 2);
  v_new_screen := COALESCE(p_show_realtime_screen, v_current.show_realtime_screen);

  -- Se o evento utiliza Arena Voice, alterações nos pesos exigem configure_arena_voice_event para manter soma = 100%
  IF v_current.use_arena_voice = true AND v_new_weight IS DISTINCT FROM v_current.popular_vote_weight THEN
    RAISE EXCEPTION 'Este evento utiliza o modelo combinado com Arena Voice. Altere os pesos através da configuração de pesos do Arena Voice para manter a soma exata de 100%%.'
      USING ERRCODE = '23514';
  END IF;

  IF v_new_duration IS DISTINCT FROM v_current.default_round_duration THEN
    INSERT INTO public.event_settings_history (event_id, setting_key, old_value, new_value, changed_by, changed_at)
    VALUES (p_event_id, 'default_round_duration', v_current.default_round_duration::text || 's', v_new_duration::text || 's', v_caller_id, now());
  END IF;

  IF v_new_weight IS DISTINCT FROM v_current.popular_vote_weight THEN
    INSERT INTO public.event_settings_history (event_id, setting_key, old_value, new_value, changed_by, changed_at)
    VALUES (p_event_id, 'popular_vote_weight', v_current.popular_vote_weight::text || '%', v_new_weight::text || '%', v_caller_id, now());
  END IF;

  IF v_new_screen IS DISTINCT FROM v_current.show_realtime_screen THEN
    INSERT INTO public.event_settings_history (event_id, setting_key, old_value, new_value, changed_by, changed_at)
    VALUES (p_event_id, 'show_realtime_screen', v_current.show_realtime_screen::text, v_new_screen::text, v_caller_id, now());
  END IF;

  UPDATE public.event_settings
  SET default_round_duration = v_new_duration,
      popular_vote_weight = v_new_weight,
      show_realtime_screen = v_new_screen,
      updated_at = now(),
      updated_by = v_caller_id
  WHERE event_id = p_event_id
  RETURNING * INTO v_updated;

  RETURN json_build_object(
    'event_id', v_updated.event_id,
    'default_round_duration', v_updated.default_round_duration,
    'popular_vote_weight', v_updated.popular_vote_weight,
    'show_realtime_screen', v_updated.show_realtime_screen,
    'use_arena_voice', COALESCE(v_updated.use_arena_voice, false),
    'arena_voice_weight', COALESCE(v_updated.arena_voice_weight, 0.00),
    'chairs_count', COALESCE(v_updated.chairs_count, 0),
    'created_at', v_updated.created_at,
    'updated_at', v_updated.updated_at,
    'updated_by', v_updated.updated_by
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. NOVA RPC: configure_arena_voice_event()
--    Configura modo Arena Voice, pesos (soma = 100%) e cadeiras (1..5),
--    com bloqueio automático após votos ou registros de cadeiras e modo
--    controlado com auditoria + recálculo integral.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.configure_arena_voice_event(
  p_event_id text,
  p_use_arena_voice boolean,
  p_popular_vote_weight numeric,
  p_arena_voice_weight numeric,
  p_chairs_weights jsonb DEFAULT '[]'::jsonb,
  p_force_recalculate boolean DEFAULT false,
  p_audit_reason text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_event record;
  v_current public.event_settings;
  v_has_votes boolean := false;
  v_has_chair_evals boolean := false;
  v_chairs_count integer := 0;
  v_idx integer := 0;
  v_elem jsonb;
  v_weight_val numeric(10,2);
  v_label_val text;
  v_sum_popular_arena numeric(6,2);
  v_structural_changed boolean := false;
  v_old_chairs jsonb;
  v_new_chairs_arr jsonb;
  v_pop_weight numeric(5,2);
  v_arena_weight numeric(5,2);
BEGIN
  -- 1. Autenticação e RBAC (Superadmin global ou Admin do evento)
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida. Autentique-se novamente.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_superadmin() OR public.has_event_access(p_event_id, 'admin')) THEN
    RAISE EXCEPTION 'Acesso negado: apenas Superadministradores ou Administradores do evento podem configurar o Arena Voice.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Verifica existência e lock do evento
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento % não encontrado.', p_event_id USING ERRCODE = 'P0002';
  END IF;

  IF v_event.results_published = true THEN
    RAISE EXCEPTION 'Os resultados deste evento já foram publicados. Oculte a publicação no telão antes de alterar configurações de avaliação.'
      USING ERRCODE = '55000';
  END IF;

  -- 3. Carrega ou inicializa settings
  SELECT * INTO v_current FROM public.event_settings WHERE event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.event_settings (event_id, default_round_duration, popular_vote_weight, show_realtime_screen)
    VALUES (p_event_id, 60, 20.00, true)
    RETURNING * INTO v_current;
  END IF;

  -- 4. Validação dos parâmetros recebidos
  IF COALESCE(p_use_arena_voice, false) = false THEN
    v_pop_weight := ROUND(COALESCE(p_popular_vote_weight, v_current.popular_vote_weight, 20.00), 2);
    IF v_pop_weight < 0.00 OR v_pop_weight > 100.00 THEN
      RAISE EXCEPTION 'O peso do Voto Popular deve estar entre 0%% e 100%%.' USING ERRCODE = '22023';
    END IF;
    v_arena_weight := 0.00;
    v_chairs_count := 0;
  ELSE
    v_pop_weight := ROUND(COALESCE(p_popular_vote_weight, 0), 2);
    v_arena_weight := ROUND(COALESCE(p_arena_voice_weight, 0), 2);
    v_sum_popular_arena := ROUND(v_pop_weight + v_arena_weight, 2);

    IF v_pop_weight <= 0.00 OR v_arena_weight <= 0.00 THEN
      RAISE EXCEPTION 'Quando o Arena Voice está habilitado, tanto o peso do Voto Popular quanto o peso do Arena Voice devem ser maiores que zero.'
        USING ERRCODE = '22023';
    END IF;

    IF v_sum_popular_arena <> 100.00 THEN
      RAISE EXCEPTION 'A soma dos pesos do Voto Popular (%%%) e do Arena Voice (%%%) deve ser exatamente 100%%.', v_pop_weight, v_arena_weight
        USING ERRCODE = '22023';
    END IF;

    IF p_chairs_weights IS NULL OR jsonb_typeof(p_chairs_weights) <> 'array' THEN
      RAISE EXCEPTION 'Informe os pesos individuais das cadeiras configuradas.' USING ERRCODE = '22023';
    END IF;

    v_chairs_count := jsonb_array_length(p_chairs_weights);
    IF v_chairs_count < 1 OR v_chairs_count > 5 THEN
      RAISE EXCEPTION 'A quantidade de cadeiras deve estar entre 1 e 5.' USING ERRCODE = '22023';
    END IF;

    FOR v_idx IN 0 .. v_chairs_count - 1 LOOP
      v_elem := p_chairs_weights -> v_idx;
      IF jsonb_typeof(v_elem) = 'object' THEN
        v_weight_val := NULLIF(trim(COALESCE(v_elem ->> 'weight', '')), '')::numeric;
      ELSE
        v_weight_val := NULLIF(trim(p_chairs_weights ->> v_idx), '')::numeric;
      END IF;

      IF v_weight_val IS NULL OR v_weight_val <= 0 THEN
        RAISE EXCEPTION 'A Cadeira % deve possuir um peso numérico positivo maior que zero.', v_idx + 1
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;

  -- 5. Verifica se já existem votos ou avaliações de cadeiras para aplicar trava de integridade (Etapa 8)
  SELECT EXISTS (SELECT 1 FROM public.votes WHERE event_id = p_event_id) INTO v_has_votes;
  SELECT EXISTS (SELECT 1 FROM public.project_chair_evaluations WHERE event_id = p_event_id) INTO v_has_chair_evals;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('chair_number', c.chair_number, 'weight', c.weight, 'label', c.label) ORDER BY c.chair_number),
    '[]'::jsonb
  ) INTO v_old_chairs
  FROM public.event_arena_chairs c
  WHERE c.event_id = p_event_id;

  v_structural_changed :=
    (COALESCE(v_current.use_arena_voice, false) IS DISTINCT FROM COALESCE(p_use_arena_voice, false))
    OR (COALESCE(v_current.popular_vote_weight, 20.00) IS DISTINCT FROM v_pop_weight)
    OR (COALESCE(v_current.arena_voice_weight, 0.00) IS DISTINCT FROM v_arena_weight)
    OR (COALESCE(v_current.chairs_count, 0) IS DISTINCT FROM v_chairs_count);

  IF NOT v_structural_changed AND COALESCE(p_use_arena_voice, false) = true THEN
    -- Verifica mudança nos pesos individuais das cadeiras
    FOR v_idx IN 0 .. v_chairs_count - 1 LOOP
      v_elem := p_chairs_weights -> v_idx;
      v_weight_val := CASE
        WHEN jsonb_typeof(v_elem) = 'object' THEN (v_elem ->> 'weight')::numeric
        ELSE (p_chairs_weights ->> v_idx)::numeric
      END;
      IF NOT EXISTS (
        SELECT 1 FROM public.event_arena_chairs c
        WHERE c.event_id = p_event_id
          AND c.chair_number = v_idx + 1
          AND ROUND(c.weight, 2) = ROUND(v_weight_val, 2)
      ) THEN
        v_structural_changed := true;
      END IF;
    END LOOP;
  END IF;

  IF (v_has_votes OR v_has_chair_evals) AND v_structural_changed THEN
    IF COALESCE(p_force_recalculate, false) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Configuração bloqueada: já existem votos ou marcações de cadeiras registradas neste evento. Para alterar pesos ou quantidade de cadeiras retroativamente, utilize a operação administrativa controlada com auditoria e recálculo integral.'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  -- 6. Registra auditoria se houve mudança estrutural
  IF v_structural_changed THEN
    INSERT INTO public.event_settings_history (
      event_id, setting_key, old_value, new_value, changed_by, changed_at, metadata
    )
    VALUES (
      p_event_id,
      'arena_voice_config',
      format('use=%s, pop=%s%%, arena=%s%%, chairs=%s', v_current.use_arena_voice, v_current.popular_vote_weight, v_current.arena_voice_weight, v_current.chairs_count),
      format('use=%s, pop=%s%%, arena=%s%%, chairs=%s', COALESCE(p_use_arena_voice, false), v_pop_weight, v_arena_weight, v_chairs_count),
      v_caller_id,
      now(),
      jsonb_build_object(
        'controlled_override', COALESCE(p_force_recalculate, false),
        'reason', NULLIF(trim(COALESCE(p_audit_reason, '')), ''),
        'old_chairs', v_old_chairs,
        'new_chairs', COALESCE(p_chairs_weights, '[]'::jsonb)
      )
    );
  END IF;

  -- 7. Atualiza public.event_settings
  UPDATE public.event_settings
  SET use_arena_voice = COALESCE(p_use_arena_voice, false),
      popular_vote_weight = v_pop_weight,
      arena_voice_weight = v_arena_weight,
      chairs_count = v_chairs_count,
      updated_at = now(),
      updated_by = v_caller_id
  WHERE event_id = p_event_id;

  -- 8. Sincroniza public.event_arena_chairs
  IF COALESCE(p_use_arena_voice, false) = false THEN
    DELETE FROM public.project_chair_evaluations WHERE event_id = p_event_id;
    DELETE FROM public.event_arena_chairs WHERE event_id = p_event_id;
  ELSE
    -- Remove cadeiras além da nova quantidade (cascade remove avaliações apenas dessas cadeiras removidas)
    DELETE FROM public.event_arena_chairs
    WHERE event_id = p_event_id
      AND chair_number > v_chairs_count;

    FOR v_idx IN 0 .. v_chairs_count - 1 LOOP
      v_elem := p_chairs_weights -> v_idx;
      IF jsonb_typeof(v_elem) = 'object' THEN
        v_weight_val := ROUND((v_elem ->> 'weight')::numeric, 2);
        v_label_val := COALESCE(NULLIF(trim(v_elem ->> 'label'), ''), 'Cadeira ' || (v_idx + 1)::text);
      ELSE
        v_weight_val := ROUND((p_chairs_weights ->> v_idx)::numeric, 2);
        v_label_val := 'Cadeira ' || (v_idx + 1)::text;
      END IF;

      INSERT INTO public.event_arena_chairs (event_id, chair_number, label, weight, updated_at)
      VALUES (p_event_id, v_idx + 1, v_label_val, v_weight_val, now())
      ON CONFLICT (event_id, chair_number) DO UPDATE SET
        label = EXCLUDED.label,
        weight = EXCLUDED.weight,
        updated_at = now();
    END LOOP;
  END IF;

  -- 9. Se operação controlada com histórico existente (ou recálculo solicitado), recalcula resultados
  IF v_has_votes OR v_has_chair_evals THEN
    PERFORM public.reconcile_results(p_event_id, NULL);
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'event_id', c.event_id,
        'chair_number', c.chair_number,
        'label', c.label,
        'weight', c.weight
      ) ORDER BY c.chair_number ASC
    ),
    '[]'::jsonb
  ) INTO v_new_chairs_arr
  FROM public.event_arena_chairs c
  WHERE c.event_id = p_event_id;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'use_arena_voice', COALESCE(p_use_arena_voice, false),
    'popular_vote_weight', v_pop_weight,
    'arena_voice_weight', v_arena_weight,
    'chairs_count', v_chairs_count,
    'chairs', v_new_chairs_arr,
    'recalculated', (v_has_votes OR v_has_chair_evals)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. NOVA RPC: get_arena_voice_config(p_event_id)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_arena_voice_config(
  p_event_id text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settings public.event_settings;
  v_event record;
  v_chairs jsonb;
  v_has_votes boolean := false;
  v_has_chair_evals boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado à configuração do Arena Voice.' USING ERRCODE = '42501';
  END IF;

  SELECT id, name, results_published INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'event_id', c.event_id,
        'chair_number', c.chair_number,
        'label', c.label,
        'weight', c.weight
      ) ORDER BY c.chair_number ASC
    ),
    '[]'::jsonb
  ) INTO v_chairs
  FROM public.event_arena_chairs c
  WHERE c.event_id = p_event_id;

  SELECT EXISTS (SELECT 1 FROM public.votes WHERE event_id = p_event_id) INTO v_has_votes;
  SELECT EXISTS (SELECT 1 FROM public.project_chair_evaluations WHERE event_id = p_event_id) INTO v_has_chair_evals;

  RETURN json_build_object(
    'event_id', p_event_id,
    'use_arena_voice', COALESCE(v_settings.use_arena_voice, false),
    'popular_vote_weight', COALESCE(v_settings.popular_vote_weight, 20.00),
    'arena_voice_weight', COALESCE(v_settings.arena_voice_weight, 0.00),
    'chairs_count', COALESCE(v_settings.chairs_count, 0),
    'chairs', v_chairs,
    'has_votes', v_has_votes,
    'has_chair_evaluations', v_has_chair_evals,
    'is_locked', (v_has_votes OR v_has_chair_evals),
    'results_published', COALESCE(v_event.results_published, false)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. NOVA RPC: get_arena_voice_board(p_event_id)
--    Retorna painel completo das cadeiras configuradas e marcações por projeto
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_arena_voice_board(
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
  v_chairs jsonb;
  v_projects jsonb;
  v_audit_logs jsonb;
  v_total_weight numeric(10,2) := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado ao painel Arena Voice deste evento.' USING ERRCODE = '42501';
  END IF;

  SELECT id, name, status, results_published INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;

  SELECT COALESCE(SUM(weight), 0) INTO v_total_weight
  FROM public.event_arena_chairs
  WHERE event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'event_id', c.event_id,
        'chair_number', c.chair_number,
        'label', c.label,
        'weight', c.weight
      ) ORDER BY c.chair_number ASC
    ),
    '[]'::jsonb
  ) INTO v_chairs
  FROM public.event_arena_chairs c
  WHERE c.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(proj_row ORDER BY proj_row.project_order ASC),
    '[]'::jsonb
  ) INTO v_projects
  FROM (
    SELECT
      p.id AS project_id,
      p.name AS project_name,
      p.category AS project_category,
      p."order" AS project_order,
      p.active AS active,
      EXISTS (
        SELECT 1 FROM public.project_chair_evaluations e0
        WHERE e0.event_id = p_event_id AND e0.project_id = p.id
      ) AS has_chair_record,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'chair_id', c.id,
              'chair_number', c.chair_number,
              'label', c.label,
              'weight', c.weight,
              'turned', COALESCE(e.turned, false),
              'updated_at', e.updated_at,
              'updated_by', e.updated_by,
              'updated_by_name', COALESCE(ap.name, NULL)
            ) ORDER BY c.chair_number ASC
          )
          FROM public.event_arena_chairs c
          LEFT JOIN public.project_chair_evaluations e
            ON e.chair_id = c.id
           AND e.project_id = p.id
           AND e.event_id = p_event_id
          LEFT JOIN public.admin_profiles ap
            ON ap.id = e.updated_by
          WHERE c.event_id = p_event_id
        ),
        '[]'::jsonb
      ) AS chair_states,
      COALESCE(
        (
          SELECT COUNT(*)::int
          FROM public.event_arena_chairs c
          JOIN public.project_chair_evaluations e
            ON e.chair_id = c.id AND e.project_id = p.id AND e.event_id = p_event_id
          WHERE c.event_id = p_event_id AND e.turned = true
        ),
        0
      ) AS turned_count,
      COALESCE(
        (
          SELECT SUM(c.weight)
          FROM public.event_arena_chairs c
          JOIN public.project_chair_evaluations e
            ON e.chair_id = c.id AND e.project_id = p.id AND e.event_id = p_event_id
          WHERE c.event_id = p_event_id AND e.turned = true
        ),
        0
      ) AS turned_weight
    FROM public.projects p
    WHERE p.event_id = p_event_id
  ) proj_row;

  -- Auditoria recente (visível para Superadmin e Admin do evento)
  IF public.is_superadmin() OR public.has_event_access(p_event_id, 'admin') THEN
    SELECT COALESCE(
      jsonb_agg(log_row ORDER BY log_row.changed_at DESC),
      '[]'::jsonb
    ) INTO v_audit_logs
    FROM (
      SELECT
        l.id,
        l.event_id,
        l.project_id,
        p.name AS project_name,
        l.chair_number,
        l.old_turned,
        l.new_turned,
        l.changed_by,
        COALESCE(ap.name, 'Administrador') AS changed_by_name,
        l.changed_at,
        l.action_type
      FROM public.arena_chair_audit_logs l
      LEFT JOIN public.projects p ON p.id = l.project_id
      LEFT JOIN public.admin_profiles ap ON ap.id = l.changed_by
      WHERE l.event_id = p_event_id
      ORDER BY l.changed_at DESC
      LIMIT 30
    ) log_row;
  ELSE
    v_audit_logs := '[]'::jsonb;
  END IF;

  RETURN json_build_object(
    'event_id', p_event_id,
    'event_name', v_event.name,
    'event_status', v_event.status,
    'results_published', COALESCE(v_event.results_published, false),
    'use_arena_voice', COALESCE(v_settings.use_arena_voice, false),
    'popular_vote_weight', COALESCE(v_settings.popular_vote_weight, 20.00),
    'arena_voice_weight', COALESCE(v_settings.arena_voice_weight, 0.00),
    'chairs_count', COALESCE(v_settings.chairs_count, 0),
    'total_chair_weight', v_total_weight,
    'chairs', v_chairs,
    'projects', v_projects,
    'audit_logs', v_audit_logs
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. NOVA RPC: upsert_project_chair_evaluations(p_event_id, p_project_id, p_chairs)
--    Registra/corrige individualmente quais cadeiras viraram para um projeto,
--    grava auditoria e recalcula imediatamente os resultados no servidor.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_project_chair_evaluations(
  p_event_id text,
  p_project_id text,
  p_chairs jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_active boolean;
  v_caller_role text;
  v_event record;
  v_settings public.event_settings;
  v_project record;
  v_item jsonb;
  v_chair_num integer;
  v_turned boolean;
  v_chair record;
  v_prev record;
  v_reconcile_res json;
BEGIN
  -- 1. Validação estrita de autenticação e RBAC (Superadmin global ou Admin do evento)
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida. Autentique-se novamente.' USING ERRCODE = '42501';
  END IF;

  SELECT role, active INTO v_caller_role, v_caller_active
  FROM public.admin_profiles WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Perfil administrativo inativo ou não encontrado.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_superadmin() OR public.has_event_access(p_event_id, 'admin')) THEN
    RAISE EXCEPTION 'Acesso negado: apenas Superadministradores ou Administradores do evento podem registrar ou corrigir cadeiras.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validação do evento e configuração Arena Voice
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento % não encontrado.', p_event_id USING ERRCODE = 'P0002';
  END IF;

  IF v_event.results_published = true THEN
    RAISE EXCEPTION 'Os resultados deste evento já foram publicados. Oculte a divulgação no telão antes de corrigir marcações de cadeiras.'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;
  IF NOT FOUND OR COALESCE(v_settings.use_arena_voice, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Este evento não está configurado para utilizar o Arena Voice com cadeiras.'
      USING ERRCODE = '23514';
  END IF;

  -- 3. Valida pertencimento estrito do projeto ao evento
  SELECT * INTO v_project FROM public.projects
  WHERE id = p_project_id AND event_id = p_event_id FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Projeto inválido ou pertencente a outro evento.' USING ERRCODE = '23514';
  END IF;

  -- 4. Valida lista de cadeiras enviada
  IF p_chairs IS NULL OR jsonb_typeof(p_chairs) <> 'array' OR jsonb_array_length(p_chairs) = 0 THEN
    RAISE EXCEPTION 'Informe os estados individuais das cadeiras para gravação.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_chairs) LOOP
    v_chair_num := NULLIF(trim(COALESCE(v_item ->> 'chair_number', '')), '')::integer;

    IF v_item ? 'turned' AND jsonb_typeof(v_item -> 'turned') = 'boolean' THEN
      v_turned := (v_item ->> 'turned')::boolean;
    ELSE
      RAISE EXCEPTION 'Valor inválido para o estado da cadeira %.', COALESCE(v_chair_num::text, '?')
        USING ERRCODE = '22023';
    END IF;

    IF v_chair_num IS NULL OR v_chair_num < 1 OR v_chair_num > v_settings.chairs_count THEN
      RAISE EXCEPTION 'Cadeira % inexistente ou não configurada para este evento.', COALESCE(v_chair_num::text, '?')
        USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_chair
    FROM public.event_arena_chairs
    WHERE event_id = p_event_id AND chair_number = v_chair_num;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cadeira % não localizada na configuração do evento.', v_chair_num
        USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_prev
    FROM public.project_chair_evaluations
    WHERE event_id = p_event_id AND project_id = p_project_id AND chair_number = v_chair_num;

    IF NOT FOUND THEN
      INSERT INTO public.project_chair_evaluations (
        event_id, project_id, chair_id, chair_number, turned, updated_by, created_at, updated_at
      )
      VALUES (
        p_event_id, p_project_id, v_chair.id, v_chair_num, v_turned, v_caller_id, now(), now()
      );

      INSERT INTO public.arena_chair_audit_logs (
        event_id, project_id, chair_number, old_turned, new_turned, changed_by, changed_at, action_type
      )
      VALUES (
        p_event_id, p_project_id, v_chair_num, NULL, v_turned, v_caller_id, now(), 'initial_record'
      );
    ELSE
      UPDATE public.project_chair_evaluations
      SET turned = v_turned,
          chair_id = v_chair.id,
          updated_by = v_caller_id,
          updated_at = now()
      WHERE id = v_prev.id;

      IF v_prev.turned IS DISTINCT FROM v_turned THEN
        INSERT INTO public.arena_chair_audit_logs (
          event_id, project_id, chair_number, old_turned, new_turned, changed_by, changed_at, action_type
        )
        VALUES (
          p_event_id, p_project_id, v_chair_num, v_prev.turned, v_turned, v_caller_id, now(), 'correction'
        );
      END IF;
    END IF;
  END LOOP;

  -- 5. Recálculo imediato e atômico do resultado deste projeto em public.results
  SELECT public.reconcile_results(p_event_id, p_project_id) INTO v_reconcile_res;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'project_id', p_project_id,
    'result', v_reconcile_res
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. ATUALIZAÇÃO DA RPC reconcile_results(p_event_id, p_project_id)
--    Calcula Voto Popular dinâmico + Arena Voice (sem redistribuição de peso)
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
  v_settings public.event_settings;
  v_weight numeric(5,2);
  v_use_arena boolean := false;
  v_arena_weight numeric(5,2) := 0.00;
  v_avg_general numeric(5,2);
  v_percentage numeric(6,2);
  v_popular_pts numeric(6,2);
  v_q_metrics jsonb := '[]'::jsonb;
  v_has_dynamic boolean := false;
  v_chair_total_weight numeric(10,2) := 0.00;
  v_chair_turned_weight numeric(10,2) := 0.00;
  v_chair_turned_count integer := 0;
  v_arena_pct numeric(6,2) := 0.00;
  v_arena_pts numeric(6,2) := 0.00;
  v_chairs_breakdown jsonb := '[]'::jsonb;
  v_has_chair_record boolean := false;
  v_final_score numeric(6,2);
  v_proj record;
  v_reconciled_count int := 0;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado: Administrador não autorizado para este evento.'
      USING ERRCODE = '42501';
  END IF;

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

  IF EXISTS (SELECT 1 FROM public.events e WHERE e.id = p_event_id AND e.results_published = true) THEN
    RAISE EXCEPTION 'Os resultados deste evento já foram publicados; a reapuração exige procedimento explícito e auditável.'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;
  v_weight := COALESCE(v_settings.popular_vote_weight, 20.00);
  v_use_arena := COALESCE(v_settings.use_arena_voice, false);
  v_arena_weight := CASE WHEN v_use_arena THEN COALESCE(v_settings.arena_voice_weight, 0.00) ELSE 0.00 END;

  -- 1. Agrega totais de votos do projeto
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

  -- 2. Agrega métricas por pergunta configurada (sem nested aggregates)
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
      CASE WHEN COUNT(va.score) > 0 THEN ROUND(AVG(va.score)::numeric, 2) ELSE 0 END AS average_score
    FROM public.event_questions q
    LEFT JOIN public.votes v ON v.event_id = p_event_id AND v.project_id = p_project_id
    LEFT JOIN public.vote_answers va ON va.vote_id = v.id AND va.question_id = q.id
    WHERE q.event_id = p_event_id
    GROUP BY q.id, q.title, q.position
  ) sub;

  SELECT EXISTS (
    SELECT 1 FROM public.vote_answers va
    JOIN public.votes v ON v.id = va.vote_id
    WHERE v.event_id = p_event_id AND v.project_id = p_project_id
  ) INTO v_has_dynamic;

  IF v_has_dynamic THEN
    SELECT ROUND(AVG(sub.q_avg)::numeric, 2) INTO v_avg_general
    FROM (
      SELECT AVG(va.score)::numeric AS q_avg
      FROM public.event_questions q
      JOIN public.votes v ON v.event_id = p_event_id AND v.project_id = p_project_id
      JOIN public.vote_answers va ON va.vote_id = v.id AND va.question_id = q.id
      WHERE q.event_id = p_event_id
      GROUP BY q.id
      HAVING COUNT(va.score) > 0
    ) sub;
  ELSE
    IF v_rec.total_votes > 0 THEN
      v_avg_general := ROUND(((v_rec.sum_inno + v_rec.sum_imp + v_rec.sum_dev)::numeric / 3.0) / v_rec.total_votes, 2);
    ELSE
      v_avg_general := 0;
    END IF;
  END IF;

  IF v_avg_general IS NULL THEN
    v_avg_general := 0;
  END IF;

  v_percentage := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * 100.0, 2)
    ELSE 0.00
  END;

  v_popular_pts := CASE
    WHEN v_rec.total_votes > 0 THEN ROUND((v_avg_general / 5.0) * v_weight, 2)
    ELSE 0.00
  END;

  -- 3. Cálculo do Arena Voice (Cadeiras) quando habilitado
  IF v_use_arena THEN
    SELECT EXISTS (
      SELECT 1 FROM public.project_chair_evaluations
      WHERE event_id = p_event_id AND project_id = p_project_id
    ) INTO v_has_chair_record;

    SELECT
      COALESCE(SUM(c.weight), 0)::numeric(10,2),
      COALESCE(SUM(c.weight) FILTER (WHERE COALESCE(e.turned, false) = true), 0)::numeric(10,2),
      COUNT(*) FILTER (WHERE COALESCE(e.turned, false) = true)::int
    INTO v_chair_total_weight, v_chair_turned_weight, v_chair_turned_count
    FROM public.event_arena_chairs c
    LEFT JOIN public.project_chair_evaluations e
      ON e.chair_id = c.id
     AND e.event_id = p_event_id
     AND e.project_id = p_project_id
    WHERE c.event_id = p_event_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'chair_number', c.chair_number,
          'label', c.label,
          'weight', c.weight,
          'turned', COALESCE(e.turned, false)
        ) ORDER BY c.chair_number ASC
      ),
      '[]'::jsonb
    ) INTO v_chairs_breakdown
    FROM public.event_arena_chairs c
    LEFT JOIN public.project_chair_evaluations e
      ON e.chair_id = c.id
     AND e.event_id = p_event_id
     AND e.project_id = p_project_id
    WHERE c.event_id = p_event_id;

    IF v_chair_total_weight > 0 THEN
      v_arena_pct := ROUND((v_chair_turned_weight / v_chair_total_weight) * 100.0, 2);
      v_arena_pts := ROUND((v_chair_turned_weight / v_chair_total_weight) * v_arena_weight, 2);
    ELSE
      v_arena_pct := 0.00;
      v_arena_pts := 0.00;
    END IF;

    -- Se o projeto não tem votos nem registro de cadeiras, não inventa pontuação final
    IF v_rec.total_votes = 0 AND NOT v_has_chair_record THEN
      v_final_score := NULL;
    ELSE
      v_final_score := ROUND(COALESCE(v_popular_pts, 0) + COALESCE(v_arena_pts, 0), 2);
    END IF;
  ELSE
    v_chair_turned_count := 0;
    v_chair_turned_weight := 0.00;
    v_chair_total_weight := 0.00;
    v_arena_pct := 0.00;
    v_arena_pts := 0.00;
    v_chairs_breakdown := '[]'::jsonb;
    v_final_score := CASE WHEN v_rec.total_votes > 0 THEN v_popular_pts ELSE NULL END;
  END IF;

  INSERT INTO public.results (
    id, event_id, project_id, total_votes,
    sum_innovation, sum_impact, sum_development,
    average_innovation, average_impact, average_development,
    average_general, percentage, popular_points, popular_vote_weight, questions_metrics,
    arena_voice_turned_count, arena_voice_turned_weight, arena_voice_total_weight,
    arena_voice_percentage, arena_voice_points, arena_voice_weight, final_score, chairs_breakdown,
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
    v_chair_turned_count,
    v_chair_turned_weight,
    v_chair_total_weight,
    v_arena_pct,
    v_arena_pts,
    v_arena_weight,
    v_final_score,
    v_chairs_breakdown,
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
    arena_voice_turned_count = EXCLUDED.arena_voice_turned_count,
    arena_voice_turned_weight = EXCLUDED.arena_voice_turned_weight,
    arena_voice_total_weight = EXCLUDED.arena_voice_total_weight,
    arena_voice_percentage = EXCLUDED.arena_voice_percentage,
    arena_voice_points = EXCLUDED.arena_voice_points,
    arena_voice_weight = EXCLUDED.arena_voice_weight,
    final_score = EXCLUDED.final_score,
    chairs_breakdown = EXCLUDED.chairs_breakdown,
    updated_at = now();

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'project_id', p_project_id,
    'total_votes', v_rec.total_votes,
    'average_general', v_avg_general,
    'popular_points', v_popular_pts,
    'popular_vote_weight', v_weight,
    'arena_voice_turned_count', v_chair_turned_count,
    'arena_voice_points', v_arena_pts,
    'arena_voice_weight', v_arena_weight,
    'final_score', v_final_score,
    'questions_metrics', v_q_metrics
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. ATUALIZAÇÃO DA RPC submit_vote() COM SUPORTE AO ARENA VOICE + FINAL_SCORE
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
  v_settings public.event_settings;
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
  v_use_arena boolean := false;
  v_arena_weight numeric(5,2) := 0.00;
  v_total_votes int := 0;
  v_avg_general numeric(5,2);
  v_percentage numeric(6,2);
  v_popular_pts numeric(6,2);
  v_q_metrics jsonb := '[]'::jsonb;
  v_chair_total_weight numeric(10,2) := 0.00;
  v_chair_turned_weight numeric(10,2) := 0.00;
  v_chair_turned_count integer := 0;
  v_arena_pct numeric(6,2) := 0.00;
  v_arena_pts numeric(6,2) := 0.00;
  v_chairs_breakdown jsonb := '[]'::jsonb;
  v_final_score numeric(6,2);
BEGIN
  v_voter_id := auth.uid();
  IF v_voter_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida. Autentique-se novamente.' USING ERRCODE = '42501';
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

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;
  v_event_weight := COALESCE(v_settings.popular_vote_weight, 20.00);
  v_use_arena := COALESCE(v_settings.use_arena_voice, false);
  v_arena_weight := CASE WHEN v_use_arena THEN COALESCE(v_settings.arena_voice_weight, 0.00) ELSE 0.00 END;

  v_vote_id := p_event_id || '_' || p_project_id || '_' || v_voter_id::text;
  v_result_id := p_event_id || '_' || p_project_id;

  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers) LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;

      IF v_qid IS NULL THEN
        RAISE EXCEPTION 'Identificador da pergunta ausente no voto.' USING ERRCODE = '22023';
      END IF;
      IF v_score IS NULL OR v_score < 1 OR v_score > 5 THEN
        RAISE EXCEPTION 'Nota inválida para a pergunta %. A nota deve ser entre 1 e 5.', v_qid USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.event_questions WHERE id = v_qid AND event_id = p_event_id) THEN
        RAISE EXCEPTION 'A pergunta % não pertence a este evento.', v_qid USING ERRCODE = '23514';
      END IF;

      v_sum_scores := v_sum_scores + v_score;
      v_count_answers := v_count_answers + 1;
    END LOOP;

    SELECT count(*) INTO v_required_count
    FROM public.event_questions WHERE event_id = p_event_id AND active = true AND required = true;

    IF v_required_count > 0 AND v_count_answers < v_required_count THEN
      RAISE EXCEPTION 'Voto incompleto: responda todas as % perguntas obrigatórias.', v_required_count USING ERRCODE = '23514';
    END IF;

    v_avg_vote := round(v_sum_scores / v_count_answers::numeric, 2);
    v_inno := round(v_avg_vote);
    v_imp := round(v_avg_vote);
    v_dev := round(v_avg_vote);
  ELSE
    IF p_innovation IS NULL OR p_impact IS NULL OR p_development IS NULL
       OR p_innovation NOT BETWEEN 1 AND 5 OR p_impact NOT BETWEEN 1 AND 5 OR p_development NOT BETWEEN 1 AND 5 THEN
      RAISE EXCEPTION 'Notas inválidas. Cada critério deve receber uma nota inteira entre 1 e 5.' USING ERRCODE = '22023';
    END IF;
    v_inno := p_innovation; v_imp := p_impact; v_dev := p_development;
    v_sum_scores := p_innovation + p_impact + p_development;
    v_count_answers := 3;
    v_avg_vote := round(v_sum_scores / 3.0, 2);
  END IF;

  BEGIN
    INSERT INTO public.votes (
      id, event_id, project_id, round_id, voter_id, voter_uid,
      innovation_score, cptm_impact_score, development_score,
      innovation, impact, development
    )
    VALUES (
      v_vote_id, p_event_id, p_project_id, p_round_id, v_voter_id, v_voter_id,
      v_inno, v_imp, v_dev, v_inno, v_imp, v_dev
    );
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Voto duplicado: você já avaliou este projeto neste evento.' USING ERRCODE = '23505';
  END;

  IF p_answers IS NOT NULL AND jsonb_array_length(p_answers) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_answers) LOOP
      v_qid := (v_item ->> 'question_id')::uuid;
      v_score := (v_item ->> 'score')::integer;
      INSERT INTO public.vote_answers (vote_id, question_id, score, created_at)
      VALUES (v_vote_id, v_qid, v_score, now())
      ON CONFLICT (vote_id, question_id) DO UPDATE SET score = EXCLUDED.score;
    END LOOP;
  END IF;

  SELECT COUNT(*)::int INTO v_total_votes
  FROM public.votes WHERE event_id = p_event_id AND project_id = p_project_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'question_id', sub.id, 'title', sub.title, 'position', sub.position,
        'total_answers', sub.total_answers, 'sum_score', sub.sum_score, 'average_score', sub.average_score
      ) ORDER BY sub.position ASC
    ), '[]'::jsonb
  ) INTO v_q_metrics
  FROM (
    SELECT q.id, q.title, q.position,
           COUNT(va.score)::int AS total_answers,
           COALESCE(SUM(va.score), 0)::int AS sum_score,
           CASE WHEN COUNT(va.score) > 0 THEN ROUND(AVG(va.score)::numeric, 2) ELSE 0 END AS average_score
    FROM public.event_questions q
    LEFT JOIN public.votes v ON v.event_id = p_event_id AND v.project_id = p_project_id
    LEFT JOIN public.vote_answers va ON va.vote_id = v.id AND va.question_id = q.id
    WHERE q.event_id = p_event_id
    GROUP BY q.id, q.title, q.position
  ) sub;

  SELECT ROUND(AVG(sub.q_avg)::numeric, 2) INTO v_avg_general
  FROM (
    SELECT AVG(va.score)::numeric AS q_avg
    FROM public.event_questions q
    JOIN public.votes v ON v.event_id = p_event_id AND v.project_id = p_project_id
    JOIN public.vote_answers va ON va.vote_id = v.id AND va.question_id = q.id
    WHERE q.event_id = p_event_id GROUP BY q.id HAVING COUNT(va.score) > 0
  ) sub;

  IF v_avg_general IS NULL THEN
    IF v_total_votes > 0 THEN
      SELECT ROUND(((COALESCE(SUM(v.innovation_score), 0) + COALESCE(SUM(v.cptm_impact_score), 0) + COALESCE(SUM(v.development_score), 0))::numeric / 3.0) / v_total_votes, 2)
      INTO v_avg_general FROM public.votes v WHERE v.event_id = p_event_id AND v.project_id = p_project_id;
    ELSE
      v_avg_general := 0;
    END IF;
  END IF;

  v_percentage := ROUND((v_avg_general / 5.0) * 100.0, 2);
  v_popular_pts := ROUND((v_avg_general / 5.0) * v_event_weight, 2);

  IF v_use_arena THEN
    SELECT
      COALESCE(SUM(c.weight), 0)::numeric(10,2),
      COALESCE(SUM(c.weight) FILTER (WHERE COALESCE(e.turned, false) = true), 0)::numeric(10,2),
      COUNT(*) FILTER (WHERE COALESCE(e.turned, false) = true)::int
    INTO v_chair_total_weight, v_chair_turned_weight, v_chair_turned_count
    FROM public.event_arena_chairs c
    LEFT JOIN public.project_chair_evaluations e
      ON e.chair_id = c.id AND e.event_id = p_event_id AND e.project_id = p_project_id
    WHERE c.event_id = p_event_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'chair_number', c.chair_number, 'label', c.label, 'weight', c.weight, 'turned', COALESCE(e.turned, false)
        ) ORDER BY c.chair_number ASC
      ), '[]'::jsonb
    ) INTO v_chairs_breakdown
    FROM public.event_arena_chairs c
    LEFT JOIN public.project_chair_evaluations e
      ON e.chair_id = c.id AND e.event_id = p_event_id AND e.project_id = p_project_id
    WHERE c.event_id = p_event_id;

    IF v_chair_total_weight > 0 THEN
      v_arena_pct := ROUND((v_chair_turned_weight / v_chair_total_weight) * 100.0, 2);
      v_arena_pts := ROUND((v_chair_turned_weight / v_chair_total_weight) * v_arena_weight, 2);
    END IF;
    v_final_score := ROUND(COALESCE(v_popular_pts, 0) + COALESCE(v_arena_pts, 0), 2);
  ELSE
    v_final_score := v_popular_pts;
  END IF;

  INSERT INTO public.results (
    id, event_id, project_id, total_votes, sum_innovation, sum_impact, sum_development,
    average_innovation, average_impact, average_development, average_general,
    percentage, popular_points, popular_vote_weight, questions_metrics,
    arena_voice_turned_count, arena_voice_turned_weight, arena_voice_total_weight,
    arena_voice_percentage, arena_voice_points, arena_voice_weight, final_score, chairs_breakdown,
    updated_at
  )
  VALUES (
    v_result_id, p_event_id, p_project_id, v_total_votes, v_inno, v_imp, v_dev,
    v_inno, v_imp, v_dev, v_avg_general, v_percentage, v_popular_pts, v_event_weight, v_q_metrics,
    v_chair_turned_count, v_chair_turned_weight, v_chair_total_weight,
    v_arena_pct, v_arena_pts, v_arena_weight, v_final_score, v_chairs_breakdown,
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
    arena_voice_turned_count = EXCLUDED.arena_voice_turned_count,
    arena_voice_turned_weight = EXCLUDED.arena_voice_turned_weight,
    arena_voice_total_weight = EXCLUDED.arena_voice_total_weight,
    arena_voice_percentage = EXCLUDED.arena_voice_percentage,
    arena_voice_points = EXCLUDED.arena_voice_points,
    arena_voice_weight = EXCLUDED.arena_voice_weight,
    final_score = EXCLUDED.final_score,
    chairs_breakdown = EXCLUDED.chairs_breakdown,
    updated_at = now();

  RETURN json_build_object(
    'success', true,
    'vote_id', v_vote_id,
    'average_score', v_avg_general,
    'popular_points', v_popular_pts,
    'popular_vote_weight', v_event_weight,
    'final_score', v_final_score
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. ATUALIZAÇÃO DA RPC get_admin_results(p_event_id)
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
  v_settings public.event_settings;
  v_event_weight numeric(5,2);
  v_use_arena boolean := false;
  v_arena_weight numeric(5,2) := 0.00;
  v_chairs_count integer := 0;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado aos resultados deste evento.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;
  v_event_weight := COALESCE(v_settings.popular_vote_weight, 20.00);
  v_use_arena := COALESCE(v_settings.use_arena_voice, false);
  v_arena_weight := CASE WHEN v_use_arena THEN COALESCE(v_settings.arena_voice_weight, 0.00) ELSE 0.00 END;
  v_chairs_count := CASE WHEN v_use_arena THEN COALESCE(v_settings.chairs_count, 0) ELSE 0 END;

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
      COALESCE(res.arena_voice_turned_count, 0) AS arena_voice_turned_count,
      COALESCE(res.arena_voice_turned_weight, 0.00) AS arena_voice_turned_weight,
      COALESCE(res.arena_voice_total_weight, 0.00) AS arena_voice_total_weight,
      COALESCE(res.arena_voice_percentage, 0.00) AS arena_voice_percentage,
      COALESCE(res.arena_voice_points, 0.00) AS arena_voice_points,
      COALESCE(res.arena_voice_weight, v_arena_weight) AS arena_voice_weight,
      res.final_score,
      COALESCE(res.chairs_breakdown, '[]'::jsonb) AS chairs_breakdown,
      EXISTS (
        SELECT 1 FROM public.project_chair_evaluations e0
        WHERE e0.event_id = p.event_id AND e0.project_id = p.id
      ) AS has_chair_record,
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
    ORDER BY COALESCE(res.final_score, res.popular_points) DESC NULLS LAST, p."order" ASC
  ) r;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'popular_vote_weight', v_event_weight,
    'use_arena_voice', v_use_arena,
    'arena_voice_weight', v_arena_weight,
    'chairs_count', v_chairs_count,
    'results', COALESCE(v_results, '[]'::json)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. CONCESSÃO E REVOGAÇÃO DE PRIVILÉGIOS (DCL)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.configure_arena_voice_event(text, boolean, numeric, numeric, jsonb, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.configure_arena_voice_event(text, boolean, numeric, numeric, jsonb, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_arena_voice_config(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_arena_voice_config(text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_arena_voice_board(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_arena_voice_board(text) TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_project_chair_evaluations(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_project_chair_evaluations(text, text, jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_event_settings(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_event_settings(text, integer, numeric, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_vote(text, uuid, text, int, int, int, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_results(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_results(text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
