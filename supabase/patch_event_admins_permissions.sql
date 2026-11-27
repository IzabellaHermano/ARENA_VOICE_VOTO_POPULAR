-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- PATCH DE PERMISSÕES E VÍNCULOS DE USUÁRIOS A EVENTOS (RBAC)
-- Arquivo: supabase/patch_event_admins_permissions.sql
-- 
-- OBJETIVO:
-- 1. Conceder permissão UPDATE na tabela public.event_admins para a role authenticated,
--    eliminando o erro "42501 permission denied for table event_admins" em operações de UPSERT.
-- 2. Aperfeiçoar as políticas RLS de event_admins permitindo:
--    - Superadmin: acesso irrestrito para gerenciar todos os vínculos.
--    - Administrador: vincular, visualizar e revogar apenas Operadores nos eventos que administra.
--    - Operador: apenas visualizar seus próprios vínculos (user_id = auth.uid()).
-- 3. Atualizar a RPC atômica sync_admin_event_access para suportar tanto Superadmin quanto Admin
--    (preservando vínculos de outros eventos quando um Admin gerencia seus operadores).
-- 4. Criar a RPC atômica grant_admin_event_access(p_event_id, p_user_id, p_role) com validações
--    estritas de unicidade, bloqueio de privilégios e auditoria de granted_by.
-- 5. Atualizar a RPC revoke_event_access para permitir que Administradores revoguem operadores
--    nos eventos que administram.
-- 6. Atualizar admin_manage_profile para permitir que Administradores cadastrem e gerenciem Operadores.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. AJUSTES E GRANTS NA TABELA public.event_admins
-- -----------------------------------------------------------------------------

-- Garante que a coluna role exista com valor padrão 'operator' e restrição válida
ALTER TABLE public.event_admins
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'operator';

-- Garante que a constraint de papéis válidos exista
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_admins_role_check'
      AND conrelid = 'public.event_admins'::regclass
  ) THEN
    ALTER TABLE public.event_admins
      ADD CONSTRAINT event_admins_role_check CHECK (role IN ('admin', 'operator'));
  END IF;
END $$;

-- Garante a constraint de unicidade (event_id, user_id)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_admins_event_id_user_id_key'
      AND conrelid = 'public.event_admins'::regclass
  ) THEN
    ALTER TABLE public.event_admins
      ADD CONSTRAINT event_admins_event_id_user_id_key UNIQUE (event_id, user_id);
  END IF;
END $$;

-- Concede privilégios completos DML para authenticated (inclusive UPDATE essencial para UPSERT)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_admins TO authenticated;
GRANT SELECT ON TABLE public.event_admins TO anon;

