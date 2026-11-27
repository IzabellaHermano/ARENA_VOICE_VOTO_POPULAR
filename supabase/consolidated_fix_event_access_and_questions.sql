-- =============================================================================
-- ARENA VOICE — PATCH CONSOLIDADO: RBAC, AMBIGUIDADE E GESTÃO DE PERGUNTAS
-- =============================================================================
-- AUTORIZADO PELO SUPERADMIN EM 27/11/2026
-- =============================================================================
-- DIRETRIZES DE EXECUÇÃO:
-- 1. Transação única e atômica (BEGIN / COMMIT).
-- 2. Elimina a ambiguidade PostgreSQL 42725 em has_event_access.
-- 3. Previne o erro 42P13 recriando has_event_access(text, text) SEM DEFAULT.
-- 4. Sem "DROP FUNCTION ... CASCADE" (remoção cirúrgica e segura).
-- 5. Preserva integralmente a assinatura canônica has_event_access(text) de 1 argumento.
-- 6. Preserva idênticas as políticas RLS projects_modify_admin e event_questions_modify_admin.
-- 7. Blinda has_event_access(text, uuid) contra ataques de enumeração/probing.
-- 8. Cria a RPC dedicada toggle_event_question_active para permitir que o Operador
--    altere EXCLUSIVAMENTE o status ativo/inativo das perguntas.
-- 9. Atualiza manage_event_question e reorder_event_questions com validação estrita de RBAC:
--    - Superadmin e Admin: CRUD completo de critérios.
--    - Operador: apenas ativação/desativação (bloqueado de criar, editar ou excluir).
-- 10. Protege a integridade histórica de vote_answers (bloqueia exclusão com votos vinculados).
-- 11. Validações automatizadas pré e pós-execução.
-- 12. Recarrega o schema cache do PostgREST (NOTIFY pgrst).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- ETAPA 1: VALIDAÇÃO PRELIMINAR DE INTEGRIDADE DO CATÁLOGO (PRÉ-ASSERTIONS)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_count_has_access integer;
  v_has_projects boolean;
  v_has_questions boolean;
BEGIN
  SELECT count(*) INTO v_count_has_access
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'has_event_access';

  IF v_count_has_access = 0 THEN
    RAISE EXCEPTION 'Abortando: nenhuma função has_event_access encontrada no schema public.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'projects'
  ) INTO v_has_projects;

  IF NOT v_has_projects THEN
    RAISE EXCEPTION 'Abortando: tabela public.projects não encontrada.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'event_questions'
  ) INTO v_has_questions;

  IF NOT v_has_questions THEN
    RAISE EXCEPTION 'Abortando: tabela public.event_questions não encontrada.'
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE '[ETAPA 1/10] Pré-validação concluída: catálogo validado para aplicação segura.';
END $$;

-- -----------------------------------------------------------------------------
-- ETAPA 2: REMOÇÃO CONTROLADA DAS 2 POLÍTICAS RLS DEPENDENTES COMPROVADAS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "projects_modify_admin" ON public.projects;
DROP POLICY IF EXISTS "event_questions_modify_admin" ON public.event_questions;

-- -----------------------------------------------------------------------------
-- ETAPA 3: REMOÇÃO SEGURA DA FUNÇÃO (TEXT, TEXT) SEM CASCADE
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.has_event_access(text, text);

