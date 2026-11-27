-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- PATCH DE APERFEIÇOAMENTO: GESTÃO DE USUÁRIOS E IDENTIDADES DE AUTENTICAÇÃO
-- 
-- OBJETIVO:
-- 1. Eliminar a ambiguidade da função admin_manage_profile removendo a sobrecarga obsoleta (6 argumentos).
-- 2. Garantir que a criação de usuários via RPC preencha todas as colunas exigidas pelo GoTrue
--    (confirmation_token, recovery_token, email_change, email_change_token_new com strings vazias)
--    e registre a identidade correspondente em auth.identities, viabilizando login imediato via senha.
-- 3. Preservar integralmente o superadministrador existente, os perfis e os vínculos com eventos.
-- =============================================================================

BEGIN;

-- 1. Remove a sobrecarga obsoleta de admin_manage_profile (6 parâmetros)
DROP FUNCTION IF EXISTS public.admin_manage_profile(text, uuid, text, text, text, boolean);

-- 2. Atualiza a função definitiva admin_manage_profile (7 parâmetros)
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

  -- Exige permissão de superadmin ativo
  SELECT role, active INTO v_caller_role, v_caller_active
  FROM public.admin_profiles WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller_active IS DISTINCT FROM true OR v_caller_role <> 'superadmin' THEN
    RAISE EXCEPTION 'Acesso negado: apenas superadministradores podem gerenciar usuários.' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'create' THEN
    -- 1. Verifica se o e-mail já existe em auth.users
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
      -- Cria nova conta em auth.users com campos exigidos pelo GoTrue para evitar erro de scan de NULL
      v_new_id := COALESCE(p_user_id, gen_random_uuid());
      v_raw_password := COALESCE(p_password, 'ArenaVoice@2025');

      INSERT INTO auth.users (
        id,
        instance_id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        confirmation_token,
        recovery_token,
        email_change,
        email_change_token_new,
        raw_app_meta_data,
        raw_user_meta_data,
        is_super_admin,
        created_at,
        updated_at
      ) VALUES (
        v_new_id,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        lower(trim(p_email)),
        crypt(v_raw_password, gen_salt('bf')),
        now(),
        '',
        '',
        '',
        '',
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('name', p_name, 'role', p_role),
        false,
        now(),
        now()
      );

      -- Registra a identidade em auth.identities para viabilizar login GoTrue
      INSERT INTO auth.identities (
        id,
        user_id,
        identity_data,
        provider,
        provider_id,
        last_sign_in_at,
        created_at,
        updated_at
      ) VALUES (
        v_new_id,
        v_new_id,
        jsonb_build_object('sub', v_new_id, 'email', lower(trim(p_email))),
        'email',
        lower(trim(p_email)),
        now(),
        now(),
        now()
      )
      ON CONFLICT (provider, provider_id) DO NOTHING;
    END IF;

    -- 2. Insere ou atualiza o perfil institucional em public.admin_profiles
    INSERT INTO public.admin_profiles (id, name, email, role, active, created_at, updated_at)
    VALUES (
      v_new_id,
      trim(COALESCE(p_name, 'Novo Administrador')),
      lower(trim(p_email)),
      COALESCE(p_role, 'operator'),
      COALESCE(p_active, true),
      now(),
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      name = CASE WHEN p_name IS NOT NULL AND trim(p_name) <> '' THEN trim(p_name) ELSE public.admin_profiles.name END,
      email = lower(trim(p_email)),
      role = COALESCE(p_role, public.admin_profiles.role),
      active = COALESCE(p_active, public.admin_profiles.active),
      updated_at = now()
    RETURNING * INTO v_target_profile;

    RETURN json_build_object(
      'success', true,
      'action', 'create',
      'id', v_target_profile.id,
      'name', v_target_profile.name,
      'email', v_target_profile.email,
      'role', v_target_profile.role,
      'active', v_target_profile.active,
      'user', row_to_json(v_target_profile)
    );

  ELSIF p_action = 'update' THEN
    UPDATE public.admin_profiles
    SET
      name = CASE WHEN p_name IS NOT NULL AND trim(p_name) <> '' THEN trim(p_name) ELSE public.admin_profiles.name END,
      email = CASE WHEN p_email IS NOT NULL AND trim(p_email) <> '' THEN lower(trim(p_email)) ELSE public.admin_profiles.email END,
      role = COALESCE(p_role, public.admin_profiles.role),
      active = COALESCE(p_active, public.admin_profiles.active),
      updated_at = now()
    WHERE id = p_user_id
    RETURNING * INTO v_target_profile;

    -- Se senha foi informada para redefinição, atualiza em auth.users
    IF p_password IS NOT NULL AND trim(p_password) <> '' THEN
      UPDATE auth.users
      SET encrypted_password = crypt(trim(p_password), gen_salt('bf')),
          updated_at = now()
      WHERE id = p_user_id;
    END IF;

    RETURN json_build_object(
      'success', true,
      'action', 'update',
      'id', v_target_profile.id,
      'name', v_target_profile.name,
      'email', v_target_profile.email,
      'role', v_target_profile.role,
      'active', v_target_profile.active,
      'user', row_to_json(v_target_profile)
    );

  ELSIF p_action = 'toggle_active' THEN
    -- Impede desativar o único superadmin ativo
    SELECT count(*) INTO v_superadmin_count FROM public.admin_profiles WHERE role = 'superadmin' AND active = true;
    IF v_superadmin_count <= 1 AND EXISTS (SELECT 1 FROM public.admin_profiles WHERE id = p_user_id AND role = 'superadmin') THEN
      RAISE EXCEPTION 'Operação bloqueada: não é permitido desativar o único superadministrador ativo.' USING ERRCODE = '23514';
    END IF;

    UPDATE public.admin_profiles
    SET active = COALESCE(p_active, NOT active), updated_at = now()
    WHERE id = p_user_id
    RETURNING * INTO v_target_profile;

    RETURN json_build_object('success', true, 'action', 'toggle_active', 'user', row_to_json(v_target_profile));

  ELSIF p_action = 'delete' THEN
    -- Impede excluir o único superadmin
    SELECT count(*) INTO v_superadmin_count FROM public.admin_profiles WHERE role = 'superadmin' AND active = true;
    IF v_superadmin_count <= 1 AND EXISTS (SELECT 1 FROM public.admin_profiles WHERE id = p_user_id AND role = 'superadmin') THEN
      RAISE EXCEPTION 'Operação bloqueada: não é permitido excluir o único superadministrador ativo.' USING ERRCODE = '23514';
    END IF;

    DELETE FROM public.event_admins WHERE user_id = p_user_id;
    DELETE FROM public.admin_profiles WHERE id = p_user_id;
    DELETE FROM auth.identities WHERE user_id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;

    RETURN json_build_object('success', true, 'action', 'delete', 'id', p_user_id);
  ELSE
    RAISE EXCEPTION 'Ação inválida: %', p_action USING ERRCODE = '22023';
  END IF;
END;
$$;

-- Permissões de execução
REVOKE ALL ON FUNCTION public.admin_manage_profile(text, uuid, text, text, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_manage_profile(text, uuid, text, text, text, boolean, text) TO authenticated;

COMMIT;
