import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserPlus,
  ShieldCheck,
  UserCheck,
  Search,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  X,
  RefreshCw,
  Mail,
  User,
  Shield,
  Trash2,
  Power,
  Trophy,
  AlertTriangle,
  Check,
  UserX,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AdminActionButton } from '@/components/admin';
import { AdminProfile, EventAdminAssignment } from '@/types/supabase';
import { AdminUsersService, CreateAdminPayload } from '@/services/adminUsersService';
import { EventService, EventSummary } from '@/services/eventService';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { handleUserError } from '@/utils/errorHandler';

export const AdminUsersPage: React.FC = () => {
  const { adminUser, isSuperadmin, isAdmin, isLoading: isAuthLoading } = useAdminAuth();

  const [adminsList, setAdminsList] = useState<AdminProfile[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  // Mapeamento de atribuições de eventos (userId -> EventAdminAssignment[])
  const [allAssignmentsMap, setAllAssignmentsMap] = useState<Record<string, EventAdminAssignment[]>>({});
  const [allEvents, setAllEvents] = useState<EventSummary[]>([]);

  // Eventos gerenciáveis pelo usuário logado (Superadmin: todos; Admin: eventos onde atua como admin)
  const manageableEvents = useMemo(() => {
    if (isSuperadmin) return allEvents;
    const myAssignments = allAssignmentsMap[adminUser?.uid || ''] || [];
    const myAdminEventIds = new Set(
      myAssignments.filter((a) => a.role === 'admin').map((a) => a.eventId)
    );
    return allEvents.filter((ev) => Boolean(ev.id && myAdminEventIds.has(ev.id)));
  }, [isSuperadmin, allEvents, allAssignmentsMap, adminUser?.uid]);

  // Estado do Modal de Criação
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<'superadmin' | 'admin' | 'operator'>('admin');
  const [createActive, setCreateActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleOpenCreateModal = () => {
    setCreateName('');
    setCreateEmail('');
    setCreatePassword('');
    // Superadmin pode escolher qualquer papel; Admin comum cria exclusivamente Operador
    setCreateRole(isSuperadmin ? 'admin' : 'operator');
    setCreateActive(true);
    setIsCreateModalOpen(true);
  };

  // Estado do Modal de Redefinição de Senha
  const [selectedUserForPasswordReset, setSelectedUserForPasswordReset] = useState<AdminProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetPasswordModalError, setResetPasswordModalError] = useState<string | null>(null);

  // Estado do Modal de Vínculo de Eventos
  const [selectedAdminForEvents, setSelectedAdminForEvents] = useState<AdminProfile | null>(null);
  const [adminAssignedRoles, setAdminAssignedRoles] = useState<Map<string, 'admin' | 'operator'>>(new Map());
  const [isLoadingEventsModal, setIsLoadingEventsModal] = useState(false);
  const [eventActionLoading, setEventActionLoading] = useState<string | null>(null);
  const [orphanWarningEvent, setOrphanWarningEvent] = useState<{ id: string; name: string } | null>(null);

  // Carrega a lista de administradores, vínculos existentes e eventos cadastrados
  const loadAdmins = async () => {
    setIsLoading(true);
    setFeedbackError(null);
    try {
      const [data, assignments, events] = await Promise.all([
        AdminUsersService.listAdmins(),
        AdminUsersService.listEventAdmins(),
        EventService.listEvents(),
      ]);

      setAdminsList(data);
      setAllEvents(events);

      const map: Record<string, EventAdminAssignment[]> = {};
      assignments.forEach((asg) => {
        if (!map[asg.userId]) map[asg.userId] = [];
        map[asg.userId].push(asg);
      });
      setAllAssignmentsMap(map);
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Carregar Usuários' }));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const name = createName.trim();
    const email = createEmail.trim().toLowerCase();

    if (!name || !email) {
      setFeedbackError('Nome completo e e-mail institucional são obrigatórios.');
      return;
    }

    if (name.length < 3) {
      setFeedbackError('O nome completo deve conter no mínimo 3 caracteres.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setFeedbackError('Por favor, insira um e-mail válido (ex: usuario@cptm.sp.gov.br).');
      return;
    }

    const passwordToUse = createPassword.trim() || 'ArenaVoice@2025';
    if (passwordToUse.length < 6) {
      setFeedbackError('A senha inicial de acesso deve conter no mínimo 6 caracteres.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (!isSuperadmin && createRole !== 'operator') {
        throw new Error('Acesso negado: Administradores só possuem permissão para cadastrar usuários com perfil Operador.');
      }

      const payload: CreateAdminPayload = {
        name,
        email,
        password: passwordToUse,
        role: createRole,
        active: createActive,
      };

      const created = await AdminUsersService.createAdmin(payload);
      const roleLabel =
        created.role === 'superadmin'
          ? 'Superadministrador'
          : created.role === 'admin'
          ? 'Administrador'
          : 'Operador';

      setFeedbackSuccess(`Usuário "${name}" cadastrado com sucesso com perfil de ${roleLabel}!`);
      setIsCreateModalOpen(false);

      // Limpa formulário
      setCreateName('');
      setCreateEmail('');
      setCreatePassword('');
      setCreateRole(isSuperadmin ? 'admin' : 'operator');
      setCreateActive(true);

      await loadAdmins();
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Cadastrar Usuário' }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenResetPasswordModal = (targetAdmin: AdminProfile) => {
    if (targetAdmin.id === adminUser?.uid) {
      setFeedbackError('Você não pode redefinir a sua própria senha por meio desta ação administrativa.');
      return;
    }

    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSelectedUserForPasswordReset(targetAdmin);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setResetPasswordModalError(null);
  };

  const handleCloseResetPasswordModal = () => {
    if (isResettingPassword) return;
    setSelectedUserForPasswordReset(null);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setResetPasswordModalError(null);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserForPasswordReset) return;

    setResetPasswordModalError(null);

    // Validação 1: Não aceitar campos vazios
    if (!newPassword || !confirmPassword) {
      setResetPasswordModalError('Por favor, preencha a nova senha e a confirmação.');
      return;
    }

    // Validação 2: Não aceitar senhas com espaços no início ou no final
    if (newPassword !== newPassword.trim() || confirmPassword !== confirmPassword.trim()) {
      setResetPasswordModalError('A senha não pode conter espaços no início ou no final.');
      return;
    }

    // Validação 3: Mínimo de 8 caracteres
    if (newPassword.length < 8) {
      setResetPasswordModalError('A nova senha deve conter no mínimo 8 caracteres.');
      return;
    }

    // Validação 4: Exigir confirmação idêntica à nova senha
    if (newPassword !== confirmPassword) {
      setResetPasswordModalError('A confirmação da nova senha não confere. Verifique os campos.');
      return;
    }

    // Validação 5: Proteção de sessão própria
    if (selectedUserForPasswordReset.id === adminUser?.uid) {
      setResetPasswordModalError('Você não pode alterar a sua própria senha por meio desta ação.');
      return;
    }

    setIsResettingPassword(true);
    try {
      await AdminUsersService.updateAdmin(selectedUserForPasswordReset.id, {
        password: newPassword,
      });

      setFeedbackSuccess('Senha do usuário atualizada com sucesso.');
      setSelectedUserForPasswordReset(null);
      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
    } catch (err: any) {
      setResetPasswordModalError(
        'Não foi possível atualizar a senha. Verifique sua conexão e tente novamente.'
      );
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleToggleActive = async (targetAdmin: AdminProfile) => {
    if (targetAdmin.id === adminUser?.uid) {
      setFeedbackError('Você não pode desativar a sua própria conta logada.');
      return;
    }

    // Proteção: Não permite desativar o último superadmin do sistema
    if (targetAdmin.role === 'superadmin' && targetAdmin.active) {
      const superCount = await AdminUsersService.checkSuperadminCount();
      if (superCount <= 1) {
        setFeedbackError('Ação bloqueada: Não é permitido desativar o único Superadministrador ativo do sistema.');
        return;
      }
    }

    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const updatedStatus = await AdminUsersService.toggleActive(targetAdmin.id, targetAdmin.active);
      setFeedbackSuccess(
        `Conta de "${targetAdmin.name}" foi ${updatedStatus ? 'ativada' : 'desativada'} com sucesso.`
      );
      setAdminsList((prev) =>
        prev.map((adm) => (adm.id === targetAdmin.id ? { ...adm, active: updatedStatus } : adm))
      );
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Alternar Status do Usuário' }));
    }
  };

  const handleDeleteAdmin = async (targetAdmin: AdminProfile) => {
    if (targetAdmin.id === adminUser?.uid) {
      setFeedbackError('Você não pode excluir a sua própria conta de superadministrador.');
      return;
    }

    // Proteção: Não permite excluir o último superadmin do sistema
    if (targetAdmin.role === 'superadmin') {
      const superCount = await AdminUsersService.checkSuperadminCount();
      if (superCount <= 1) {
        setFeedbackError('Ação bloqueada: Não é permitido excluir o único Superadministrador do sistema.');
        return;
      }
    }

    if (!window.confirm(`Tem certeza que deseja remover o usuário "${targetAdmin.name}" do sistema?`)) {
      return;
    }

    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      await AdminUsersService.deleteAdmin(targetAdmin.id);
      setFeedbackSuccess(`Usuário "${targetAdmin.name}" removido com sucesso.`);
      setAdminsList((prev) => prev.filter((adm) => adm.id !== targetAdmin.id));
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Excluir Usuário' }));
    }
  };

  // =========================================================================
  // GESTÃO DE ATRIBUIÇÃO DE EVENTOS E PAPÉIS
  // =========================================================================

  const handleOpenEventModal = async (targetAdmin: AdminProfile) => {
    if (!isSuperadmin && targetAdmin.role !== 'operator') {
      setFeedbackError('Acesso restrito: Administradores só podem gerenciar eventos vinculados a usuários com perfil de Operador.');
      return;
    }

    setSelectedAdminForEvents(targetAdmin);
    setIsLoadingEventsModal(true);
    setOrphanWarningEvent(null);

    try {
      const assignments = await AdminUsersService.listEventAdmins(targetAdmin.id);
      const roleMap = new Map<string, 'admin' | 'operator'>();
      assignments.forEach((a) => {
        roleMap.set(a.eventId, a.role || 'operator');
      });
      setAdminAssignedRoles(roleMap);
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Carregar Vínculos de Eventos' }));
    } finally {
      setIsLoadingEventsModal(false);
    }
  };

  const handleCloseEventModal = () => {
    setSelectedAdminForEvents(null);
    setOrphanWarningEvent(null);
    setEventActionLoading(null);
  };

  const handleSetEventRole = async (
    eventId: string,
    eventName: string,
    targetRole: 'admin' | 'operator'
  ) => {
    if (!selectedAdminForEvents) return;

    if (!isSuperadmin && targetRole !== 'operator') {
      setFeedbackError('Acesso negado: Administradores só possuem permissão para vincular Operadores.');
      return;
    }

    setEventActionLoading(eventId);
    setFeedbackError(null);

    try {
      await AdminUsersService.grantEventAccess(eventId, selectedAdminForEvents.id, targetRole);

      setAdminAssignedRoles((prev) => {
        const next = new Map(prev);
        next.set(eventId, targetRole);
        return next;
      });

      // Atualiza o mapa global de vínculos imediatamente
      setAllAssignmentsMap((prev) => {
        const current = prev[selectedAdminForEvents.id] || [];
        const exists = current.find((a) => a.eventId === eventId);
        let updated: EventAdminAssignment[];

        if (exists) {
          updated = current.map((a) =>
            a.eventId === eventId ? { ...a, role: targetRole } : a
          );
        } else {
          updated = [
            ...current,
            {
              id: `asg_${Date.now()}`,
              eventId,
              userId: selectedAdminForEvents.id,
              role: targetRole,
              createdAt: new Date().toISOString(),
            },
          ];
        }

        return {
          ...prev,
          [selectedAdminForEvents.id]: updated,
        };
      });

      // Re-sincroniza silenciosamente com o backend para consistência plena
      AdminUsersService.listEventAdmins().then((assignments) => {
        const map: Record<string, EventAdminAssignment[]> = {};
        assignments.forEach((asg) => {
          if (!map[asg.userId]) map[asg.userId] = [];
          map[asg.userId].push(asg);
        });
        setAllAssignmentsMap(map);
      }).catch(console.warn);

      setFeedbackSuccess(
        `Vínculo salvo com sucesso: "${selectedAdminForEvents.name}" é agora ${
          targetRole === 'admin' ? 'Administrador' : 'Operador'
        } no evento "${eventName}".`
      );
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Vincular Papel no Evento', eventId }));
    } finally {
      setEventActionLoading(null);
    }
  };

  const handleRequestRevokeAccess = async (eventId: string, eventName: string) => {
    if (!selectedAdminForEvents) return;

    setEventActionLoading(eventId);

    try {
      // Checa se este é o único administrador deste evento
      const count = await AdminUsersService.checkEventAdminCount(eventId);
      if (count <= 1) {
        setOrphanWarningEvent({ id: eventId, name: eventName });
        setEventActionLoading(null);
        return;
      }

      await executeRevokeAccess(eventId, eventName);
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Verificar Administradores do Evento', eventId }));
      setEventActionLoading(null);
    }
  };

  const executeRevokeAccess = async (eventId: string, eventName: string) => {
    if (!selectedAdminForEvents) return;

    setEventActionLoading(eventId);
    setOrphanWarningEvent(null);

    try {
      await AdminUsersService.revokeEventAccess(eventId, selectedAdminForEvents.id);

      setAdminAssignedRoles((prev) => {
        const next = new Map(prev);
        next.delete(eventId);
        return next;
      });

      // Atualiza o mapa global de vínculos imediatamente
      setAllAssignmentsMap((prev) => {
        const current = prev[selectedAdminForEvents.id] || [];
        return {
          ...prev,
          [selectedAdminForEvents.id]: current.filter((a) => a.eventId !== eventId),
        };
      });

      // Re-sincroniza silenciosamente com o backend para consistência plena
      AdminUsersService.listEventAdmins().then((assignments) => {
        const map: Record<string, EventAdminAssignment[]> = {};
        assignments.forEach((asg) => {
          if (!map[asg.userId]) map[asg.userId] = [];
          map[asg.userId].push(asg);
        });
        setAllAssignmentsMap(map);
      }).catch(console.warn);

      setFeedbackSuccess(`Vínculo com o evento "${eventName}" removido com sucesso.`);
    } catch (err: any) {
      setFeedbackError(handleUserError(err, { operation: 'Revogar Acesso ao Evento', eventId }));
    } finally {
      setEventActionLoading(null);
    }
  };

  // Filtragem
  const filteredAdmins = adminsList.filter((adm) => {
    const matchesSearch =
      adm.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      adm.email.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesRole = roleFilter === 'all' || adm.role === roleFilter;

    return matchesSearch && matchesRole;
  });

  const totalUsers = adminsList.length;
  const superadminsCount = adminsList.filter((u) => u.role === 'superadmin').length;
  const adminsCount = adminsList.filter((u) => u.role === 'admin').length;
  const operatorsCount = adminsList.filter((u) => u.role === 'operator').length;
  const unassignedCount = adminsList.filter(
    (u) => u.role !== 'superadmin' && (!allAssignmentsMap[u.id] || allAssignmentsMap[u.id].length === 0)
  ).length;

  if (!isAuthLoading && !isSuperadmin && !isAdmin) {
    return (
      <div className="p-8 bg-arena-card border border-arena-border rounded-3xl text-center max-w-xl mx-auto my-12 shadow-2xl">
        <ShieldCheck className="w-12 h-12 text-arena-gold mx-auto mb-4" />
        <h2 className="text-xl font-bold text-white mb-2">Acesso Restrito</h2>
        <p className="text-sm text-gray-400">
          O módulo de Gerenciamento de Usuários é reservado exclusivamente para Administradores e Superadministradores do sistema.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Header com Título e Ação Primária */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-wide">
              {isSuperadmin ? 'Gerenciamento de Administradores' : 'Gerenciamento de Operadores'}
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                isSuperadmin
                  ? 'bg-arena-gold/15 text-arena-gold border border-arena-gold/40'
                  : 'bg-arena-blue/15 text-arena-blue border border-arena-blue/40'
              }`}
            >
              {isSuperadmin ? 'Superadmin' : 'Admin'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            {isSuperadmin
              ? 'Controle de usuários, vínculos de eventos e papéis RBAC (Administrador / Operador)'
              : 'Cadastro e vínculo de operadores aos eventos sob sua administração'}
          </p>
        </div>

        {(isSuperadmin || isAdmin) && (
          <AdminActionButton
            variant="danger"
            onClick={handleOpenCreateModal}
            icon={<UserPlus className="w-4 h-4" />}
            className="py-3 px-5 text-xs font-bold shrink-0"
          >
            {isSuperadmin ? 'Novo Administrador' : 'Novo Operador'}
          </AdminActionButton>
        )}
      </div>

      {/* 2. Feedback de Notificação */}
      {feedbackError && (
        <div className="p-4 rounded-2xl bg-arena-red/15 border border-arena-red/40 text-arena-red text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{feedbackError}</span>
          </div>
          <button
            onClick={() => setFeedbackError(null)}
            className="p-1 text-arena-red hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedbackSuccess && (
        <div className="p-4 rounded-2xl bg-arena-green/15 border border-arena-green/40 text-arena-green text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackSuccess}</span>
          </div>
          <button
            onClick={() => setFeedbackSuccess(null)}
            className="p-1 text-arena-green hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. Cards de Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-400">Total Usuários</span>
            <Users className="w-4 h-4 text-gray-400" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{totalUsers}</div>
          <div className="text-[11px] text-gray-400 mt-1">Perfis cadastrados</div>
        </div>

        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-arena-gold">Superadmins</span>
            <ShieldCheck className="w-4 h-4 text-arena-gold" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{superadminsCount}</div>
          <div className="text-[11px] text-gray-400 mt-1">Acesso universal</div>
        </div>

        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-arena-blue">Administradores</span>
            <Shield className="w-4 h-4 text-arena-blue" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{adminsCount}</div>
          <div className="text-[11px] text-gray-400 mt-1">Gestão de eventos</div>
        </div>

        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-300">Operadores</span>
            <UserCheck className="w-4 h-4 text-gray-300" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{operatorsCount}</div>
          <div className="text-[11px] text-gray-400 mt-1">Controle de palco</div>
        </div>

        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-amber-400">Sem Vínculo</span>
            <UserX className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-300 mt-2">{unassignedCount}</div>
          <div className="text-[11px] text-gray-400 mt-1">Aguardando eventos</div>
        </div>
      </div>

      {/* 4. Barra de Filtro e Busca */}
      <div className="bg-arena-card border border-arena-border rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome ou e-mail..."
            className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-red transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-arena-black border border-arena-border rounded-xl px-3 py-2.5 text-xs text-gray-300 focus:outline-none focus:border-arena-red"
          >
            <option value="all">Todos os Papéis</option>
            <option value="superadmin">Superadministrador</option>
            <option value="admin">Administrador</option>
            <option value="operator">Operador</option>
          </select>

          <button
            onClick={loadAdmins}
            disabled={isLoading}
            className="p-2.5 rounded-xl bg-arena-black border border-arena-border text-gray-400 hover:text-white hover:border-gray-500 transition-colors"
            title="Atualizar lista"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 5. Tabela de Administradores */}
      <div className="bg-arena-card border border-arena-border rounded-3xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-arena-black/60 text-gray-400 uppercase text-[10px] tracking-wider border-b border-arena-border">
              <tr>
                <th className="py-3.5 px-4 sm:px-6">Usuário</th>
                <th className="py-3.5 px-4 sm:px-6">Perfil Global</th>
                <th className="py-3.5 px-4 sm:px-6">Eventos & Papéis Vinculados</th>
                <th className="py-3.5 px-4 sm:px-6">Situação</th>
                <th className="py-3.5 px-4 sm:px-6 hidden lg:table-cell">Cadastro</th>
                <th className="py-3.5 px-4 sm:px-6 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-arena-border/50 text-gray-300">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-500">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto text-arena-red mb-2" />
                    <span>Carregando administradores...</span>
                  </td>
                </tr>
              ) : filteredAdmins.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-500">
                    Nenhum administrador encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredAdmins.map((adm) => {
                  const isCurrentLoggedUser = adm.id === adminUser?.uid;
                  const userAssignments = allAssignmentsMap[adm.id] || [];
                  const isSuper = adm.role === 'superadmin';

                  return (
                    <tr
                      key={adm.id}
                      className="hover:bg-white/[0.02] transition-colors"
                    >
                      {/* Nome e E-mail */}
                      <td className="py-4 px-4 sm:px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-arena-black border border-arena-border flex items-center justify-center text-gray-300 font-bold shrink-0">
                            {adm.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-bold text-white flex items-center gap-1.5">
                              <span>{adm.name}</span>
                              {isCurrentLoggedUser && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-arena-red/20 text-arena-red border border-arena-red/30 font-semibold">
                                  Você
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-gray-400 font-mono flex items-center gap-1 mt-0.5">
                              <Mail className="w-3 h-3 text-gray-500" />
                              <span>{adm.email}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Badge do Papel Global */}
                      <td className="py-4 px-4 sm:px-6">
                        {adm.role === 'superadmin' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-arena-gold/15 text-arena-gold border border-arena-gold/30">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Superadmin
                          </span>
                        ) : adm.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-arena-blue/15 text-arena-blue border border-arena-blue/30">
                            <Shield className="w-3.5 h-3.5" />
                            Administrador
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-gray-500/15 text-gray-300 border border-gray-500/30">
                            <UserCheck className="w-3.5 h-3.5" />
                            Operador
                          </span>
                        )}
                      </td>

                      {/* Eventos Autorizados & Papéis por Evento */}
                      <td className="py-4 px-4 sm:px-6">
                        {isSuper ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-arena-gold/15 text-arena-gold border border-arena-gold/30">
                            <Trophy className="w-3.5 h-3.5" />
                            <span>Global (Todos os Eventos)</span>
                          </span>
                        ) : userAssignments.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEventModal(adm)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition-colors"
                            title="Clique para vincular este usuário a um evento"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                            <span>Sem Eventos Vinculados</span>
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {userAssignments.map((asg) => {
                              const ev = allEvents.find((e) => e.id === asg.eventId);
                              const evName = ev?.name || asg.eventId;
                              const isEvAdmin = asg.role === 'admin';

                              return (
                                <button
                                  key={asg.eventId}
                                  type="button"
                                  onClick={() => handleOpenEventModal(adm)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 transition-colors"
                                  title={`Clique para alterar o papel ou revogar vínculo no evento "${evName}"`}
                                >
                                  <span className="truncate max-w-[130px]">{evName}</span>
                                  <span
                                    className={`text-[9px] uppercase px-1.5 py-0.2 rounded font-black ${
                                      isEvAdmin
                                        ? 'bg-arena-blue/25 text-arena-blue border border-arena-blue/40'
                                        : 'bg-gray-700/60 text-gray-300 border border-gray-600/40'
                                    }`}
                                  >
                                    {isEvAdmin ? 'Admin' : 'Operador'}
                                  </span>
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => handleOpenEventModal(adm)}
                              className="p-1 rounded-lg text-arena-gold hover:text-white hover:bg-white/10 transition-colors text-xs font-bold"
                              title="Gerenciar vínculos deste usuário"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Situação */}
                      <td className="py-4 px-4 sm:px-6">
                        {adm.active ? (
                          <span className="inline-flex items-center gap-1.5 text-arena-green text-xs font-bold">
                            <span className="w-2 h-2 rounded-full bg-arena-green animate-pulse" />
                            Ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-arena-red text-xs font-bold">
                            <span className="w-2 h-2 rounded-full bg-arena-red" />
                            Inativo
                          </span>
                        )}
                      </td>

                      {/* Data de Criação */}
                      <td className="py-4 px-4 sm:px-6 hidden lg:table-cell text-xs text-gray-400">
                        {adm.created_at
                          ? new Date(adm.created_at).toLocaleDateString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })
                          : '—'}
                      </td>

                      {/* Ações */}
                      <td className="py-4 px-4 sm:px-6 text-right">
                        {isSuperadmin ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Gerenciar Eventos Autorizados */}
                            <button
                              type="button"
                              onClick={() => handleOpenEventModal(adm)}
                              title="Gerenciar eventos e papéis vinculados"
                              className="p-2 rounded-xl border border-arena-border text-arena-gold hover:border-arena-gold/50 hover:bg-arena-gold/10 transition-colors"
                            >
                              <Trophy className="w-4 h-4" />
                            </button>

                            {/* Redefinir Senha */}
                            <button
                              type="button"
                              onClick={() => handleOpenResetPasswordModal(adm)}
                              disabled={isCurrentLoggedUser}
                              title={
                                isCurrentLoggedUser
                                  ? 'Você não pode redefinir sua própria senha por este painel'
                                  : 'Redefinir senha de acesso'
                              }
                              className={`p-2 rounded-xl border transition-colors ${
                                isCurrentLoggedUser
                                  ? 'opacity-30 cursor-not-allowed border-arena-border text-gray-600'
                                  : 'border-arena-border text-gray-400 hover:text-arena-blue hover:border-arena-blue/50 hover:bg-arena-blue/10'
                              }`}
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>

                            {/* Alternar Ativo/Inativo */}
                            <button
                              type="button"
                              onClick={() => handleToggleActive(adm)}
                              disabled={isCurrentLoggedUser}
                              title={
                                isCurrentLoggedUser
                                  ? 'Você não pode desativar sua própria conta'
                                  : adm.active
                                  ? 'Desativar acesso'
                                  : 'Ativar acesso'
                              }
                              className={`p-2 rounded-xl border transition-colors ${
                                isCurrentLoggedUser
                                  ? 'opacity-30 cursor-not-allowed border-arena-border text-gray-600'
                                  : adm.active
                                  ? 'border-arena-border text-gray-400 hover:text-arena-red hover:border-arena-red/50'
                                  : 'border-arena-green/30 text-arena-green hover:bg-arena-green/10'
                              }`}
                            >
                              <Power className="w-4 h-4" />
                            </button>

                            {/* Excluir Administrador */}
                            <button
                              type="button"
                              onClick={() => handleDeleteAdmin(adm)}
                              disabled={isCurrentLoggedUser}
                              title={
                                isCurrentLoggedUser
                                  ? 'Você não pode excluir sua própria conta'
                                  : 'Excluir administrador'
                              }
                              className={`p-2 rounded-xl border transition-colors ${
                                isCurrentLoggedUser
                                  ? 'opacity-30 cursor-not-allowed border-arena-border text-gray-600'
                                  : 'border-arena-border text-gray-400 hover:text-arena-red hover:border-arena-red/50 hover:bg-arena-red/10'
                              }`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ) : isAdmin ? (
                          adm.role === 'operator' ? (
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Gerenciar Eventos Autorizados (apenas eventos administrados pelo admin) */}
                              <button
                                type="button"
                                onClick={() => handleOpenEventModal(adm)}
                                title="Gerenciar eventos vinculados a este operador"
                                className="p-2 rounded-xl border border-arena-border text-arena-gold hover:border-arena-gold/50 hover:bg-arena-gold/10 transition-colors"
                              >
                                <Trophy className="w-4 h-4" />
                              </button>

                              {/* Redefinir Senha */}
                              <button
                                type="button"
                                onClick={() => handleOpenResetPasswordModal(adm)}
                                title="Redefinir senha do operador"
                                className="p-2 rounded-xl border border-arena-border text-gray-400 hover:text-arena-blue hover:border-arena-blue/50 hover:bg-arena-blue/10 transition-colors"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>

                              {/* Alternar Ativo/Inativo */}
                              <button
                                type="button"
                                onClick={() => handleToggleActive(adm)}
                                title={adm.active ? 'Desativar operador' : 'Ativar operador'}
                                className={`p-2 rounded-xl border transition-colors ${
                                  adm.active
                                    ? 'border-arena-border text-gray-400 hover:text-arena-red hover:border-arena-red/50'
                                    : 'border-arena-green/30 text-arena-green hover:bg-arena-green/10'
                                }`}
                              >
                                <Power className="w-4 h-4" />
                              </button>

                              {/* Excluir Operador */}
                              <button
                                type="button"
                                onClick={() => handleDeleteAdmin(adm)}
                                title="Remover operador"
                                className="p-2 rounded-xl border border-arena-border text-gray-400 hover:text-arena-red hover:border-arena-red/50 hover:bg-arena-red/10 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-gray-500 italic">
                              Gerenciado pelo Superadmin
                            </span>
                          )
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. Modal de Cadastro de Novo Administrador */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-arena-card border border-arena-border rounded-3xl p-6 sm:p-8 shadow-2xl relative">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => !isSubmitting && setIsCreateModalOpen(false)}
              className="absolute right-4 top-4 text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 mb-2 text-arena-red">
              <UserPlus className="w-5 h-5" />
              <h3 className="text-lg font-black text-white">
                {isSuperadmin ? 'Cadastrar Administrador' : 'Cadastrar Operador'}
              </h3>
            </div>

            <p className="text-xs text-gray-400 mb-6">
              {isSuperadmin
                ? 'Crie a conta de acesso e defina o perfil institucional do usuário'
                : 'Crie uma conta com perfil de Operador para os eventos sob sua administração'}
            </p>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              {/* Nome Completo */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  Nome Completo
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={createName}
                    disabled={isSubmitting}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Ex: Carlos Eduardo Silveira"
                    required
                    className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-3.5 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-red transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* E-mail Institucional */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  E-mail Institucional
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={createEmail}
                    disabled={isSubmitting}
                    onChange={(e) => setCreateEmail(e.target.value)}
                    placeholder="operador@cptm.sp.gov.br"
                    required
                    className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-3.5 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-red transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Senha Inicial */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  Senha Inicial de Acesso
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={createPassword}
                    disabled={isSubmitting}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    placeholder="ArenaVoice@2025"
                    className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-3.5 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-red transition-colors font-mono disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
                <span className="text-[10px] text-gray-500 mt-1 block">
                  Se omitida, será atribuída a senha padrão provisória &ldquo;ArenaVoice@2025&rdquo;.
                </span>
              </div>

              {/* Nível de Acesso (Papel Global) */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  Perfil Global
                </label>
                {isSuperadmin ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setCreateRole('superadmin')}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                        createRole === 'superadmin'
                          ? 'bg-arena-gold/15 border-arena-gold text-white shadow-yellow-glow'
                          : 'bg-arena-black border-arena-border text-gray-400 hover:border-gray-500'
                      }`}
                    >
                      <span className="text-xs font-black uppercase text-arena-gold">Superadmin</span>
                      <span className="text-[10px] text-gray-400 mt-1 leading-tight">
                        Acesso total, usuários e configs
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setCreateRole('admin')}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                        createRole === 'admin'
                          ? 'bg-arena-blue/15 border-arena-blue text-white shadow-blue-glow'
                          : 'bg-arena-black border-arena-border text-gray-400 hover:border-gray-500'
                      }`}
                    >
                      <span className="text-xs font-black uppercase text-arena-blue">Administrador</span>
                      <span className="text-[10px] text-gray-400 mt-1 leading-tight">
                        Projetos e critérios nos eventos vinculados
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setCreateRole('operator')}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                        createRole === 'operator'
                          ? 'bg-gray-400/20 border-gray-300 text-white'
                          : 'bg-arena-black border-arena-border text-gray-400 hover:border-gray-500'
                      }`}
                    >
                      <span className="text-xs font-black uppercase text-gray-300">Operador</span>
                      <span className="text-[10px] text-gray-400 mt-1 leading-tight">
                        Controle de votação e telão nos eventos vinculados
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-arena-black border border-arena-border flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-white block uppercase">Operador</span>
                      <span className="text-[11px] text-gray-400">
                        Como Administrador, você pode cadastrar usuários com perfil Operador para os eventos que administra.
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase bg-gray-700 text-gray-200">
                      Operador
                    </span>
                  </div>
                )}
              </div>

              {/* Situação da Conta */}
              <div className="pt-1 flex items-center justify-between p-3 rounded-xl bg-arena-black border border-arena-border">
                <div>
                  <span className="text-xs font-bold text-white block">Situação da Conta</span>
                  <span className="text-[10px] text-gray-400">
                    {createActive ? 'Conta ativa e liberada para login imediato' : 'Conta suspensa'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setCreateActive((prev) => !prev)}
                  className={`w-12 h-6 rounded-full transition-colors relative p-0.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                    createActive ? 'bg-arena-green' : 'bg-gray-700'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white block transition-transform ${
                      createActive ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Botões do Formulário */}
              <div className="flex items-center gap-3 pt-4">
                <AdminActionButton
                  type="button"
                  variant="secondary"
                  disabled={isSubmitting}
                  onClick={() => !isSubmitting && setIsCreateModalOpen(false)}
                  className="w-1/2 py-3 text-xs"
                >
                  Cancelar
                </AdminActionButton>

                <AdminActionButton
                  type="submit"
                  variant="danger"
                  isLoading={isSubmitting}
                  disabled={isSubmitting}
                  className="w-1/2 py-3 text-xs"
                >
                  {isSubmitting ? 'Cadastrando...' : 'Cadastrar Administrador'}
                </AdminActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Modal de Gerenciamento de Vínculo de Eventos & Papéis RBAC */}
      {selectedAdminForEvents && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-arena-card border border-arena-border rounded-3xl p-6 sm:p-8 shadow-2xl relative max-h-[90vh] flex flex-col">
            <button
              type="button"
              onClick={handleCloseEventModal}
              className="absolute right-4 top-4 text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 mb-1 text-arena-gold">
              <Trophy className="w-5 h-5" />
              <h3 className="text-lg font-black text-white">Vínculo de Eventos e Papéis</h3>
            </div>

            <div className="text-xs text-gray-400 mb-4 flex items-center gap-2 flex-wrap">
              <span>Usuário:</span>
              <span className="font-bold text-white">{selectedAdminForEvents.name}</span>
              <span className="text-gray-500 font-mono">({selectedAdminForEvents.email})</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-arena-blue/20 text-arena-blue border border-arena-blue/40">
                Perfil Global: {selectedAdminForEvents.role}
              </span>
            </div>

            {/* Aviso de Superadmin com acesso irrestrito */}
            {selectedAdminForEvents.role === 'superadmin' ? (
              <div className="p-4 rounded-2xl bg-arena-gold/10 border border-arena-gold/30 text-arena-gold text-xs space-y-1 mb-4">
                <div className="font-bold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Acesso Universal Automático</span>
                </div>
                <p className="text-gray-300">
                  Superadministradores possuem autorização irrestrita na plataforma. Não é necessário vincular eventos individualmente.
                </p>
              </div>
            ) : (
              <p className="text-xs text-gray-400 mb-4">
                Selecione os eventos aos quais <strong>{selectedAdminForEvents.name}</strong> terá acesso e escolha se atuará como <strong>Administrador</strong> ou <strong>Operador</strong> em cada um.
              </p>
            )}

            {/* Aviso de Alerta de Evento Órfão */}
            {orphanWarningEvent && (
              <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs space-y-2 mb-4 animate-fade-in">
                <div className="font-bold flex items-center gap-2 text-amber-400">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Atenção: Evento Ficará Sem Administrador</span>
                </div>
                <p>
                  O evento <strong>&ldquo;{orphanWarningEvent.name}&rdquo;</strong> não possui nenhum outro administrador vinculado. Se revogar este acesso, nenhum operador ou administrador poderá gerenciar o evento até que um novo vínculo seja concedido.
                </p>
                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => executeRevokeAccess(orphanWarningEvent.id, orphanWarningEvent.name)}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-black font-bold text-xs"
                  >
                    Confirmar Revogação Mesmo Assim
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrphanWarningEvent(null)}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-200 font-bold text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* Lista de Eventos com Status de Vínculo e Seletor de Papel */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {isLoadingEventsModal ? (
                <div className="py-12 text-center text-gray-500">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-arena-gold mb-2" />
                  <span>Carregando eventos do sistema...</span>
                </div>
              ) : manageableEvents.length === 0 ? (
                <div className="py-12 text-center text-gray-400 space-y-2">
                  <AlertCircle className="w-8 h-8 mx-auto text-gray-500" />
                  <p className="text-sm font-semibold">
                    {isSuperadmin
                      ? 'Nenhum evento cadastrado no sistema.'
                      : 'Você não possui atribuição de Administrador em nenhum evento cadastrado no momento.'}
                  </p>
                </div>
              ) : (
                manageableEvents.map((ev) => {
                  const eventId = ev.id || '';
                  const assignedRole = adminAssignedRoles.get(eventId);
                  const isAssigned = Boolean(assignedRole);
                  const isActionLoading = eventActionLoading === eventId;
                  const isSuper = selectedAdminForEvents.role === 'superadmin';

                  return (
                    <div
                      key={eventId}
                      className={`p-4 rounded-2xl border transition-all flex flex-col gap-3 ${
                        isAssigned
                          ? 'bg-arena-green/5 border-arena-green/30'
                          : 'bg-arena-black/40 border-arena-border'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-bold text-white">{ev.name}</h4>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                ev.status === 'active'
                                  ? 'bg-arena-red/20 text-arena-red border border-arena-red/40'
                                  : 'bg-gray-800 text-gray-400'
                              }`}
                            >
                              {ev.status === 'active'
                                ? 'Ao Vivo'
                                : ev.status === 'finished'
                                ? 'Finalizado'
                                : 'Em Preparação'}
                            </span>
                          </div>
                          {ev.subtitle && <p className="text-xs text-gray-400">{ev.subtitle}</p>}
                          <div className="text-[11px] text-gray-500 font-mono">
                            ID: {eventId}
                          </div>
                        </div>

                        {/* Status de Vínculo */}
                        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                          {isSuper ? (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-arena-gold/15 text-arena-gold border border-arena-gold/30 text-xs font-bold">
                              <Check className="w-3.5 h-3.5" />
                              Acesso Universal
                            </span>
                          ) : isAssigned ? (
                            <button
                              type="button"
                              onClick={() => handleRequestRevokeAccess(eventId, ev.name)}
                              disabled={isActionLoading}
                              className="px-3 py-1.5 rounded-xl bg-arena-red/15 hover:bg-arena-red/25 text-arena-red border border-arena-red/40 text-xs font-bold transition-all flex items-center gap-1.5"
                            >
                              {isActionLoading ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <X className="w-3.5 h-3.5" />
                              )}
                              <span>Remover Vínculo</span>
                            </button>
                          ) : isSuperadmin ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSetEventRole(eventId, ev.name, 'admin')}
                                disabled={isActionLoading}
                                className="px-3 py-1.5 rounded-xl bg-arena-blue/15 hover:bg-arena-blue/25 text-arena-blue border border-arena-blue/40 text-xs font-bold transition-all flex items-center gap-1.5"
                              >
                                {isActionLoading ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Shield className="w-3.5 h-3.5" />
                                )}
                                <span>Vincular como Admin</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetEventRole(eventId, ev.name, 'operator')}
                                disabled={isActionLoading}
                                className="px-3 py-1.5 rounded-xl bg-gray-500/15 hover:bg-gray-500/25 text-gray-200 border border-gray-500/40 text-xs font-bold transition-all flex items-center gap-1.5"
                              >
                                {isActionLoading ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="w-3.5 h-3.5" />
                                )}
                                <span>Vincular como Operador</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetEventRole(eventId, ev.name, 'operator')}
                              disabled={isActionLoading}
                              className="px-3 py-1.5 rounded-xl bg-gray-500/15 hover:bg-gray-500/25 text-gray-200 border border-gray-500/40 text-xs font-bold transition-all flex items-center gap-1.5"
                            >
                              {isActionLoading ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                              <span>Vincular como Operador</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Seletor de Papel no Evento (Quando Vinculado) - Superadmin apenas */}
                      {!isSuper && isAssigned && isSuperadmin && (
                        <div className="pt-2 border-t border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-black/20 p-2.5 rounded-xl">
                          <div className="text-xs text-gray-400">
                            Papel ativo neste evento:{' '}
                            <strong className="text-white uppercase font-bold">
                              {assignedRole === 'admin' ? 'Administrador' : 'Operador'}
                            </strong>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-gray-500 uppercase font-bold">Alterar:</span>
                            <button
                              type="button"
                              onClick={() => handleSetEventRole(eventId, ev.name, 'admin')}
                              disabled={isActionLoading || assignedRole === 'admin'}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                                assignedRole === 'admin'
                                  ? 'bg-arena-blue text-white shadow-blue-glow'
                                  : 'bg-white/5 hover:bg-white/10 text-gray-400 border border-white/10'
                              }`}
                            >
                              <Shield className="w-3 h-3" />
                              <span>Admin</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetEventRole(eventId, ev.name, 'operator')}
                              disabled={isActionLoading || assignedRole === 'operator'}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                                assignedRole === 'operator'
                                  ? 'bg-gray-600 text-white'
                                  : 'bg-white/5 hover:bg-white/10 text-gray-400 border border-white/10'
                              }`}
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Operador</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-4 border-t border-arena-border/60 mt-4 flex justify-end">
              <button
                type="button"
                onClick={handleCloseEventModal}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Modal de Redefinição de Senha de Usuários */}
      {selectedUserForPasswordReset && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-arena-card border border-arena-blue/40 rounded-3xl p-6 sm:p-8 shadow-2xl relative transition-all">
            {/* Botão Fechar */}
            <button
              type="button"
              disabled={isResettingPassword}
              onClick={handleCloseResetPasswordModal}
              className="absolute right-4 top-4 text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Cabeçalho */}
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-2xl bg-arena-blue/15 border border-arena-blue/30 flex items-center justify-center text-arena-blue shrink-0 shadow-sm">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">Redefinir senha</h3>
                <p className="text-xs text-gray-400">Defina uma nova credencial de acesso para o usuário</p>
              </div>
            </div>

            {/* Identificação do Usuário Selecionado */}
            <div className="my-5 p-3.5 rounded-2xl bg-arena-black/70 border border-arena-border/80 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400 font-semibold shrink-0">Usuário:</span>
                <span className="text-white font-bold truncate max-w-[240px]">
                  {selectedUserForPasswordReset.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400 font-semibold shrink-0">E-mail:</span>
                <span className="text-gray-300 font-mono text-[11px] truncate max-w-[240px]">
                  {selectedUserForPasswordReset.email}
                </span>
              </div>
            </div>

            {/* Feedback de Erro do Modal */}
            {resetPasswordModalError && (
              <div className="mb-4 p-3 rounded-xl bg-arena-red/15 border border-arena-red/40 text-arena-red text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{resetPasswordModalError}</span>
              </div>
            )}

            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              {/* Campo 1 — Nova Senha */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  Nova Senha
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    disabled={isResettingPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Digite a nova senha"
                    autoFocus
                    required
                    className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-10 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-blue transition-colors font-mono disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={isResettingPassword}
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1 rounded transition-colors disabled:opacity-30"
                    title={showNewPassword ? 'Ocultar senha' : 'Exibir senha'}
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Requisitos da Senha */}
                <div className="mt-1.5 flex items-center justify-between text-[10px]">
                  <span
                    className={
                      newPassword.length === 0
                        ? 'text-gray-500'
                        : newPassword.length >= 8
                        ? 'text-arena-green font-semibold'
                        : 'text-amber-400 font-semibold'
                    }
                  >
                    • Mínimo de 8 caracteres {newPassword.length > 0 && `(${newPassword.length}/8)`}
                  </span>
                  {newPassword.length > 0 && (newPassword.startsWith(' ') || newPassword.endsWith(' ')) && (
                    <span className="text-arena-red font-semibold">Sem espaços nas pontas</span>
                  )}
                </div>
              </div>

              {/* Campo 2 — Confirmar Nova Senha */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1.5">
                  Confirmar Nova Senha
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    disabled={isResettingPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirme a nova senha"
                    required
                    className="w-full bg-arena-black border border-arena-border rounded-xl pl-10 pr-10 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-blue transition-colors font-mono disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={isResettingPassword}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1 rounded transition-colors disabled:opacity-30"
                    title={showConfirmPassword ? 'Ocultar senha' : 'Exibir senha'}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Validador de Coincidência */}
                {confirmPassword.length > 0 && (
                  <div className="mt-1.5 text-[10px]">
                    {confirmPassword === newPassword ? (
                      <span className="text-arena-green font-bold flex items-center gap-1">
                        <Check className="w-3 h-3" /> Senhas coincidem
                      </span>
                    ) : (
                      <span className="text-arena-red font-bold">
                        As senhas não coincidem
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Botões de Ação */}
              <div className="flex items-center gap-3 pt-3">
                <AdminActionButton
                  type="button"
                  variant="secondary"
                  disabled={isResettingPassword}
                  onClick={handleCloseResetPasswordModal}
                  className="w-1/2 py-3 text-xs"
                >
                  Cancelar
                </AdminActionButton>

                <AdminActionButton
                  type="submit"
                  variant="danger"
                  isLoading={isResettingPassword}
                  disabled={isResettingPassword}
                  className="w-1/2 py-3 text-xs"
                >
                  {isResettingPassword ? 'Atualizando senha...' : 'Redefinir Senha'}
                </AdminActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminUsersPage;
