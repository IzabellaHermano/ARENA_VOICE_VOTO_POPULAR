
-- =============================================================================
-- ARENA VOICE — ROLLBACK has_event_access
-- RESTAURAÇÃO DO ESTADO ANTERIOR À CORREÇÃO
--
-- ATENÇÃO:
-- Executar somente se o script principal já tiver sido aplicado.
-- Não utilizar como primeiro script.
--
-- Não utiliza CASCADE.
-- Não apaga eventos, projetos, votos ou resultados.
-- =============================================================================

BEGIN;

-- =============================================================================
-- ETAPA 1 — PRÉ-VALIDAÇÃO
-- =============================================================================

DO $$
DECLARE
    v_function_text_text oid;
    v_function_text_uuid oid;
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION
            'Rollback interrompido: execução exige usuário postgres.';
    END IF;

    v_function_text_text :=
        to_regprocedure('public.has_event_access(text,text)');

    v_function_text_uuid :=
        to_regprocedure('public.has_event_access(text,uuid)');

    IF v_function_text_text IS NULL
       OR v_function_text_uuid IS NULL THEN
        RAISE EXCEPTION
            'Rollback interrompido: funções necessárias não encontradas.';
    END IF;

    IF to_regclass('public.projects') IS NULL
       OR to_regclass('public.event_questions') IS NULL THEN
        RAISE EXCEPTION
            'Rollback interrompido: tabelas necessárias não encontradas.';
    END IF;

    -- Não remover a função se houver dependências adicionais.
    IF EXISTS (
        SELECT 1
        FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass
          AND d.refobjid = v_function_text_text
          AND NOT (
              d.classid = 'pg_policy'::regclass
              AND d.objid IN (
                  SELECT p.oid
                  FROM pg_policy p
                  WHERE p.polname IN (
                      'projects_modify_admin',
                      'event_questions_modify_admin'
                  )
                  AND p.polrelid IN (
                      'public.projects'::regclass,
                      'public.event_questions'::regclass
                  )
              )
          )
    ) THEN
        RAISE EXCEPTION
            'Rollback interrompido: existem dependências adicionais da função (text,text).';
    END IF;

    RAISE NOTICE 'Pré-validação do rollback concluída.';
END;
$$;

-- =============================================================================
-- ETAPA 2 — REMOÇÃO DAS POLÍTICAS ATUAIS
-- =============================================================================

DROP POLICY IF EXISTS projects_modify_admin
ON public.projects;

DROP POLICY IF EXISTS event_questions_modify_admin
ON public.event_questions;

-- =============================================================================
-- ETAPA 3 — REMOÇÃO DA FUNÇÃO CORRIGIDA (TEXT,TEXT)
-- =============================================================================

DROP FUNCTION public.has_event_access(text, text);

-- =============================================================================
-- ETAPA 4 — RESTAURAÇÃO DA FUNÇÃO ORIGINAL (TEXT,TEXT)
-- =============================================================================
-- A ausência de declaração STABLE faz a função retornar ao padrão VOLATILE,
-- conforme a auditoria original.
-- O DEFAULT 'operator' é restaurado.