-- -----------------------------------------------------------------------------
-- 2. FUNÇÃO AUXILIAR: is_event_admin (Verifica se o usuário administra o evento)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_event_admin(p_event_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (
    public.is_superadmin() OR
    EXISTS (
      SELECT 1
      FROM public.event_admins ea
      WHERE ea.event_id = p_event_id
        AND ea.user_id = auth.uid()
        AND ea.role = 'admin'
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_event_admin(text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. POLÍTICAS RLS ATUALIZADAS PARA public.event_admins
-- -----------------------------------------------------------------------------

ALTER TABLE public.event_admins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "event_admins_all_superadmin" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_select_own" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_select_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_insert_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_update_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_delete_policy" ON public.event_admins;

-- SELECT: Superadmin vê todos; Admins veem seus eventos administrados; Usuários veem seus próprios vínculos
CREATE POLICY "event_admins_select_policy" ON public.event_admins
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR user_id = auth.uid()
    OR public.is_event_admin(event_id)
  );

-- INSERT: Superadmin insere qualquer vínculo; Admin insere apenas Operador em evento que administra
CREATE POLICY "event_admins_insert_policy" ON public.event_admins
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_superadmin()
    OR (
      public.is_event_admin(event_id)
      AND role = 'operator'
      AND EXISTS (
        SELECT 1 FROM public.admin_profiles p
        WHERE p.id = user_id AND p.role = 'operator'
      )
    )
  );

-- UPDATE: Superadmin altera qualquer vínculo; Admin altera apenas Operador em evento que administra
CREATE POLICY "event_admins_update_policy" ON public.event_admins
  FOR UPDATE TO authenticated
  USING (
    public.is_superadmin()
    OR (
      public.is_event_admin(event_id)
      AND role = 'operator'
    )
  )
  WITH CHECK (
    public.is_superadmin()
    OR (
      public.is_event_admin(event_id)
      AND role = 'operator'
    )
  );

-- DELETE: Superadmin remove qualquer vínculo; Admin remove apenas Operador em evento que administra
CREATE POLICY "event_admins_delete_policy" ON public.event_admins
  FOR DELETE TO authenticated
  USING (
    public.is_superadmin()
    OR (
      public.is_event_admin(event_id)
      AND role = 'operator'
    )
  );

-- -----------------------------------------------------------------------------
-- 4. RPC ATÔMICA: grant_admin_event_access
-- Permite vincular ou atualizar o papel de um usuário em um evento específico
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.grant_admin_event_access(
  p_event_id text,
  p_user_id uuid,
  p_role text DEFAULT 'operator'
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_target_role text;
  v_target_active boolean;
  v_target_profile_role text;
  v_assignment_id uuid;
  v_role text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou não autenticada.' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NULL OR trim(p_event_id) = '' THEN
    RAISE EXCEPTION 'ID do evento é obrigatório.' USING ERRCODE = '22023';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID do usuário é obrigatório.' USING ERRCODE = '22023';
  END IF;

  v_role := COALESCE(trim(p_role), 'operator');
  IF v_role NOT IN ('admin', 'operator') THEN
    RAISE EXCEPTION 'Papel inválido. Deve ser admin ou operator.' USING ERRCODE = '22023';
  END IF;

  -- 1. Validação de Permissões do Solicitante (RBAC)
  IF public.is_superadmin() THEN
    -- Superadmin pode vincular qualquer papel
    NULL;
  ELSIF public.is_event_admin(p_event_id) THEN
    -- Admin pode apenas vincular como operador
    IF v_role <> 'operator' THEN
      RAISE EXCEPTION 'Acesso negado: Administradores só podem conceder papel de Operador.' USING ERRCODE = '42501';
    END IF;

    -- O usuário alvo deve possuir perfil de operador
    SELECT role INTO v_target_profile_role
    FROM public.admin_profiles
    WHERE id = p_user_id;

    IF v_target_profile_role IS DISTINCT FROM 'operator' THEN
      RAISE EXCEPTION 'Acesso negado: Administradores só podem vincular usuários com perfil de Operador.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Acesso negado: Você não possui autorização para vincular usuários neste evento.' USING ERRCODE = '42501';
  END IF;

  -- 2. Valida existência do evento
  PERFORM 1 FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento % não encontrado.', p_event_id USING ERRCODE = 'P0002';
  END IF;

  -- 3. Valida existência e ativação do usuário
  SELECT active, role INTO v_target_active, v_target_role
  FROM public.admin_profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Não é permitido vincular um usuário inativo.' USING ERRCODE = '23514';
  END IF;

  -- 4. Insere ou atualiza atomicamente
  INSERT INTO public.event_admins (event_id, user_id, role, granted_by, created_at)
  VALUES (p_event_id, p_user_id, v_role, v_caller_id, now())
  ON CONFLICT (event_id, user_id) DO UPDATE SET
    role = EXCLUDED.role,
    granted_by = v_caller_id
  RETURNING id INTO v_assignment_id;

  RETURN json_build_object(
    'success', true,
    'assignment_id', v_assignment_id,
    'event_id', p_event_id,
    'user_id', p_user_id,
    'role', v_role
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.grant_admin_event_access(text, uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. RPC ATÔMICA ATUALIZADA: sync_admin_event_access
-- Suporta Superadmin (irrestrito) e Administrador (escopo de seus eventos)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_admin_event_access(
  p_user_id uuid,
  p_assignments jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_item jsonb;
  v_event_id text;
  v_role text;
  v_target_profile_role text;
  v_target_active boolean;
  v_inserted_count integer := 0;
  v_is_super boolean;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou não autenticada.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Identificador do usuário ausente.' USING ERRCODE = '22023';
  END IF;

  -- Valida usuário alvo
  SELECT active, role INTO v_target_active, v_target_profile_role
  FROM public.admin_profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_is_super := public.is_superadmin();

  IF NOT v_is_super THEN
    -- Admin só pode gerenciar operadores
    IF v_target_profile_role IS DISTINCT FROM 'operator' THEN
      RAISE EXCEPTION 'Acesso negado: Administradores só podem gerenciar acessos de Operadores.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_is_super THEN
    -- Superadmin substitui todos os vínculos atomicamente
    DELETE FROM public.event_admins WHERE user_id = p_user_id;
  ELSE
    -- Admin só remove os vínculos dos eventos que ele mesmo administra
    DELETE FROM public.event_admins
    WHERE user_id = p_user_id
      AND event_id IN (
        SELECT event_id FROM public.event_admins
        WHERE user_id = v_caller_id AND role = 'admin'
      );
  END IF;

  -- Insere os novos vínculos selecionados com seus respectivos papéis
  IF p_assignments IS NOT NULL AND jsonb_array_length(p_assignments) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_assignments)
    LOOP
      v_event_id := trim(v_item ->> 'event_id');
      v_role := COALESCE(trim(v_item ->> 'role'), 'operator');

      IF v_role NOT IN ('admin', 'operator') THEN
        v_role := 'operator';
      END IF;

      -- Se for admin comum, só pode vincular como operador nos eventos que administra
      IF NOT v_is_super THEN
        IF v_role <> 'operator' THEN
          v_role := 'operator';
        END IF;

        IF NOT public.is_event_admin(v_event_id) THEN
          CONTINUE; -- Ignora eventos fora do escopo do admin
        END IF;
      END IF;

      IF v_event_id IS NOT NULL AND v_event_id <> '' THEN
        INSERT INTO public.event_admins (event_id, user_id, role, granted_by, created_at)
        VALUES (v_event_id, p_user_id, v_role, v_caller_id, now())
        ON CONFLICT (event_id, user_id) DO UPDATE SET
          role = EXCLUDED.role,
          granted_by = v_caller_id;
        v_inserted_count := v_inserted_count + 1;
      END IF;
    END LOOP;
  END IF;

  RETURN json_build_object(
    'success', true,
    'user_id', p_user_id,
    'assignments_count', v_inserted_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_admin_event_access(uuid, jsonb) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC ATÔMICA ATUALIZADA: revoke_event_access
-- Permite que Superadmin ou Admin do evento revoguem acesso
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.revoke_event_access(
  p_event_id text,
  p_user_id uuid
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_target_role text;
  v_remaining_admins integer;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou não autenticada.' USING ERRCODE = '42501';
  END IF;

  IF public.is_superadmin() THEN
    -- Superadmin tem permissão total
    NULL;
  ELSIF public.is_event_admin(p_event_id) THEN
    -- Admin só pode revogar se o alvo for operador no evento
    SELECT role INTO v_target_role
    FROM public.event_admins
    WHERE event_id = p_event_id AND user_id = p_user_id;

    IF v_target_role IS DISTINCT FROM 'operator' THEN
      RAISE EXCEPTION 'Acesso negado: Administradores só podem revogar acesso de Operadores.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Acesso negado: Você não possui autorização para revogar acessos neste evento.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento % não encontrado.', p_event_id USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.event_admins
  WHERE event_id = p_event_id
    AND user_id = p_user_id;

  SELECT count(*)
  INTO v_remaining_admins
  FROM public.event_admins
  WHERE event_id = p_event_id;

  RETURN json_build_object(
    'success', true,
    'event_id', p_event_id,
    'user_id', p_user_id,
    'remaining_admins', v_remaining_admins,
    'will_orphan_event', (v_remaining_admins = 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.revoke_event_access(text, uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. ATUALIZAÇÃO DA RPC admin_manage_profile: Permitir que Administradores
-- cadastrem e gerenciem Operadores (bloqueando criação ou promoção para superadmin/admin)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_manage_profile(
  p_action text,
  p_user_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_role text DEFAULT 'operator',
  p_active boolean DEFAULT true,
  p_password text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_caller_active boolean;
  v_target_profile record;
  v_superadmin_count integer;
  v_new_id uuid;
  v_existing_auth_id uuid;
  v_raw_password text;
  v_is_super boolean;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou não autenticada.' USING ERRCODE = '42501';
  END IF;

  SELECT role, active INTO v_caller_role, v_caller_active
  FROM public.admin_profiles WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Sessão inativa ou perfil não encontrado.' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role NOT IN ('superadmin', 'admin') THEN
    RAISE EXCEPTION 'Acesso negado: Operadores não podem gerenciar usuários.' USING ERRCODE = '42501';
  END IF;

  v_is_super := (v_caller_role = 'superadmin');

  -- Regras estritas para Administradores: só podem criar/gerenciar Operadores
  IF NOT v_is_super THEN
    IF p_role IN ('superadmin', 'admin') THEN
      RAISE EXCEPTION 'Acesso negado: Administradores só podem cadastrar usuários com perfil Operador.' USING ERRCODE = '42501';
    END IF;

    IF p_user_id IS NOT NULL THEN
      SELECT role INTO v_target_profile FROM public.admin_profiles WHERE id = p_user_id;
      IF v_target_profile.role IN ('superadmin', 'admin') THEN
        RAISE EXCEPTION 'Acesso negado: Administradores não podem alterar outros Administradores ou Superadministradores.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF p_action = 'create' THEN
    SELECT id INTO v_existing_auth_id FROM auth.users WHERE lower(email) = lower(trim(p_email));

    IF v_existing_auth_id IS NOT NULL THEN
      v_new_id := v_existing_auth_id;
      UPDATE auth.users
      SET email_confirmed_at = COALESCE(email_confirmed_at, now()),
          raw_user_meta_data = jsonb_build_object('name', p_name, 'role', p_role),
          confirmation_token = COALESCE(confirmation_token, ''),
          recovery_token = COALESCE(recovery_token, ''),
          email_change = COALESCE(email_change, ''),
          email_change_token_new = COALESCE(email_change_token_new, '')
      WHERE id = v_new_id;
    ELSE
      v_new_id := gen_random_uuid();
      v_raw_password := COALESCE(NULLIF(trim(p_password), ''), 'ArenaVoice@2025');

      INSERT INTO auth.users (
        id, instance_id, aud, role, email,
        encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data,
        is_super_admin, created_at, updated_at,
        confirmation_token, recovery_token,
        email_change, email_change_token_new
      ) VALUES (
        v_new_id,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        lower(trim(p_email)),
        crypt(v_raw_password, gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('name', p_name, 'role', p_role),
        false,
        now(),
        now(),
        '', '', '', ''
      );

      INSERT INTO auth.identities (
        id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
      ) VALUES (
        v_new_id,
        v_new_id,
        jsonb_build_object('sub', v_new_id::text, 'email', lower(trim(p_email))),
        'email',
        lower(trim(p_email)),
        now(),
        now(),
        now()
      )
      ON CONFLICT (provider, provider_id) DO NOTHING;
    END IF;

    -- Cria ou atualiza o perfil em admin_profiles
    INSERT INTO public.admin_profiles (id, name, email, role, active, created_at, updated_at)
    VALUES (v_new_id, p_name, lower(trim(p_email)), p_role, p_active, now(), now())
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      role = EXCLUDED.role,
      active = EXCLUDED.active,
      updated_at = now();

    RETURN json_build_object(
      'success', true,
      'action', 'create',
      'user', json_build_object(
        'id', v_new_id,
        'name', p_name,
        'email', lower(trim(p_email)),
        'role', p_role,
        'active', p_active
      )
    );

  ELSIF p_action = 'update' THEN
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'ID do usuário obrigatório para atualização.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_target_profile FROM public.admin_profiles WHERE id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    -- Não permite desativar ou rebaixar o último superadmin
    IF v_target_profile.role = 'superadmin' AND (p_active = false OR p_role <> 'superadmin') THEN
      SELECT count(*) INTO v_superadmin_count
      FROM public.admin_profiles WHERE role = 'superadmin' AND active = true;

      IF v_superadmin_count <= 1 THEN
        RAISE EXCEPTION 'Não é permitido desativar ou rebaixar o único Superadministrador ativo do sistema.' USING ERRCODE = '23514';
      END IF;
    END IF;

    UPDATE public.admin_profiles
    SET name = COALESCE(p_name, name),
        role = COALESCE(p_role, role),
        active = COALESCE(p_active, active),
        updated_at = now()
    WHERE id = p_user_id;

    -- Atualiza senha se informada
    IF p_password IS NOT NULL AND trim(p_password) <> '' THEN
      UPDATE auth.users
      SET encrypted_password = crypt(trim(p_password), gen_salt('bf')),
          updated_at = now()
      WHERE id = p_user_id;
    END IF;

    RETURN json_build_object(
      'success', true,
      'action', 'update',
      'user_id', p_user_id
    );

  ELSIF p_action = 'delete' THEN
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'ID do usuário obrigatório para exclusão.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_target_profile FROM public.admin_profiles WHERE id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF v_target_profile.role = 'superadmin' THEN
      SELECT count(*) INTO v_superadmin_count
      FROM public.admin_profiles WHERE role = 'superadmin' AND active = true;

      IF v_superadmin_count <= 1 THEN
        RAISE EXCEPTION 'Não é permitido excluir o único Superadministrador do sistema.' USING ERRCODE = '23514';
      END IF;
    END IF;

    -- Remove vínculos
    DELETE FROM public.event_admins WHERE user_id = p_user_id;
    -- Remove perfil
    DELETE FROM public.admin_profiles WHERE id = p_user_id;
    -- Remove auth
    DELETE FROM auth.identities WHERE user_id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;

    RETURN json_build_object(
      'success', true,
      'action', 'delete',
      'user_id', p_user_id
    );
  ELSE
    RAISE EXCEPTION 'Ação inválida: %', p_action USING ERRCODE = '22023';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_manage_profile(text, uuid, text, text, text, boolean, text) TO authenticated;

-- Recarrega o cache de esquema do PostgREST
NOTIFY pgrst, 'reload schema';

COMMIT;