-- -----------------------------------------------------------------------------
-- ETAPA 4: RECRIAÇÃO DA ASSINATURA (TEXT, TEXT) ESTRITAMENTE SEM DEFAULT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_event_access(
  p_event_id text,
  p_required_role text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_global_role text;
  v_global_active boolean;
  v_event_role text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN false;
  END IF;

  -- 1. Superadmin ativo possui acesso universal irrestrito a qualquer evento
  SELECT role, active
  INTO v_global_role, v_global_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF FOUND AND v_global_active = true AND v_global_role = 'superadmin' THEN
    RETURN true;
  END IF;

  -- 2. Verifica se o usuário autenticado possui vínculo com o evento em event_admins
  SELECT role
  INTO v_event_role
  FROM public.event_admins
  WHERE event_id = p_event_id
    AND user_id = v_caller_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- 3. Validação conforme o papel exigido
  IF p_required_role = 'admin' THEN
    RETURN v_event_role = 'admin';
  ELSE
    RETURN v_event_role IN ('admin', 'operator');
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- ETAPA 5: RECRIAÇÃO INTEGRAL DAS POLÍTICAS RLS ORIGINAIS PRESERVADAS
-- -----------------------------------------------------------------------------
CREATE POLICY "projects_modify_admin" ON public.projects
  FOR ALL TO authenticated
  USING (public.is_superadmin() OR public.has_event_access(event_id, 'admin'))
  WITH CHECK (public.is_superadmin() OR public.has_event_access(event_id, 'admin'));

CREATE POLICY "event_questions_modify_admin" ON public.event_questions
  FOR ALL TO authenticated
  USING (public.is_superadmin() OR public.has_event_access(event_id, 'admin'))
  WITH CHECK (public.is_superadmin() OR public.has_event_access(event_id, 'admin'));

-- -----------------------------------------------------------------------------
-- ETAPA 6: PRESERVAÇÃO E AFIRMAÇÃO DA ASSINATURA CANÔNICA DE 1 ARGUMENTO
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_event_access(p_event_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.admin_profiles ap
      WHERE ap.id = auth.uid()
        AND ap.active = true
        AND ap.role = 'superadmin'
    )
    OR EXISTS (
      SELECT 1
      FROM public.event_admins ea
      JOIN public.admin_profiles ap
        ON ap.id = ea.user_id
      WHERE ea.event_id = p_event_id
        AND ea.user_id = auth.uid()
        AND ap.active = true
    );
$$;

-- -----------------------------------------------------------------------------
-- ETAPA 7: BLINDAGEM DE SEGURANÇA DA ASSINATURA (TEXT, UUID) CONTRA PROBING
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_event_access(
  p_event_id text,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_active boolean;
  v_target_role text;
  v_target_active boolean;
BEGIN
  -- 1. Usuário sem sessão ativa não recebe acesso
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN false;
  END IF;

  -- 2. Verifica se o chamador existe e está ativo no admin_profiles
  SELECT role, active
  INTO v_caller_role, v_caller_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RETURN false;
  END IF;

  -- 3. Se o chamador estiver consultando seu próprio usuário:
  IF v_caller_id = p_user_id THEN
    IF v_caller_role = 'superadmin' THEN
      RETURN true;
    END IF;

    RETURN EXISTS (
      SELECT 1
      FROM public.event_admins
      WHERE event_id = p_event_id
        AND user_id = v_caller_id
    );
  END IF;

  -- 4. Se o chamador estiver consultando outro usuário:
  -- SOMENTE SUPERADMIN ATIVO pode consultar permissões de terceiros!
  IF v_caller_role <> 'superadmin' THEN
    RETURN false;
  END IF;

  -- 5. Chamador é Superadmin: audita o status real do usuário alvo (p_user_id)
  SELECT role, active
  INTO v_target_role, v_target_active
  FROM public.admin_profiles
  WHERE id = p_user_id;

  IF NOT FOUND OR v_target_active IS DISTINCT FROM true THEN
    RETURN false;
  END IF;

  IF v_target_role = 'superadmin' THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.event_admins ea
    JOIN public.admin_profiles ap ON ap.id = ea.user_id
    WHERE ea.event_id = p_event_id
      AND ea.user_id = p_user_id
      AND ap.active = true
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- ETAPA 8: RPC DEDICADA toggle_event_question_active (SUPERADMIN, ADMIN E OPERADOR)
-- -----------------------------------------------------------------------------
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
-- ETAPA 9: ATUALIZAÇÃO DE manage_event_question E reorder_event_questions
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

    RETURN json_build_object(
      'success', true,
      'action', 'create',
      'question', row_to_json(v_target)
    );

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
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: sessão não autenticada.' USING ERRCODE = '42501';
  END IF;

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
-- ETAPA 10: CONCESSÃO E REVOGAÇÃO DE PRIVILÉGIOS (DCL)
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.has_event_access(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_event_access(text) TO authenticated, anon;

REVOKE ALL ON FUNCTION public.has_event_access(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_event_access(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.has_event_access(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_event_access(text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.toggle_event_question_active(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_event_question_active(text, uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_event_question(text, text, uuid, text, text, integer, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.reorder_event_questions(text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_event_questions(text, uuid[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- ETAPA 11: VALIDAÇÃO POSTERIOR AUTOMATIZADA ANTES DO COMMIT (PÓS-ASSERTIONS)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_overloads_count integer;
  v_default_count integer;
  v_projects_pol boolean;
  v_questions_pol boolean;
  v_toggle_fn boolean;
BEGIN
  -- 1. Valida 3 assinaturas de has_event_access
  SELECT count(*) INTO v_overloads_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'has_event_access';

  IF v_overloads_count <> 3 THEN
    RAISE EXCEPTION 'Falha pós-execução: esperadas 3 sobrecargas de has_event_access, encontradas %.', v_overloads_count
      USING ERRCODE = 'P0002';
  END IF;

  -- 2. Valida ausência de parâmetros default em has_event_access
  SELECT count(*) INTO v_default_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'has_event_access'
    AND p.pronargdefaults > 0;

  IF v_default_count > 0 THEN
    RAISE EXCEPTION 'Falha pós-execução: ainda existem % funções com parâmetro padrão.', v_default_count
      USING ERRCODE = 'P0002';
  END IF;

  -- 3. Valida restauração das políticas RLS
  SELECT EXISTS (
    SELECT 1 FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'projects' AND pol.polname = 'projects_modify_admin'
  ) INTO v_projects_pol;

  SELECT EXISTS (
    SELECT 1 FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'event_questions' AND pol.polname = 'event_questions_modify_admin'
  ) INTO v_questions_pol;

  IF NOT v_projects_pol OR NOT v_questions_pol THEN
    RAISE EXCEPTION 'Falha pós-execução: políticas RLS não foram devidamente restabelecidas.'
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. Valida existência da nova RPC toggle_event_question_active
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'toggle_event_question_active'
  ) INTO v_toggle_fn;

  IF NOT v_toggle_fn THEN
    RAISE EXCEPTION 'Falha pós-execução: RPC toggle_event_question_active não foi criada.'
      USING ERRCODE = 'P0002';
  END IF;

  RAISE NOTICE '[ETAPA 11/11] Validação pós-execução 100%% aprovada: 3 sobrecargas limpas, 0 defaults, 2 políticas RLS ativas, RPCs RBAC operacionais.';
END $$;

-- -----------------------------------------------------------------------------
-- ETAPA 12: ATUALIZAÇÃO IMEDIATA DO SCHEMA CACHE DO POSTGREST
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;
