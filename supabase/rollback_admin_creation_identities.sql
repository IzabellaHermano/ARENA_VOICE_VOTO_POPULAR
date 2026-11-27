-- =============================================================================
-- ARENA VOICE — VOTO POPULAR
-- ROLLBACK DO PATCH: GESTÃO DE USUÁRIOS E IDENTIDADES DE AUTENTICAÇÃO
-- =============================================================================

BEGIN;

-- Restaura a função anterior de 7 parâmetros conforme etapa2_rbac_patch.sql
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
          raw_user_meta_data = jsonb_build_object('name', p_name, 'role', p_role)
      WHERE id = v_new_id;
    ELSE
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
        raw_app_meta_data,
        raw_user_meta_data,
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
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('name', p_name, 'role', p_role),
        now(),
        now()
      );
    END IF;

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
    SELECT count(*) INTO v_superadmin_count FROM public.admin_profiles WHERE role = 'superadmin' AND active = true;
    IF v_superadmin_count <= 1 AND EXISTS (SELECT 1 FROM public.admin_profiles WHERE id = p_user_id AND role = 'superadmin') THEN
      RAISE EXCEPTION 'Operação bloqueada: não é permitido excluir o único superadministrador ativo.' USING ERRCODE = '23514';
    END IF;

    DELETE FROM public.event_admins WHERE user_id = p_user_id;
    DELETE FROM public.admin_profiles WHERE id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;

    RETURN json_build_object('success', true, 'action', 'delete', 'id', p_user_id);
  ELSE
    RAISE EXCEPTION 'Ação inválida: %', p_action USING ERRCODE = '22023';
  END IF;
END;
$$;

COMMIT;
