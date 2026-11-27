
-- =============================================================================
-- ARENA VOICE — CORREÇÃO DA AMBIGUIDADE has_event_access
-- SCRIPT PRINCIPAL — VERSÃO REVISADA
--
-- OBJETIVOS:
-- 1. Remover o DEFAULT 'operator' da função has_event_access(text,text).
-- 2. Eliminar a ambiguidade entre has_event_access(text) e has_event_access(text,text).
-- 3. Bloquear usuários com perfil inativo.
-- 4. Validar explicitamente os papéis admin e operator.
-- 5. Restringir consultas de permissões de terceiros.
-- 6. Preservar as políticas RLS existentes.
-- 7. Preservar as permissões de service_role.
--
-- SEGURANÇA:
-- - Não utiliza DROP ... CASCADE.
-- - Não remove a função has_event_access(text).
-- - Não apaga eventos, projetos, votos ou resultados.
-- - Executa dentro de transação.
-- - Se alguma validação falhar, a transação deverá ser revertida.
--
-- STATUS: NÃO EXECUTADO — AGUARDANDO AUTORIZAÇÃO.
-- =============================================================================

BEGIN;

-- =============================================================================
-- ETAPA 1 — PRÉ-VALIDAÇÃO
-- =============================================================================

DO $$
DECLARE
    v_function_text OID;
    v_function_text_text OID;
    v_function_text_uuid OID;
    v_authenticated_oid OID;
    v_policy_projects OID;
    v_policy_questions OID;
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION
            'Execução interrompida: usuário atual %, esperado postgres.',
            current_user;
    END IF;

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
            'Execução interrompida: uma ou mais assinaturas esperadas não existem.';
    END IF;

    -- Confirma o DEFAULT somente na função ambígua.
    IF (
        SELECT pronargdefaults
        FROM pg_proc
        WHERE oid = v_function_text_text
    ) <> 1 THEN
        RAISE EXCEPTION
            'Estado inesperado: has_event_access(text,text) não possui exatamente um DEFAULT.';
    END IF;

    -- Confirma que as outras duas funções não possuem DEFAULT.
    IF EXISTS (
        SELECT 1
        FROM pg_proc
        WHERE oid IN (v_function_text, v_function_text_uuid)
          AND pronargdefaults <> 0
    ) THEN
        RAISE EXCEPTION
            'Estado inesperado: função de um argumento ou de UUID possui DEFAULT.';
    END IF;

    -- Confirma os proprietários das funções.
    IF EXISTS (
        SELECT 1
        FROM pg_proc
        WHERE oid IN (v_function_text_text, v_function_text_uuid)
          AND pg_get_userbyid(proowner) <> 'postgres'
    ) THEN
        RAISE EXCEPTION
            'Proprietário inesperado em uma das funções que serão alteradas.';
    END IF;

    SELECT oid
    INTO v_authenticated_oid
    FROM pg_roles
    WHERE rolname = 'authenticated';

    IF v_authenticated_oid IS NULL THEN
        RAISE EXCEPTION 'Role authenticated não encontrada.';
    END IF;

    -- Confirma a existência das tabelas.
    IF to_regclass('public.projects') IS NULL
       OR to_regclass('public.event_questions') IS NULL
       OR to_regclass('public.admin_profiles') IS NULL
       OR to_regclass('public.event_admins') IS NULL THEN
        RAISE EXCEPTION
            'Uma ou mais tabelas necessárias não foram encontradas.';
    END IF;

    -- Confirma a política de projetos.
    SELECT oid
    INTO v_policy_projects
    FROM pg_policy
    WHERE polrelid = 'public.projects'::regclass
      AND polname = 'projects_modify_admin';

    IF v_policy_projects IS NULL THEN
        RAISE EXCEPTION
            'Política projects_modify_admin não encontrada.';
    END IF;

    -- Confirma a política de critérios.
    SELECT oid
    INTO v_policy_questions
    FROM pg_policy
    WHERE polrelid = 'public.event_questions'::regclass
      AND polname = 'event_questions_modify_admin';

    IF v_policy_questions IS NULL THEN
        RAISE EXCEPTION
            'Política event_questions_modify_admin não encontrada.';
    END IF;

    -- Confirma os atributos das políticas de projetos.
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policy p
        WHERE p.oid = v_policy_projects
          AND p.polcmd = '*'
          AND p.polpermissive = true
          AND p.polroles = ARRAY[v_authenticated_oid]::oid[]
          AND p.polqual IS NOT NULL
          AND p.polwithcheck IS NOT NULL
          AND pg_get_expr(p.polqual, p.polrelid) =
              '(is_superadmin() OR has_event_access(event_id, ''admin''::text))'
          AND pg_get_expr(p.polwithcheck, p.polrelid) =
              '(is_superadmin() OR has_event_access(event_id, ''admin''::text))'
    ) THEN
        RAISE EXCEPTION
            'A política projects_modify_admin diverge da definição auditada.';
    END IF;

    -- Confirma os atributos das políticas de critérios.
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policy p
        WHERE p.oid = v_policy_questions
          AND p.polcmd = '*'
          AND p.polpermissive = true
          AND p.polroles = ARRAY[v_authenticated_oid]::oid[]
          AND p.polqual IS NOT NULL
          AND p.polwithcheck IS NOT NULL
          AND pg_get_expr(p.polqual, p.polrelid) =
              '(is_superadmin() OR has_event_access(event_id, ''admin''::text))'
          AND pg_get_expr(p.polwithcheck, p.polrelid) =
              '(is_superadmin() OR has_event_access(event_id, ''admin''::text))'
    ) THEN
        RAISE EXCEPTION
            'A política event_questions_modify_admin diverge da definição auditada.';
    END IF;

    -- Verifica dependências da função que será removida.
    -- Somente as duas políticas auditadas podem depender dela.
    IF EXISTS (
        SELECT 1
        FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass
          AND d.refobjid = v_function_text_text
          AND NOT (
              d.classid = 'pg_policy'::regclass
              AND d.objid IN (v_policy_projects, v_policy_questions)
          )
    ) THEN
        RAISE EXCEPTION
            'Execução interrompida: existem dependências adicionais da função (text,text). Consulte pg_depend antes de prosseguir.';
    END IF;

    RAISE NOTICE
        'Pré-validação concluída. Estrutura compatível com o script.';
