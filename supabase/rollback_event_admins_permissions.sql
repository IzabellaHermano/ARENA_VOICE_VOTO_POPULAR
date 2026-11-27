-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- ROLLBACK DO PATCH DE PERMISSÕES E VÍNCULOS DE USUÁRIOS A EVENTOS (RBAC)
-- Arquivo: supabase/rollback_event_admins_permissions.sql
-- 
-- OBJETIVO:
-- Reverter com total segurança as alterações aplicadas por patch_event_admins_permissions.sql,
-- preservando os dados cadastrados nas tabelas public.event_admins, public.admin_profiles e auth.users.
-- =============================================================================

BEGIN;

-- 1. Remove a RPC nova grant_admin_event_access
DROP FUNCTION IF EXISTS public.grant_admin_event_access(text, uuid, text);

-- 2. Restaura as políticas RLS originais da tabela public.event_admins
DROP POLICY IF EXISTS "event_admins_select_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_insert_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_update_policy" ON public.event_admins;
DROP POLICY IF EXISTS "event_admins_delete_policy" ON public.event_admins;

CREATE POLICY "event_admins_all_superadmin" ON public.event_admins
  FOR ALL TO authenticated USING (public.is_superadmin());

CREATE POLICY "event_admins_select_own" ON public.event_admins
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- 3. Restaura sync_admin_event_access para Superadmin exclusivo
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
  v_inserted_count integer := 0;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL OR NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas superadministradores podem gerenciar acessos a eventos.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Identificador do usuário ausente.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.event_admins WHERE user_id = p_user_id;

  IF p_assignments IS NOT NULL AND jsonb_array_length(p_assignments) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_assignments)
    LOOP
      v_event_id := trim(v_item ->> 'event_id');
      v_role := COALESCE(trim(v_item ->> 'role'), 'operator');

      IF v_role NOT IN ('admin', 'operator') THEN
        v_role := 'operator';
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

-- 4. Restaura revoke_event_access para Superadmin exclusivo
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
  v_remaining_admins integer;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Somente superadministradores podem revogar acesso.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento % não encontrado.', p_event_id
      USING ERRCODE = 'P0002';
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

-- 5. Restaura admin_manage_profile para Superadmin exclusivo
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
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou não autenticada.' USING ERRCODE = '42501';
  END IF;

  SELECT role, active INTO v_caller_role, v_caller_active
  FROM public.admin_profiles WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true OR v_caller_role <> 'superadmin' THEN
    RAISE EXCEPTION 'Acesso negado: apenas superadministradores podem gerenciar usuários.' USING ERRCODE = '42501';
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

    DELETE FROM public.event_admins WHERE user_id = p_user_id;
    DELETE FROM public.admin_profiles WHERE id = p_user_id;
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

-- 6. Remove a função auxiliar se criada
DROP FUNCTION IF EXISTS public.is_event_admin(text);

NOTIFY pgrst, 'reload schema';

COMMIT;
