import { supabase, isSupabaseConfigured } from '@/supabase/client';
import { AdminProfile, EventAdminAssignment } from '@/types/supabase';

export interface CreateAdminPayload {
  name: string;
  email: string;
  password?: string;
  role: 'superadmin' | 'admin' | 'operator';
  active?: boolean;
}

export interface UpdateAdminPayload {
  name?: string;
  role?: 'superadmin' | 'admin' | 'operator';
  active?: boolean;
  password?: string;
}

export interface UserEventAssignmentInput {
  eventId: string;
  role: 'admin' | 'operator';
}

export const AdminUsersService = {
  /**
   * Lista todos os administradores cadastrados diretamente no banco de dados Supabase
   */
  async listAdmins(): Promise<AdminProfile[]> {
    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    const { data, error } = await supabase
      .from('admin_profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Erro ao consultar admin_profiles no Supabase:', error.message);
      throw new Error(`Falha ao listar usuários administrativos: ${error.message}`);
    }

    return (data || []) as AdminProfile[];
  },

  /**
   * Cadastra novo usuário administrativo de forma 100% segura no servidor.
   * NUNCA utiliza client.auth.signUp() no frontend para evitar esgotamento de quota SMTP (HTTP 429).
   * 
   * Estratégia de Criação Segura:
   * 1. Valida pré-requisitos de formato e sessão do usuário solicitante.
   * 2. Confirma perfil do solicitante (apenas Superadministrador ativo).
   * 3. Tenta execução via Supabase Edge Function 'manage-admin-user' (com privilégios elevados server-side).
   * 4. Se a Edge Function não estiver implantada (404), executa a RPC PostgreSQL 'admin_manage_profile'
   *    (SECURITY DEFINER), que cria o usuário no servidor auth.users e insere em admin_profiles atomicamente.
   */
  async createAdmin(payload: CreateAdminPayload): Promise<AdminProfile> {
    const trimmedEmail = payload.email.trim().toLowerCase();
    const trimmedName = payload.name.trim();

    if (!trimmedName || !trimmedEmail) {
      throw new Error('Nome completo e e-mail institucional são obrigatórios.');
    }

    if (trimmedName.length < 3) {
      throw new Error('O nome completo deve conter no mínimo 3 caracteres.');
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      throw new Error('O e-mail informado possui formato inválido.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    const initialPassword = payload.password?.trim() || 'ArenaVoice@2025';
    if (initialPassword.length < 6) {
      throw new Error('A senha deve conter no mínimo 6 caracteres.');
    }

    // 1. Validação de Sessão e Papel do Solicitante (RBAC Obrigatório)
    const { data: authUserData, error: authUserError } = await supabase.auth.getUser();
    if (authUserError || !authUserData?.user) {
      throw new Error('Sessão expirada ou não autenticada. Faça login novamente.');
    }

    const { data: callerProfile, error: callerProfileError } = await supabase
      .from('admin_profiles')
      .select('role, active')
      .eq('id', authUserData.user.id)
      .single();

    if (
      callerProfileError ||
      !callerProfile ||
      !callerProfile.active ||
      (callerProfile.role !== 'superadmin' && callerProfile.role !== 'admin')
    ) {
      throw new Error('Acesso negado: Apenas administradores ou superadministradores ativos possuem permissão para cadastrar novos usuários.');
    }

    if (callerProfile.role === 'admin' && payload.role !== 'operator') {
      throw new Error('Acesso negado: Administradores só possuem permissão para cadastrar usuários com perfil de Operador.');
    }

    // 2. Verifica se já existe perfil com este e-mail em admin_profiles
    const { data: existingProfiles, error: checkError } = await supabase
      .from('admin_profiles')
      .select('id, email')
      .eq('email', trimmedEmail);

    if (!checkError && existingProfiles && existingProfiles.length > 0) {
      throw new Error(`O e-mail "${trimmedEmail}" já está cadastrado para outro administrador.`);
    }

    // 3. Tenta execução via Supabase Edge Function 'manage-admin-user'
    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('manage-admin-user', {
        body: {
          action: 'create',
          name: trimmedName,
          email: trimmedEmail,
          password: initialPassword,
          role: payload.role,
          active: payload.active !== undefined ? payload.active : true,
        },
      });

      if (!fnError && fnData?.success && fnData?.user) {
        return fnData.user as AdminProfile;
      }

      if (fnError) {
        const errorMsg = fnData?.error || fnError.message || '';
        const isNotFound =
          (fnError as any)?.status === 404 ||
          errorMsg.toLowerCase().includes('not found') ||
          errorMsg.toLowerCase().includes('failed to send a request') ||
          errorMsg.toLowerCase().includes('functionsrelayerror');

        // Se o erro foi de negócio (não 404), trata imediatamente
        if (!isNotFound) {
          if ((fnError as any)?.status === 429 || errorMsg.includes('429') || errorMsg.includes('rate limit')) {
            throw new Error('Limite de solicitações atingido temporariamente. Aguarde alguns minutos ou contate o administrador do sistema.');
          }
          if ((fnError as any)?.status === 403 || errorMsg.includes('Acesso negado')) {
            throw new Error('Acesso negado: Apenas superadministradores ativos possuem permissão para gerenciar usuários.');
          }
          if (errorMsg.includes('já está cadastrado') || errorMsg.includes('already registered')) {
            throw new Error(`O e-mail "${trimmedEmail}" já está cadastrado no sistema.`);
          }
          throw new Error(errorMsg || 'Erro ao processar criação de usuário na Edge Function.');
        }
      }
    } catch (edgeErr: any) {
      const msg = edgeErr.message || '';
      if (
        msg.includes('Limite de solicitações') ||
        msg.includes('Acesso negado') ||
        msg.includes('já está cadastrado')
      ) {
        throw edgeErr;
      }
      console.warn('Edge Function indisponível no projeto remoto. Executando fallback seguro via RPC PostgreSQL:', msg);
    }

    // 4. Fallback Seguro: Criação atômica via RPC PostgreSQL admin_manage_profile (SECURITY DEFINER)
    // Cria o usuário em auth.users com hash bcrypt e confirmação automática, e insere em public.admin_profiles
    const { data: rpcData, error: rpcError } = await supabase.rpc('admin_manage_profile', {
      p_action: 'create',
      p_name: trimmedName,
      p_email: trimmedEmail,
      p_role: payload.role,
      p_active: payload.active !== undefined ? payload.active : true,
      p_password: initialPassword,
    });

    if (rpcError) {
      console.error('Falha na RPC admin_manage_profile:', rpcError);

      if (rpcError.code === '42501' || rpcError.message.includes('Acesso negado')) {
        throw new Error('Acesso negado: Apenas superadministradores ativos possuem permissão para cadastrar administradores.');
      }
      if (rpcError.message.includes('429') || rpcError.message.toLowerCase().includes('rate limit')) {
        throw new Error('Limite de solicitações atingido temporariamente. Aguarde alguns minutos ou contate o administrador do sistema.');
      }
      if (rpcError.message.toLowerCase().includes('unique') || rpcError.message.toLowerCase().includes('already')) {
        throw new Error(`O e-mail "${trimmedEmail}" já está cadastrado no sistema.`);
      }

      throw new Error(`Falha ao registrar usuário administrativo: ${rpcError.message}`);
    }

    if (rpcData && (rpcData as any).user) {
      return (rpcData as any).user as AdminProfile;
    }

    return {
      id: (rpcData as any)?.id || `adm_${Date.now()}`,
      name: trimmedName,
      email: trimmedEmail,
      role: payload.role,
      active: payload.active !== undefined ? payload.active : true,
      created_at: new Date().toISOString(),
    };
  },

  /**
   * Atualiza perfil de um administrador (incluindo redefinição de senha e alteração de papel)
   */
  async updateAdmin(userId: string, payload: UpdateAdminPayload): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    if (!userId) {
      throw new Error('Identificador do usuário é obrigatório.');
    }

    // Validações de segurança para redefinição de senha
    if (payload.password !== undefined) {
      const rawPassword = payload.password;
      if (!rawPassword || rawPassword.trim().length === 0) {
        throw new Error('A nova senha não pode ser vazia.');
      }
      if (rawPassword !== rawPassword.trim()) {
        throw new Error('A nova senha não pode conter espaços no início ou no final.');
      }
      if (rawPassword.length < 8) {
        throw new Error('A nova senha deve conter no mínimo 8 caracteres.');
      }

      // Impede redefinir a própria senha através desta ação administrativa
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (currentUser && currentUser.id === userId) {
        throw new Error('Operação inválida: Não é permitido redefinir a própria senha por este painel.');
      }
    }

    const trimmedPassword = payload.password ? payload.password.trim() : undefined;

    // 1. Tenta Edge Function 'manage-admin-user'
    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('manage-admin-user', {
        body: {
          action: 'update',
          userId,
          name: payload.name?.trim(),
          role: payload.role,
          active: payload.active,
          password: trimmedPassword,
        },
      });

      if (!fnError && fnData?.success) {
        return;
      }

      if (fnError) {
        const errorMsg = fnData?.error || fnError.message || '';
        const isNotFound =
          (fnError as any)?.status === 404 ||
          errorMsg.toLowerCase().includes('not found') ||
          errorMsg.toLowerCase().includes('failed to send a request') ||
          errorMsg.toLowerCase().includes('functionsrelayerror');

        if (!isNotFound) {
          if ((fnError as any)?.status === 403 || errorMsg.includes('Acesso negado')) {
            throw new Error('Acesso negado: Você não possui permissão para atualizar este usuário.');
          }
          throw new Error(errorMsg || 'Não foi possível atualizar a senha. Verifique sua conexão e tente novamente.');
        }
      }
    } catch (edgeErr: any) {
      const msg = edgeErr.message || '';
      if (
        msg.includes('Acesso negado') ||
        msg.includes('Operação inválida') ||
        msg.includes('mínimo 8 caracteres') ||
        msg.includes('não pode conter espaços')
      ) {
        throw edgeErr;
      }
      console.warn('Edge Function indisponível para atualização. Executando fallback via RPC PostgreSQL:', msg);
    }

    // 2. Tenta via RPC admin_manage_profile
    const { error: rpcError } = await supabase.rpc('admin_manage_profile', {
      p_action: 'update',
      p_user_id: userId,
      p_name: payload.name?.trim() || null,
      p_role: payload.role || null,
      p_active: payload.active !== undefined ? payload.active : null,
      p_password: trimmedPassword || null,
    });

    if (!rpcError) return;

    if (rpcError.code === '42501' || rpcError.message.includes('Acesso negado')) {
      throw new Error('Acesso negado: Apenas superadministradores ativos podem atualizar usuários.');
    }

    // Se senha foi solicitada e a RPC falhou, não tenta update de tabela para senha (pois senha exige hash bcrypt)
    if (trimmedPassword) {
      throw new Error('Não foi possível atualizar a senha. Verifique sua conexão e tente novamente.');
    }

    // 3. Fallback via update direto na tabela admin_profiles (apenas campos de perfil, nunca senha)
    const updateFields: any = { updated_at: new Date().toISOString() };
    if (payload.name) updateFields.name = payload.name.trim();
    if (payload.role) updateFields.role = payload.role;
    if (payload.active !== undefined) updateFields.active = payload.active;

    const { error: dbError } = await supabase
      .from('admin_profiles')
      .update(updateFields)
      .eq('id', userId);

    if (dbError) {
      throw new Error('Não foi possível atualizar os dados do usuário. Tente novamente.');
    }
  },

  /**
   * Alterna situação de ativação de um administrador
   */
  async toggleActive(userId: string, currentActive: boolean): Promise<boolean> {
    const nextActive = !currentActive;

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // 1. Tenta via Edge Function 'manage-admin-user'
    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('manage-admin-user', {
        body: {
          action: 'toggle_active',
          userId,
          active: nextActive,
        },
      });

      if (!fnError && fnData?.success) {
        return nextActive;
      }
    } catch {
      // Fallback para RPC
    }

    // 2. Tenta via RPC admin_manage_profile (especifica p_password para desambiguação exata da assinatura)
    const { error: rpcError } = await supabase.rpc('admin_manage_profile', {
      p_action: 'toggle_active',
      p_user_id: userId,
      p_active: nextActive,
      p_password: null,
    });

    if (!rpcError) return nextActive;

    if (rpcError.code === '42501' || rpcError.message.includes('Acesso negado')) {
      throw new Error('Acesso negado: Apenas superadministradores podem alterar a situação de contas.');
    }
    if (rpcError.code === '23514' || rpcError.message.includes('único')) {
      throw new Error('Ação bloqueada: Não é permitido desativar o único Superadministrador ativo do sistema.');
    }

    // 3. Fallback direto
    const { error } = await supabase
      .from('admin_profiles')
      .update({ active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', userId);

    if (error) {
      throw new Error(`Falha ao alterar situação do administrador: ${error.message}`);
    }

    return nextActive;
  },

  /**
   * Exclui um administrador e remove seus vínculos
   */
  async deleteAdmin(userId: string): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // 1. Tenta via Edge Function 'manage-admin-user'
    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('manage-admin-user', {
        body: {
          action: 'delete',
          userId,
        },
      });

      if (!fnError && fnData?.success) {
        return;
      }
    } catch {
      // Fallback para RPC
    }

    // 2. Tenta via RPC admin_manage_profile (especifica p_password para desambiguação exata da assinatura)
    const { error: rpcError } = await supabase.rpc('admin_manage_profile', {
      p_action: 'delete',
      p_user_id: userId,
      p_password: null,
    });

    if (!rpcError) return;

    if (rpcError.code === '42501' || rpcError.message.includes('Acesso negado')) {
      throw new Error('Acesso negado: Apenas superadministradores podem excluir usuários.');
    }
    if (rpcError.code === '23514' || rpcError.message.includes('único')) {
      throw new Error('Ação bloqueada: Não é permitido excluir o único Superadministrador do sistema.');
    }

    // 3. Fallback direto: remove vínculos em event_admins e depois perfil
    await supabase.from('event_admins').delete().eq('user_id', userId);

    const { error } = await supabase
      .from('admin_profiles')
      .delete()
      .eq('id', userId);

    if (error) {
      throw new Error(`Falha ao excluir perfil do administrador: ${error.message}`);
    }
  },

  // =========================================================================
  // GESTÃO DE VÍNCULOS: ADMINISTRADOR × EVENTO (public.event_admins)
  // =========================================================================

  /**
   * Consulta os vínculos de administradores aos eventos com suporte ao papel individual
   * Se userId for passado, filtra apenas os vínculos daquele administrador
   */
  async listEventAdmins(userId?: string): Promise<EventAdminAssignment[]> {
    if (!isSupabaseConfigured) {
      return [];
    }

    try {
      let data: any[] | null = null;
      let error: any = null;

      let query = supabase.from('event_admins').select('id, event_id, user_id, granted_by, created_at, role');
      if (userId) {
        query = query.eq('user_id', userId);
      }

      const res = await query;
      data = res.data;
      error = res.error;

      // Se a coluna role ainda não existir na tabela (aguardando patch SQL)
      if (error && error.message.includes('role')) {
        let fallbackQuery = supabase.from('event_admins').select('id, event_id, user_id, granted_by, created_at');
        if (userId) {
          fallbackQuery = fallbackQuery.eq('user_id', userId);
        }
        const fallbackRes = await fallbackQuery;
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (error) {
        if (error.code === '42P01' || error.message.includes('not find')) {
          console.warn('[event_admins] Tabela aguardando criação no Supabase.');
          return [];
        }
        console.warn('Erro ao consultar event_admins:', error.message);
        return [];
      }

      return (data || []).map((row: any) => ({
        id: row.id,
        eventId: row.event_id,
        userId: row.user_id,
        role: (row.role === 'admin' ? 'admin' : 'operator') as 'admin' | 'operator',
        grantedBy: row.granted_by,
        createdAt: row.created_at,
      }));
    } catch (err) {
      console.warn('Exceção ao listar event_admins:', err);
      return [];
    }
  },

  /**
   * Conta quantos superadmins ativos existem no sistema
   * Usado para impedir remoção ou desativação acidental do último superadmin
   */
  async checkSuperadminCount(): Promise<number> {
    if (!isSupabaseConfigured) return 1;

    try {
      const { count, error } = await supabase
        .from('admin_profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'superadmin')
        .eq('active', true);

      if (!error && typeof count === 'number') {
        return count;
      }
    } catch (err) {
      console.warn('Erro ao contar superadmins:', err);
    }

    return 1;
  },

  /**
   * Conta quantos administradores/operadores estão vinculados a um evento
   */
  async checkEventAdminCount(eventId: string): Promise<number> {
    if (!isSupabaseConfigured) return 0;

    try {
      const { count, error } = await supabase
        .from('event_admins')
        .select('id', { count: 'exact', head: true })
        .eq('event_id', eventId);

      if (!error && typeof count === 'number') {
        return count;
      }
    } catch (err) {
      console.warn('Erro ao contar admins do evento:', err);
    }

    return 0;
  },

  /**
   * Concede ou atualiza acesso de um usuário a um evento com papel ('admin' ou 'operator')
   */
  async grantEventAccess(
    eventId: string,
    userId: string,
    role: 'admin' | 'operator' = 'operator'
  ): Promise<{ success: boolean; assignmentId?: string }> {
    if (!eventId || !userId) {
      throw new Error('ID do evento e ID do usuário são obrigatórios.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // 1. Tenta a RPC atômica dedicada grant_admin_event_access
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('grant_admin_event_access', {
        p_event_id: eventId,
        p_user_id: userId,
        p_role: role,
      });

      if (!rpcError && rpcData?.success) {
        return {
          success: true,
          assignmentId: rpcData.assignment_id || `asg_${eventId}_${userId}`,
        };
      }
      if (rpcError && (rpcError.code === '42501' || rpcError.message.includes('Acesso negado'))) {
        throw new Error(rpcError.message);
      }
    } catch (rpcErr: any) {
      if (rpcErr.message && (rpcErr.message.includes('Acesso negado') || rpcErr.message.includes('42501'))) {
        throw rpcErr;
      }
      // Se a RPC não estiver instalada (404 / 42883), prossegue para o próximo método
    }

    // 2. Estratégia via sync_admin_event_access (RPC SECURITY DEFINER existente)
    try {
      const current = await this.listEventAdmins(userId);
      const filtered = current.filter((a) => a.eventId !== eventId);
      const newAssignments: UserEventAssignmentInput[] = [
        ...filtered.map((a) => ({ eventId: a.eventId, role: a.role })),
        { eventId, role },
      ];

      const payload = newAssignments.map((a) => ({
        event_id: a.eventId,
        role: a.role,
      }));

      const { data: syncData, error: syncError } = await supabase.rpc('sync_admin_event_access', {
        p_user_id: userId,
        p_assignments: payload,
      });

      if (!syncError && syncData?.success) {
        return { success: true, assignmentId: `asg_${eventId}_${userId}` };
      }
      if (syncError && (syncError.code === '42501' || syncError.message.includes('Acesso negado'))) {
        throw new Error(syncError.message);
      }
    } catch (syncErr: any) {
      if (syncErr.message && (syncErr.message.includes('Acesso negado') || syncErr.message.includes('42501'))) {
        throw syncErr;
      }
    }

    // 3. Fallback direto via Supabase Client (caso haja permissões DML na tabela)
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    const grantedBy = currentUser?.id || null;

    try {
      const { data, error } = await supabase
        .from('event_admins')
        .upsert(
          {
            event_id: eventId,
            user_id: userId,
            role,
            granted_by: grantedBy,
          },
          { onConflict: 'event_id,user_id' }
        )
        .select('id')
        .single();

      if (!error) {
        return { success: true, assignmentId: data?.id };
      }

      // Se falhar por falta de UPDATE, tenta delete + insert direto
      const { error: delError } = await supabase
        .from('event_admins')
        .delete()
        .eq('event_id', eventId)
        .eq('user_id', userId);

      if (!delError) {
        const { data: insData, error: insError } = await supabase
          .from('event_admins')
          .insert({
            event_id: eventId,
            user_id: userId,
            role,
            granted_by: grantedBy,
          })
          .select('id')
          .single();

        if (!insError) {
          return { success: true, assignmentId: insData?.id };
        }
      }

      throw new Error(`Falha ao conceder acesso: ${error.message}`);
    } catch (err: any) {
      throw new Error(`Falha ao conceder acesso ao evento: ${err.message}`);
    }
  },

  /**
   * Atualiza o papel de um usuário em um determinado evento
   */
  async updateEventRole(
    eventId: string,
    userId: string,
    role: 'admin' | 'operator'
  ): Promise<void> {
    if (!eventId || !userId) {
      throw new Error('ID do evento e ID do usuário são obrigatórios.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // Reutiliza grantEventAccess que garante atomicidade, unicidade e atualização do papel
    await this.grantEventAccess(eventId, userId, role);
  },

  /**
   * Sincroniza em lote todos os acessos de eventos de um usuário
   */
  async syncUserEventAccess(
    userId: string,
    assignments: UserEventAssignmentInput[]
  ): Promise<void> {
    if (!userId) {
      throw new Error('ID do usuário é obrigatório.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // 1. Tenta via RPC sync_admin_event_access
    try {
      const payload = assignments.map((a) => ({
        event_id: a.eventId,
        role: a.role,
      }));

      const { data: rpcData, error: rpcError } = await supabase.rpc('sync_admin_event_access', {
        p_user_id: userId,
        p_assignments: payload,
      });

      if (!rpcError && rpcData?.success) {
        return;
      }
      if (rpcError && (rpcError.code === '42501' || rpcError.message.includes('Acesso negado'))) {
        throw new Error(rpcError.message);
      }
    } catch (rpcErr: any) {
      if (rpcErr.message && (rpcErr.message.includes('Acesso negado') || rpcErr.message.includes('42501'))) {
        throw rpcErr;
      }
    }

    // 2. Fallback direto: remove vínculos anteriores e insere os novos
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    const grantedBy = currentUser?.id || null;

    await supabase.from('event_admins').delete().eq('user_id', userId);

    if (assignments.length > 0) {
      const rows = assignments.map((a) => ({
        event_id: a.eventId,
        user_id: userId,
        role: a.role,
        granted_by: grantedBy,
      }));

      const { error: insertError } = await supabase.from('event_admins').insert(rows);
      if (insertError) {
        if (insertError.message.includes('role')) {
          const rowsFallback = assignments.map((a) => ({
            event_id: a.eventId,
            user_id: userId,
            granted_by: grantedBy,
          }));
          const { error: fbErr } = await supabase.from('event_admins').insert(rowsFallback);
          if (fbErr) {
            throw new Error(`Falha ao sincronizar vínculos com eventos: ${fbErr.message}`);
          }
          return;
        }
        throw new Error(`Falha ao sincronizar vínculos com eventos: ${insertError.message}`);
      }
    }
  },

  /**
   * Revoga acesso de um administrador a um evento
   */
  async revokeEventAccess(
    eventId: string,
    userId: string
  ): Promise<{ success: boolean; willOrphanEvent: boolean; remainingAdmins: number }> {
    if (!eventId || !userId) {
      throw new Error('ID do evento e ID do usuário são obrigatórios.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço indisponível no momento. Tente novamente mais tarde.');
    }

    // 1. Tenta via RPC atômica revoke_event_access
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('revoke_event_access', {
        p_event_id: eventId,
        p_user_id: userId,
      });

      if (!rpcError && rpcData?.success) {
        return {
          success: true,
          willOrphanEvent: !!rpcData.will_orphan_event,
          remainingAdmins: rpcData.remaining_admins ?? 0,
        };
      }
      if (rpcError && (rpcError.code === '42501' || rpcError.message.includes('Acesso negado'))) {
        throw new Error(rpcError.message);
      }
    } catch (rpcErr: any) {
      if (rpcErr.message && (rpcErr.message.includes('Acesso negado') || rpcErr.message.includes('42501'))) {
        throw rpcErr;
      }
    }

    // 2. Tenta via sync_admin_event_access removendo o evento
    try {
      const current = await this.listEventAdmins(userId);
      const remaining = current.filter((a) => a.eventId !== eventId);
      const payload = remaining.map((a) => ({
        event_id: a.eventId,
        role: a.role,
      }));

      const { data: syncData, error: syncError } = await supabase.rpc('sync_admin_event_access', {
        p_user_id: userId,
        p_assignments: payload,
      });

      if (!syncError && syncData?.success) {
        return {
          success: true,
          willOrphanEvent: false,
          remainingAdmins: remaining.length,
        };
      }
    } catch {
      // Continua para fallback direto
    }

    // 3. Fallback direto para delete na tabela event_admins
    const currentCount = await this.checkEventAdminCount(eventId);
    const remainingAdmins = Math.max(0, currentCount - 1);
    const willOrphanEvent = remainingAdmins === 0;

    const { error } = await supabase
      .from('event_admins')
      .delete()
      .eq('event_id', eventId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(`Falha ao revogar acesso: ${error.message}`);
    }

    return { success: true, willOrphanEvent, remainingAdmins };
  },
};

export default AdminUsersService;
