-- =============================================================================
-- ARENA VOICE — CORREÇÃO CRÍTICA DE SCHEMA: SOBRECARGA AMBÍGUA EM has_event_access
-- =============================================================================
-- Causa Raiz Identificada na Auditoria de Ponta a Ponta:
-- Existiam simultaneamente duas funções has_event_access no schema public:
-- 1) has_event_access(p_event_id text)
-- 2) has_event_access(p_event_id text, p_required_role text DEFAULT 'operator')
-- Como a 2ª possui valor padrão (DEFAULT), uma chamada has_event_access(id) torna-se
-- ambígua no PostgreSQL, disparando erro 42725 (is not unique / PGRST203) e
-- abortando as procedures atômicas open_round, close_round e prepare_next_round.
-- =============================================================================

BEGIN;

-- 1. Remove com segurança a assinatura ambígua legada de 1 parâmetro
DROP FUNCTION IF EXISTS public.has_event_access(text);

-- 2. Garante a assinatura canônica e completa com verificação de papéis (admin / operator / superadmin)
CREATE OR REPLACE FUNCTION public.has_event_access(
  p_event_id text,
  p_required_role text DEFAULT 'operator'
)
RETURNS boolean
LANGUAGE plpgsql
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

  -- 1. Superadmin ativo possui acesso irrestrito universal
  SELECT role, active
  INTO v_global_role, v_global_active
  FROM public.admin_profiles
  WHERE id = v_caller_id;

  IF FOUND AND v_global_active = true AND v_global_role = 'superadmin' THEN
    RETURN true;
  END IF;

  -- 2. Verifica se o usuário possui vínculo com o evento solicitado
  SELECT role
  INTO v_event_role
  FROM public.event_admins
  WHERE event_id = p_event_id
    AND user_id = v_caller_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- 3. Validação conforme o papel mínimo exigido
  IF p_required_role = 'admin' THEN
    RETURN v_event_role = 'admin';
  ELSE
    RETURN v_event_role IN ('admin', 'operator');
  END IF;
END;
$$;

-- 3. Permissões de execução
REVOKE ALL ON FUNCTION public.has_event_access(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_event_access(text, text) TO authenticated, anon;

-- 4. Notificação de recarga imediata do schema cache do PostgREST
NOTIFY pgrst, 'reload schema';

COMMIT;