CREATE FUNCTION public.has_event_access(
    p_event_id text,
    p_required_role text DEFAULT 'operator'
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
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

    SELECT ap.role, ap.active
    INTO v_global_role, v_global_active
    FROM public.admin_profiles ap
    WHERE ap.id = v_caller_id;

    IF FOUND
       AND v_global_active = true
       AND v_global_role = 'superadmin' THEN
        RETURN true;
    END IF;

    SELECT ea.role
    INTO v_event_role
    FROM public.event_admins ea
    WHERE ea.event_id = p_event_id
      AND ea.user_id = v_caller_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF p_required_role = 'admin' THEN
        RETURN v_event_role = 'admin';
    END IF;

    RETURN v_event_role IN ('admin', 'operator');
END;
$function$;

-- =============================================================================
-- ETAPA 5 — RESTAURAÇÃO DA FUNÇÃO ORIGINAL (TEXT,UUID)
-- =============================================================================
-- Restaura linguagem SQL e comportamento descrito na auditoria.

CREATE OR REPLACE FUNCTION public.has_event_access(
    p_event_id text,
    p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
    SELECT
        EXISTS (
            SELECT 1
            FROM public.admin_profiles ap
            WHERE ap.id = p_user_id
              AND ap.active = true
              AND ap.role = 'superadmin'
        )
        OR EXISTS (
            SELECT 1
            FROM public.event_admins ea
            JOIN public.admin_profiles ap
              ON ap.id = ea.user_id
            WHERE ea.event_id = p_event_id
              AND ea.user_id = p_user_id
              AND ap.active = true
        );
$function$;

-- =============================================================================
-- ETAPA 6 — RESTAURAÇÃO DAS POLÍTICAS RLS
-- =============================================================================

CREATE POLICY projects_modify_admin
ON public.projects
AS PERMISSIVE
FOR ALL
TO authenticated
USING (
    public.is_superadmin()
    OR public.has_event_access(event_id, 'admin'::text)
)
WITH CHECK (
    public.is_superadmin()
    OR public.has_event_access(event_id, 'admin'::text)
);

CREATE POLICY event_questions_modify_admin
ON public.event_questions
AS PERMISSIVE
FOR ALL
TO authenticated
USING (
    public.is_superadmin()
    OR public.has_event_access(event_id, 'admin'::text)
)
WITH CHECK (
    public.is_superadmin()
    OR public.has_event_access(event_id, 'admin'::text)
);

-- =============================================================================
-- ETAPA 7 — RESTAURAÇÃO DAS PERMISSÕES ORIGINAIS OBSERVADAS
-- =============================================================================

-- Função (text):
-- Não foi alterada pelo script principal.
-- Suas permissões permanecem como estavam.

-- Função (text,text):
-- ACL anterior observada:
-- PUBLIC, postgres, anon, authenticated, service_role.

GRANT EXECUTE
ON FUNCTION public.has_event_access(text, text)
TO PUBLIC, anon, authenticated, service_role;

-- Função (text,uuid):
-- ACL anterior observada:
-- postgres, anon, authenticated, service_role.
-- Sem concessão para PUBLIC.

REVOKE ALL
ON FUNCTION public.has_event_access(text, uuid)
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.has_event_access(text, uuid)
TO anon, authenticated, service_role;

-- =============================================================================
-- ETAPA 8 — VALIDAÇÕES DO ROLLBACK
-- =============================================================================

DO $$
DECLARE
    v_default_count integer;
    v_function_text_text oid;
    v_function_text_uuid oid;
    v_function_text oid;
    v_projects record;
    v_questions record;
BEGIN
    v_function_text :=
        to_regprocedure('public.has_event_access(text)');

    v_function_text_text :=
        to_regprocedure('public.has_event_access(text,text)');

    v_function_text_uuid :=
        to_regprocedure('public.has_event_access(text,uuid)');

    IF v_function_text IS NULL
       OR v_function_text_text IS NULL
       OR v_function_text_uuid IS NULL THEN
        RAISE EXCEPTION
            'Rollback falhou: uma ou mais assinaturas não foram restauradas.';
    END IF;

    SELECT pronargdefaults
    INTO v_default_count
    FROM pg_proc
    WHERE oid = v_function_text_text;

    IF v_default_count <> 1 THEN
        RAISE EXCEPTION
            'Rollback falhou: DEFAULT original não foi restaurado.';
    END IF;

    -- Confirma linguagem e volatilidade da função text,text.
    IF NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid = v_function_text_text
          AND l.lanname = 'plpgsql'
          AND p.provolatile = 'v'
          AND p.prosecdef = true
    ) THEN
        RAISE EXCEPTION
            'Rollback falhou: atributos originais da função (text,text) não restaurados.';
    END IF;

    -- Confirma linguagem e volatilidade da função text,uuid.
    IF NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid = v_function_text_uuid
          AND l.lanname = 'sql'
          AND p.provolatile = 's'
          AND p.prosecdef = true
    ) THEN
        RAISE EXCEPTION
            'Rollback falhou: atributos originais da função (text,uuid) não restaurados.';
    END IF;

    -- Confirma políticas.
    SELECT *
    INTO v_projects
    FROM pg_policy
    WHERE polrelid = 'public.projects'::regclass
      AND polname = 'projects_modify_admin';

    SELECT *
    INTO v_questions
    FROM pg_policy
    WHERE polrelid = 'public.event_questions'::regclass
      AND polname = 'event_questions_modify_admin';

    IF v_projects.oid IS NULL
       OR v_questions.oid IS NULL THEN
        RAISE EXCEPTION
            'Rollback falhou: políticas RLS não foram restauradas.';
    END IF;

    IF v_projects.polcmd <> '*'
       OR v_questions.polcmd <> '*' THEN
        RAISE EXCEPTION
            'Rollback falhou: políticas não preservaram FOR ALL.';
    END IF;

    -- Confirma permissões efetivas.
    IF NOT has_function_privilege(
        'anon', v_function_text_text, 'EXECUTE'
    ) THEN
        RAISE EXCEPTION
            'Rollback falhou: anon não recuperou EXECUTE em (text,text).';
    END IF;

    IF NOT has_function_privilege(
        'anon', v_function_text_uuid, 'EXECUTE'
    ) THEN
        RAISE EXCEPTION
            'Rollback falhou: anon não recuperou EXECUTE em (text,uuid).';
    END IF;

    RAISE NOTICE
        'ROLLBACK VALIDADO: assinaturas, parâmetros, políticas e permissões efetivas restaurados.';
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- FIM DO ROLLBACK
-- =============================================================================
