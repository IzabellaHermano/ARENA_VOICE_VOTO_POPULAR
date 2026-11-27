-- =============================================================================
-- ARENA VOICE — ROLLBACK DO PATCH DE PERGUNTAS E CRITÉRIOS
-- RESTAURAÇÃO DAS PROCEDURES manage_event_question E reorder_event_questions
-- =============================================================================

BEGIN;

-- 1. Remove a função dedicada toggle_event_question_active
DROP FUNCTION IF EXISTS public.toggle_event_question_active(text, uuid, boolean);

-- 2. Restaura a versão original de manage_event_question (conforme etapa3_custom_questions.sql linhas 236-404)
CREATE OR REPLACE FUNCTION public.manage_event_question(
  p_action text,
  p_event_id text,
  p_question_id uuid DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_description text DEFAULT '',
  p_position integer DEFAULT NULL,
  p_active boolean DEFAULT true
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_open_round boolean;
  v_answers_count integer;
  v_max_pos integer;
  v_target record;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado: apenas administradores autorizados podem gerenciar critérios deste evento.'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.rounds
    WHERE event_id = p_event_id AND status = 'open'
  ) INTO v_has_open_round;

  IF v_has_open_round THEN
    RAISE EXCEPTION 'Operação bloqueada: não é permitido alterar, excluir ou criar critérios enquanto houver rodada de votação aberta.'
      USING ERRCODE = '23514';
  END IF;

  IF p_action = 'create' THEN
    IF p_title IS NULL OR trim(p_title) = '' THEN
      RAISE EXCEPTION 'O título ou enunciado da pergunta é obrigatório.' USING ERRCODE = '22023';
    END IF;

    IF p_position IS NULL OR p_position < 1 THEN
      SELECT COALESCE(max(position), 0) + 1 INTO v_max_pos
      FROM public.event_questions
      WHERE event_id = p_event_id;
    ELSE
      v_max_pos := p_position;
    END IF;

    INSERT INTO public.event_questions (
      event_id, title, description, position, active, required, min_score, max_score, created_at, updated_at
    )
    VALUES (
      p_event_id, trim(p_title), COALESCE(trim(p_description), ''), v_max_pos, COALESCE(p_active, true), true, 1, 5, now(), now()
    )
    RETURNING * INTO v_target;

    RETURN json_build_object('success', true, 'action', 'create', 'question', row_to_json(v_target));

  ELSIF p_action = 'update' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta (p_question_id) é obrigatório para atualização.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_target FROM public.event_questions WHERE id = p_question_id AND event_id = p_event_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pergunta não encontrada para este evento.' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.event_questions
    SET title = CASE WHEN p_title IS NOT NULL AND trim(p_title) <> '' THEN trim(p_title) ELSE title END,
        description = CASE WHEN p_description IS NOT NULL THEN trim(p_description) ELSE description END,
        position = CASE WHEN p_position IS NOT NULL AND p_position >= 1 THEN p_position ELSE position END,
        active = CASE WHEN p_active IS NOT NULL THEN p_active ELSE active END,
        updated_at = now()
    WHERE id = p_question_id AND event_id = p_event_id
    RETURNING * INTO v_target;

    RETURN json_build_object('success', true, 'action', 'update', 'question', row_to_json(v_target));

  ELSIF p_action = 'toggle_active' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta é obrigatório.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.event_questions
    SET active = COALESCE(p_active, NOT active), updated_at = now()
    WHERE id = p_question_id AND event_id = p_event_id
    RETURNING * INTO v_target;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pergunta não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    RETURN json_build_object('success', true, 'action', 'toggle_active', 'id', v_target.id, 'active', v_target.active);

  ELSIF p_action = 'delete' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta é obrigatório para exclusão.' USING ERRCODE = '22023';
    END IF;

    SELECT count(*) INTO v_answers_count FROM public.vote_answers WHERE question_id = p_question_id;
    IF v_answers_count > 0 THEN
      RAISE EXCEPTION 'Não é permitido excluir perguntas que já possuem votos registrados (% respostas vinculadas).', v_answers_count
        USING ERRCODE = '23514';
    END IF;

    DELETE FROM public.event_questions WHERE id = p_question_id AND event_id = p_event_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pergunta não encontrada para exclusão.' USING ERRCODE = 'P0002';
    END IF;

    RETURN json_build_object('success', true, 'action', 'delete', 'deleted_id', p_question_id);
  END IF;
END;
$$;

-- 3. Restaura reorder_event_questions
CREATE OR REPLACE FUNCTION public.reorder_event_questions(
  p_event_id text,
  p_question_ids uuid[]
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_i integer;
  v_qid uuid;
BEGIN
  IF NOT (public.is_admin() AND public.has_event_access(p_event_id)) THEN
    RAISE EXCEPTION 'Acesso negado à reordenação.' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.rounds WHERE event_id = p_event_id AND status = 'open'
  ) THEN
    RAISE EXCEPTION 'Não é permitido reordenar perguntas durante rodada aberta.' USING ERRCODE = '23514';
  END IF;

  IF p_question_ids IS NULL OR array_length(p_question_ids, 1) = 0 THEN
    RAISE EXCEPTION 'Lista de identificadores vazia.' USING ERRCODE = '22023';
  END IF;

  FOR v_i IN 1 .. array_length(p_question_ids, 1) LOOP
    v_qid := p_question_ids[v_i];
    UPDATE public.event_questions SET position = v_i, updated_at = now() WHERE id = v_qid AND event_id = p_event_id;
  END LOOP;

  RETURN json_build_object('success', true, 'event_id', p_event_id, 'total_reordered', array_length(p_question_ids, 1));
END;
$$;

-- 4. Concessões DCL originais
REVOKE ALL ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.reorder_event_questions(text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_event_questions(text, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