END;
$$;

-- =============================================================================
-- ETAPA 2 — REMOÇÃO CONTROLADA DAS POLÍTICAS DEPENDENTES
-- =============================================================================

DROP POLICY projects_modify_admin
ON public.projects;

DROP POLICY event_questions_modify_admin
ON public.event_questions;

-- =============================================================================
-- ETAPA 3 — REMOÇÃO SOMENTE DA FUNÇÃO AMBÍGUA
-- =============================================================================

DROP FUNCTION public.has_event_access(text, text);

-- =============================================================================
-- ETAPA 4 — RECRIAÇÃO SEM PARÂMETRO DEFAULT
-- =============================================================================

CREATE FUNCTION public.has_event_access(
    p_event_id text,
    p_required_role text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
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

    -- Sem sessão autenticada, não existe autorização.
    IF v_caller_id IS NULL THEN
        RETURN false;
    END IF;

    -- Aceita exclusivamente os papéis previstos.
    IF p_required_role IS NULL
       OR p_required_role NOT IN ('admin', 'operator') THEN
        RETURN false;
    END IF;

    -- O perfil global precisa existir e estar ativo.
    SELECT ap.role, ap.active
    INTO v_global_role, v_global_active
    FROM public.admin_profiles ap
    WHERE ap.id = v_caller_id;

    IF NOT FOUND OR v_global_active IS DISTINCT FROM true THEN
        RETURN false;
    END IF;

    -- Superadmin ativo possui acesso global.
    IF v_global_role = 'superadmin' THEN
        RETURN true;
    END IF;

    -- Consulta o vínculo do usuário com o evento.
    SELECT ea.role
    INTO v_event_role
    FROM public.event_admins ea
    WHERE ea.event_id = p_event_id
      AND ea.user_id = v_caller_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    -- Acesso administrativo exige vínculo admin.
    IF p_required_role = 'admin' THEN
        RETURN v_event_role = 'admin';
    END IF;

    -- Acesso operacional aceita admin ou operator.
    RETURN v_event_role IN ('admin', 'operator');
END;
$function$;

-- =============================================================================
-- ETAPA 5 — RECRIAÇÃO DAS POLÍTICAS RLS ORIGINAIS
-- =============================================================================
-- IMPORTANTE:
-- FOR ALL inclui SELECT, INSERT, UPDATE e DELETE.
-- O comportamento original é preservado intencionalmente.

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
-- ETAPA 6 — ATUALIZAÇÃO DA FUNÇÃO (TEXT, UUID)
-- =============================================================================
-- Mantém a assinatura.
-- Não utiliza DROP FUNCTION.
-- Somente superadmin ativo pode consultar permissões de terceiros.

CREATE OR REPLACE FUNCTION public.has_event_access(
    p_event_id text,
    p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_role text;
    v_caller_active boolean;
    v_target_role text;
    v_target_active boolean;
BEGIN
    v_caller_id := auth.uid();

    IF v_caller_id IS NULL OR p_user_id IS NULL THEN
        RETURN false;
    END IF;

    -- O chamador precisa possuir perfil ativo.
    SELECT ap.role, ap.active
    INTO v_caller_role, v_caller_active
    FROM public.admin_profiles ap
    WHERE ap.id = v_caller_id;

    IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
        RETURN false;
    END IF;

    -- Consulta do próprio usuário.
    IF v_caller_id = p_user_id THEN

        IF v_caller_role = 'superadmin' THEN
            RETURN true;
        END IF;

        RETURN EXISTS (
            SELECT 1
            FROM public.event_admins ea
            WHERE ea.event_id = p_event_id
              AND ea.user_id = v_caller_id
        );
    END IF;

    -- Consulta de terceiros somente por superadmin ativo.
    IF v_caller_role <> 'superadmin' THEN
        RETURN false;
    END IF;

    SELECT ap.role, ap.active
    INTO v_target_role, v_target_active
    FROM public.admin_profiles ap
    WHERE ap.id = p_user_id;

    IF NOT FOUND OR v_target_active IS DISTINCT FROM true THEN
        RETURN false;
    END IF;

    IF v_target_role = 'superadmin' THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.event_admins ea
        WHERE ea.event_id = p_event_id
          AND ea.user_id = p_user_id
    );
END;
$function$;

-- =============================================================================
-- ETAPA 7 — PERMISSÕES
-- =============================================================================

-- A função has_event_access(text) não foi alterada.
-- Suas permissões originais permanecem preservadas.

-- Função administrativa (text,text):
-- ACL observada antes da alteração:
-- PUBLIC, postgres, anon, authenticated e service_role.
--
-- Após a correção:
-- postgres, authenticated e service_role.
-- anon e PUBLIC não terão EXECUTE.

REVOKE ALL
ON FUNCTION public.has_event_access(text, text)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.has_event_access(text, text)
TO authenticated, service_role;

-- Função (text,uuid):
-- ACL observada antes da alteração:
-- postgres, anon, authenticated e service_role.
--
-- Após a correção:
-- postgres, authenticated e service_role.
-- anon e PUBLIC não terão EXECUTE.

REVOKE ALL
ON FUNCTION public.has_event_access(text, uuid)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.has_event_access(text, uuid)
TO authenticated, service_role;

-- =============================================================================
-- ETAPA 8 — VALIDAÇÕES FINAIS
-- =============================================================================

DO $$
DECLARE
    v_count integer;
    v_default_count integer;
    v_oid_text_text oid;
    v_oid_text_uuid oid;
    v_oid_text oid;
    v_policy_projects record;
    v_policy_questions record;
    v_authenticated_oid oid;
BEGIN
    -- Confirma as três assinaturas.
    SELECT count(*)
    INTO v_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'has_event_access';

    IF v_count <> 3 THEN
        RAISE EXCEPTION
            'Validação falhou: esperadas 3 assinaturas; encontradas %.',
            v_count;
    END IF;

    -- Nenhuma assinatura deve possuir DEFAULT.
    SELECT count(*)
    INTO v_default_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'has_event_access'
      AND p.pronargdefaults > 0;

    IF v_default_count <> 0 THEN
        RAISE EXCEPTION
            'Validação falhou: ainda existem funções com DEFAULT.';
    END IF;

    v_oid_text := to_regprocedure('public.has_event_access(text)');
    v_oid_text_text := to_regprocedure('public.has_event_access(text,text)');
    v_oid_text_uuid := to_regprocedure('public.has_event_access(text,uuid)');

    -- Confirma proprietário.
    IF EXISTS (
        SELECT 1
        FROM pg_proc
        WHERE oid IN (v_oid_text_text, v_oid_text_uuid)
          AND pg_get_userbyid(proowner) <> 'postgres'
    ) THEN
        RAISE EXCEPTION 'Proprietário incorreto em função atualizada.';
    END IF;

    -- Confirma permissões da função de dois textos.
    IF has_function_privilege('anon', v_oid_text_text, 'EXECUTE') THEN
        RAISE EXCEPTION 'anon ainda possui EXECUTE em has_event_access(text,text).';
    END IF;

    IF has_function_privilege('authenticated', v_oid_text_text, 'EXECUTE') IS DISTINCT FROM true
       OR has_function_privilege('service_role', v_oid_text_text, 'EXECUTE') IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Permissões de authenticated/service_role incorretas na função (text,text).';
    END IF;

    -- Confirma permissões da função UUID.
    IF has_function_privilege('anon', v_oid_text_uuid, 'EXECUTE') THEN
        RAISE EXCEPTION 'anon ainda possui EXECUTE em has_event_access(text,uuid).';
    END IF;

    IF has_function_privilege('authenticated', v_oid_text_uuid, 'EXECUTE') IS DISTINCT FROM true
       OR has_function_privilege('service_role', v_oid_text_uuid, 'EXECUTE') IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Permissões de authenticated/service_role incorretas na função UUID.';
    END IF;

    -- Confirma que a função de um argumento continua disponível.
    IF v_oid_text IS NULL THEN
        RAISE EXCEPTION 'A função original has_event_access(text) foi perdida.';
    END IF;

    -- Confirma políticas.
    SELECT *
    INTO v_policy_projects
    FROM pg_policy
    WHERE polrelid = 'public.projects'::regclass
      AND polname = 'projects_modify_admin';

    SELECT *
    INTO v_policy_questions
    FROM pg_policy
    WHERE polrelid = 'public.event_questions'::regclass
      AND polname = 'event_questions_modify_admin';

    SELECT oid
    INTO v_authenticated_oid
    FROM pg_roles
    WHERE rolname = 'authenticated';

    IF v_policy_projects.oid IS NULL
       OR v_policy_projects.polcmd <> '*'
       OR v_policy_projects.polpermissive IS DISTINCT FROM true
       OR v_policy_projects.polroles <> ARRAY[v_authenticated_oid]::oid[] THEN
        RAISE EXCEPTION 'Política projects_modify_admin inválida.';
    END IF;

    IF v_policy_questions.oid IS NULL
       OR v_policy_questions.polcmd <> '*'
       OR v_policy_questions.polpermissive IS DISTINCT FROM true
       OR v_policy_questions.polroles <> ARRAY[v_authenticated_oid]::oid[] THEN
        RAISE EXCEPTION 'Política event_questions_modify_admin inválida.';
    END IF;

    IF pg_get_expr(v_policy_projects.polqual, v_policy_projects.polrelid)
       IS DISTINCT FROM
       pg_get_expr(v_policy_projects.polwithcheck, v_policy_projects.polrelid) THEN
        RAISE EXCEPTION 'USING e WITH CHECK divergentes em projects.';
    END IF;

    IF pg_get_expr(v_policy_questions.polqual, v_policy_questions.polrelid)
       IS DISTINCT FROM
       pg_get_expr(v_policy_questions.polwithcheck, v_policy_questions.polrelid) THEN
        RAISE EXCEPTION 'USING e WITH CHECK divergentes em event_questions.';
    END IF;

    RAISE NOTICE
        'SUCESSO: funções, parâmetros, permissões e políticas passaram nas validações.';
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- FIM DO SCRIPT PRINCIPAL
-- =============================================================================
