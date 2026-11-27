-- =============================================================================
-- ARENA VOICE — PATCH DE SEGURANÇA E RBAC DO MÓDULO DE PERGUNTAS E CRITÉRIOS
-- =============================================================================
-- ATENÇÃO: SCRIPT DESTINADO EXCLUSIVAMENTE PARA REVISÃO TÉCNICA E APROVAÇÃO.
-- NÃO EXECUTAR NO BANCO DE DADOS SEM AUTORIZAÇÃO EXPRESSA DO SUPERADMIN.
-- =============================================================================
-- OBJETIVO:
-- 1. Resolver a chamada ambígua a has_event_access dentro de manage_event_question.
-- 2. Implementar a matriz oficial de permissões RBAC:
--    - Superadmin / Admin: CRUD completo (criar, editar título/descrição/ordem, ativar/desativar, excluir).
--    - Operador: Ativar e desativar perguntas existentes (estritamente a coluna active).
--    - Operador BLOQUEADO de: criar, alterar título/descrição/ordem ou excluir perguntas.
-- 3. Criar a RPC segura toggle_event_question_active para permitir alteração estrita de active pelo Operador.
-- 4. Preservar as políticas RLS existentes da tabela public.event_questions.
-- 5. Garantir proteção de integridade histórica (bloqueio de exclusão física se houver votos em vote_answers).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. RPC DEDICADA: ATIVAÇÃO / DESATIVAÇÃO DE PERGUNTAS (Superadmin, Admin e Operador)
-- -----------------------------------------------------------------------------
-- Esta função permite que o Operador altere EXCLUSIVAMENTE o estado de ativação da pergunta,
-- sem possibilidade de alterar título, descrição, pontuação ou ordem (anti-tampering).
CREATE OR REPLACE FUNCTION public.toggle_event_question_active(
  p_event_id text,
  p_question_id uuid,
  p_active boolean
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_active boolean;
  v_event_role text;
  v_has_open_round boolean;
  v_target record;
BEGIN
  -- 1. Validação de sessão autenticada
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: sessão não autenticada.' USING ERRCODE = '42501';
  END IF;

  -- 2. Validação do perfil do chamador
  SELECT role, active
  INTO v_caller_role, v_caller_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso negado: perfil inativo ou não cadastrado.' USING ERRCODE = '42501';
  END IF;

  -- 3. Validação de autorização no evento (Superadmin universal, Admin ou Operador vinculado)
  IF v_caller_role <> 'superadmin' THEN
    SELECT role
    INTO v_event_role
    FROM public.event_admins
    WHERE event_id = p_event_id
      AND user_id = v_caller_id;

    IF NOT FOUND OR v_event_role NOT IN ('admin', 'operator') THEN
      RAISE EXCEPTION 'Acesso negado: você não possui permissão para gerenciar critérios deste evento.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 4. Proteção contra modificações durante rodada de votação aberta
  SELECT EXISTS (
    SELECT 1 FROM public.rounds
    WHERE event_id = p_event_id AND status = 'open'
  ) INTO v_has_open_round;

  IF v_has_open_round THEN
    RAISE EXCEPTION 'Operação bloqueada: não é permitido alterar critérios enquanto houver rodada de votação aberta.'
      USING ERRCODE = '23514';
  END IF;

  -- 5. Atualização estrita da coluna active (isolamento por event_id e question_id)
  UPDATE public.event_questions
  SET active = p_active,
      updated_at = now()
  WHERE id = p_question_id
    AND event_id = p_event_id
  RETURNING * INTO v_target;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pergunta não encontrada para este evento.' USING ERRCODE = 'P0002';
  END IF;

  RETURN json_build_object(
    'success', true,
    'action', 'toggle_active',
    'id', v_target.id,
    'event_id', v_target.event_id,
    'active', v_target.active,
    'title', v_target.title
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. ATUALIZAÇÃO DA RPC manage_event_question (Eliminação de Ambiguidade e Ajuste de RBAC)
-- -----------------------------------------------------------------------------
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
  v_caller_id uuid;
  v_caller_role text;
  v_caller_active boolean;
  v_event_role text;
  v_has_open_round boolean;
  v_answers_count integer;
  v_max_pos integer;
  v_target record;
BEGIN
  -- 1. Validação da sessão autenticada
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: sessão não autenticada.' USING ERRCODE = '42501';
  END IF;

  -- 2. Validação do perfil institucional
  SELECT role, active
  INTO v_caller_role, v_caller_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso negado: perfil inativo ou não cadastrado.' USING ERRCODE = '42501';
  END IF;

  -- 3. Obtenção do vínculo de gestão do evento
  IF v_caller_role = 'superadmin' THEN
    v_event_role := 'superadmin';
  ELSE
    SELECT role
    INTO v_event_role
    FROM public.event_admins
    WHERE event_id = p_event_id
      AND user_id = v_caller_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Acesso negado: usuário não possui vínculo com este evento.' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 4. Matriz de Autorização por Ação:
  -- - create, update, delete: Apenas Superadmin ou Admin vinculado (Operador BLOQUEADO)
  -- - toggle_active: Superadmin, Admin e Operador vinculado permitidos
  IF p_action IN ('create', 'update', 'delete') THEN
    IF v_event_role NOT IN ('superadmin', 'admin') THEN
      RAISE EXCEPTION 'Acesso negado: operadores não possuem autorização para criar, editar ou excluir critérios.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_action = 'toggle_active' THEN
    IF v_event_role NOT IN ('superadmin', 'admin', 'operator') THEN
      RAISE EXCEPTION 'Acesso negado: perfil não autorizado para alterar disponibilidade do critério.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Ação desconhecida: %. Utilize create, update, toggle_active ou delete.', p_action
      USING ERRCODE = '22023';
  END IF;

  -- 5. Proteção contra modificações com rodada aberta
  SELECT EXISTS (
    SELECT 1 FROM public.rounds
    WHERE event_id = p_event_id AND status = 'open'
  ) INTO v_has_open_round;

  IF v_has_open_round THEN
    RAISE EXCEPTION 'Operação bloqueada: não é permitido alterar, excluir ou criar critérios enquanto houver rodada de votação aberta.'
      USING ERRCODE = '23514';
  END IF;

  -- 6. Execução da Ação Solicitada

  -- AÇÃO: CREATE (Apenas Superadmin e Admin)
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
      event_id,
      title,
      description,
      position,
      active,
      required,
      min_score,
      max_score,
      created_at,
      updated_at
    )
    VALUES (
      p_event_id,
      trim(p_title),
      COALESCE(trim(p_description), ''),
      v_max_pos,
      COALESCE(p_active, true),
      true,
      1,
      5,
      now(),
      now()
    )
    RETURNING * INTO v_target;

    RETURN json_build_object(
      'success', true,
      'action', 'create',
      'question', row_to_json(v_target)
    );

  -- AÇÃO: UPDATE (Apenas Superadmin e Admin)
  ELSIF p_action = 'update' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta (p_question_id) é obrigatório para atualização.'
        USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_target
    FROM public.event_questions
    WHERE id = p_question_id AND event_id = p_event_id;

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

    RETURN json_build_object(
      'success', true,
      'action', 'update',
      'question', row_to_json(v_target)
    );

  -- AÇÃO: TOGGLE_ACTIVE (Superadmin, Admin e Operador)
  ELSIF p_action = 'toggle_active' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta é obrigatório.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.event_questions
    SET active = COALESCE(p_active, NOT active),
        updated_at = now()
    WHERE id = p_question_id AND event_id = p_event_id
    RETURNING * INTO v_target;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pergunta não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    RETURN json_build_object(
      'success', true,
      'action', 'toggle_active',
      'id', v_target.id,
      'active', v_target.active
    );

  -- AÇÃO: DELETE (Apenas Superadmin e Admin, com proteção histórica)
  ELSIF p_action = 'delete' THEN
    IF p_question_id IS NULL THEN
      RAISE EXCEPTION 'Identificador da pergunta é obrigatório para exclusão.' USING ERRCODE = '22023';
    END IF;

    -- Proteção de integridade histórica: verifica se existem votos vinculados em vote_answers
    SELECT count(*) INTO v_answers_count
    FROM public.vote_answers
    WHERE question_id = p_question_id;

    IF v_answers_count > 0 THEN
      RAISE EXCEPTION 'Não é permitido excluir perguntas que já possuem votos registrados (% respostas vinculadas). Desative a pergunta para retirá-la das próximas votações sem apagar o histórico.', v_answers_count
        USING ERRCODE = '23514';
    END IF;

    DELETE FROM public.event_questions
    WHERE id = p_question_id AND event_id = p_event_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pergunta não encontrada para exclusão.' USING ERRCODE = 'P0002';
    END IF;

    RETURN json_build_object(
      'success', true,
      'action', 'delete',
      'deleted_id', p_question_id
    );

  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. ATUALIZAÇÃO DA RPC reorder_event_questions (Eliminação de Ambiguidade)
-- -----------------------------------------------------------------------------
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
  v_caller_id uuid;
  v_caller_role text;
  v_caller_active boolean;
  v_event_role text;
  v_i integer;
  v_qid uuid;
BEGIN
  -- 1. Validação de sessão
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: sessão não autenticada.' USING ERRCODE = '42501';
  END IF;

  -- 2. Validação de perfil (apenas Superadmin e Admin podem reordenar)
  SELECT role, active
  INTO v_caller_role, v_caller_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Acesso negado: perfil inativo ou não cadastrado.' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role <> 'superadmin' THEN
    SELECT role
    INTO v_event_role
    FROM public.event_admins
    WHERE event_id = p_event_id
      AND user_id = v_caller_id;

    IF NOT FOUND OR v_event_role <> 'admin' THEN
      RAISE EXCEPTION 'Acesso negado: apenas administradores podem reordenar critérios deste evento.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 3. Proteção durante rodada aberta
  IF EXISTS (
    SELECT 1 FROM public.rounds
    WHERE event_id = p_event_id AND status = 'open'
  ) THEN
    RAISE EXCEPTION 'Não é permitido reordenar perguntas durante rodada aberta.'
      USING ERRCODE = '23514';
  END IF;

  IF p_question_ids IS NULL OR array_length(p_question_ids, 1) = 0 THEN
    RAISE EXCEPTION 'Lista de identificadores vazia.' USING ERRCODE = '22023';
  END IF;

  FOR v_i IN 1 .. array_length(p_question_ids, 1) LOOP
    v_qid := p_question_ids[v_i];
    UPDATE public.event_questions
    SET position = v_i,
        updated_at = now()
    WHERE id = v_qid AND event_id = p_event_id;
  END LOOP;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'total_reordered', array_length(p_question_ids, 1)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. CONCESSÕES DE PRIVILÉGIOS (DCL)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.toggle_event_question_active(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_event_question_active(text, uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.reorder_event_questions(text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_event_questions(text, uuid[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. RECARGA DO SCHEMA CACHE DO POSTGREST
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;
