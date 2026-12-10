import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useAdminEvent } from '@/contexts/AdminEventContext';
import { EventService, EventSummary, EventHistoryCheck } from '@/services/eventService';
import { ArenaVoiceService } from '@/services/arenaVoiceService';
import { supabase, isSupabaseConfigured } from '@/supabase/client';
import { EventBannerUpload, ArenaVoiceConfigPanel, validateArenaVoiceFormValues } from '@/components/admin';
import { ArenaLogo } from '@/components/branding';
import { handleUserError, logTechnicalError } from '@/utils/errorHandler';
import {
  Calendar,
  Trophy,
  Plus,
  ArrowRight,
  Edit3,
  Clock,
  Layers,
  AlertCircle,
  CheckCircle2,
  X,
  Radio,
  Lock,
  Archive,
  Save,
  Trash2,
  AlertTriangle,
  ShieldAlert,
  Loader2,
  Armchair,
} from 'lucide-react';

export const AdminEventsPage: React.FC = () => {
  const navigate = useNavigate();
  const { adminUser, role, isSuperadmin } = useAdminAuth();
  const {
    currentEventId,
    selectEvent,
    clearSelectedEvent,
    refreshCurrentEvent,
    authorizationError,
    clearAuthorizationError,
  } = useAdminEvent();

  const [events, setEvents] = useState<EventSummary[]>([]);
  const [arenaFlagsMap, setArenaFlagsMap] = useState<Record<string, { useArenaVoice: boolean; chairsCount: number }>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Estados dos modais de criação e edição
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingEvent, setEditingEvent] = useState<EventSummary | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Estados do modal de exclusão e histórico
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);
  const [eventToDelete, setEventToDelete] = useState<EventSummary | null>(null);
  const [isCheckingHistory, setIsCheckingHistory] = useState<boolean>(false);
  const [deleteHistoryCheck, setDeleteHistoryCheck] = useState<EventHistoryCheck | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Campos do formulário
  const [formName, setFormName] = useState<string>('');
  const [formSubtitle, setFormSubtitle] = useState<string>('');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formEventDate, setFormEventDate] = useState<string>('');
  const [formBannerUrl, setFormBannerUrl] = useState<string>('');
  const [formStatus, setFormStatus] = useState<'draft' | 'active' | 'finished' | 'archived'>('draft');

  // Campos de Configuração Arena Voice (Cadeiras)
  const [formUseArenaVoice, setFormUseArenaVoice] = useState<boolean>(false);
  const [formPopularWeight, setFormPopularWeight] = useState<string>('60');
  const [formArenaWeight, setFormArenaWeight] = useState<string>('40');
  const [formChairsCount, setFormChairsCount] = useState<number>(5);
  const [formChairWeights, setFormChairWeights] = useState<string[]>(['10', '15', '20', '25', '30']);
  const [editArenaLocked, setEditArenaLocked] = useState<boolean>(false);
  const [editResultsPublished, setEditResultsPublished] = useState<boolean>(false);
  const [editControlledOverride, setEditControlledOverride] = useState<boolean>(false);
  const [editAuditReason, setEditAuditReason] = useState<string>('');
  const [editInitialPopularWeight, setEditInitialPopularWeight] = useState<number>(20);
  const [initialArenaSnapshot, setInitialArenaSnapshot] = useState<string>('');
  const [modalFormError, setModalFormError] = useState<string | null>(null);

  const fetchArenaFlags = async () => {
    if (!isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('event_settings')
        .select('event_id, use_arena_voice, chairs_count');
      if (!error && Array.isArray(data)) {
        const map: Record<string, { useArenaVoice: boolean; chairsCount: number }> = {};
        data.forEach((row: any) => {
          map[row.event_id] = {
            useArenaVoice: Boolean(row.use_arena_voice),
            chairsCount: Number(row.chairs_count ?? 0),
          };
        });
        setArenaFlagsMap(map);
      }
    } catch {
      // Silencioso antes da migração
    }
  };

  // Monitora a lista de eventos em tempo real exclusivamente do Supabase (filtrada pelo usuário)
  useEffect(() => {
    setIsLoading(true);
    fetchArenaFlags();
    const unsub = EventService.subscribeToEventsList(
      (eventsList) => {
        setEvents(eventsList);
        setIsLoading(false);
        fetchArenaFlags();
      },
      (err) => {
        setIsLoading(false);
        setErrorMessage(handleUserError(err, { operation: 'Sincronização de Eventos' }));
      },
      adminUser?.uid ? { userId: adminUser.uid, role: role || undefined } : undefined
    );

    return () => unsub();
  }, [adminUser?.uid, role]);

  const openCreateModal = () => {
    if (!isSuperadmin) {
      setErrorMessage('Operação restrita: Apenas o Superadministrador pode cadastrar novos eventos.');
      return;
    }
    setEditingEvent(null);
    setFormName('');
    setFormSubtitle('');
    setFormDescription('');
    setFormEventDate('');
    setFormBannerUrl('');
    setFormStatus('draft');
    setFormUseArenaVoice(false);
    setFormPopularWeight('60');
    setFormArenaWeight('40');
    setFormChairsCount(5);
    setFormChairWeights(['10', '15', '20', '25', '30']);
    setEditArenaLocked(false);
    setEditResultsPublished(false);
    setEditControlledOverride(false);
    setEditAuditReason('');
    setInitialArenaSnapshot('');
    setModalFormError(null);
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const openEditModal = async (ev: EventSummary) => {
    if (!isSuperadmin) {
      setErrorMessage('Operação restrita: Apenas o Superadministrador pode editar informações de eventos.');
      return;
    }
    setEditingEvent(ev);
    setFormName(ev.name);
    setFormSubtitle(ev.subtitle || '');
    setFormDescription(ev.description || '');
    setFormEventDate(ev.eventDate || '');
    setFormBannerUrl(ev.bannerUrl || '');
    setFormStatus(ev.status);
    setFormUseArenaVoice(false);
    setFormPopularWeight('60');
    setFormArenaWeight('40');
    setFormChairsCount(3);
    setFormChairWeights(['10', '20', '30', '20', '20']);
    setEditArenaLocked(false);
    setEditResultsPublished(Boolean(ev.resultsPublished));
    setEditControlledOverride(false);
    setEditAuditReason('');
    setEditInitialPopularWeight(20);
    setInitialArenaSnapshot(JSON.stringify({ useArenaVoice: false }));
    setModalFormError(null);
    setErrorMessage(null);
    setIsModalOpen(true);

    if (ev.id) {
      try {
        const cfg = await ArenaVoiceService.getConfig(ev.id);
        setEditInitialPopularWeight(cfg.popularVoteWeight > 0 ? cfg.popularVoteWeight : 20);
        setFormUseArenaVoice(cfg.useArenaVoice);
        const popStr = String(cfg.useArenaVoice ? cfg.popularVoteWeight : 60);
        const arenaStr = String(cfg.useArenaVoice ? cfg.arenaVoiceWeight : 40);
        const cnt = cfg.useArenaVoice && cfg.chairsCount > 0 ? cfg.chairsCount : 3;
        const weights = ['10', '15', '20', '25', '30'];
        cfg.chairs.forEach((c) => {
          if (c.chairNumber >= 1 && c.chairNumber <= 5) {
            weights[c.chairNumber - 1] = String(c.weight);
          }
        });
        setFormPopularWeight(popStr);
        setFormArenaWeight(arenaStr);
        setFormChairsCount(cnt);
        setFormChairWeights(weights);
        setEditArenaLocked(cfg.isLocked);
        setEditResultsPublished(cfg.resultsPublished);
        setInitialArenaSnapshot(
          cfg.useArenaVoice
            ? JSON.stringify({
                useArenaVoice: true,
                pop: popStr,
                arena: arenaStr,
                cnt,
                weights: weights.slice(0, cnt),
              })
            : JSON.stringify({ useArenaVoice: false })
        );
      } catch {
        // Silencioso se ainda não configurado
      }
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingEvent(null);
  };

  const openDeleteModal = async (ev: EventSummary) => {
    if (!isSuperadmin) {
      setErrorMessage('Você não possui autorização para realizar esta ação.');
      return;
    }
    setEventToDelete(ev);
    setIsDeleteModalOpen(true);
    setIsCheckingHistory(true);
    setDeleteHistoryCheck(null);
    try {
      const history = await EventService.checkEventHistory(ev.id || '');
      setDeleteHistoryCheck(history);
    } catch (err: any) {
      setErrorMessage(handleUserError(err, { operation: 'Verificação de Histórico', eventId: ev.id }));
    } finally {
      setIsCheckingHistory(false);
    }
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setIsDeleteModalOpen(false);
    setEventToDelete(null);
    setDeleteHistoryCheck(null);
  };

  const handleConfirmDelete = async () => {
    if (!isSuperadmin || !eventToDelete?.id) return;

    setIsDeleting(true);
    setErrorMessage(null);
    try {
      const result = await EventService.deleteEvent(eventToDelete.id);

      // Re-sincroniza a listagem diretamente a partir do banco de dados para garantir fidelidade estrita
      try {
        const freshList = await EventService.listEvents(
          adminUser?.uid ? { userId: adminUser.uid, role: role || undefined } : undefined
        );
        setEvents(freshList);
      } catch {
        setEvents((prev) => prev.filter((e) => e.id !== eventToDelete.id));
      }

      if (currentEventId === eventToDelete.id) {
        clearSelectedEvent();
      }
      if (result.alreadyDeleted) {
        setSuccessMessage('O evento não constava mais no sistema e foi removido da sua lista.');
      } else {
        setSuccessMessage('Evento excluído com sucesso!');
      }
      closeDeleteModal();
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setErrorMessage(handleUserError(err, { operation: 'Exclusão de Evento', eventId: eventToDelete.id }));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleArchiveInstead = async () => {
    if (!isSuperadmin || !eventToDelete?.id) return;

    setIsDeleting(true);
    setErrorMessage(null);
    try {
      if (deleteHistoryCheck && deleteHistoryCheck.exists === false) {
        setEvents((prev) => prev.filter((e) => e.id !== eventToDelete.id));
        if (currentEventId === eventToDelete.id) {
          clearSelectedEvent();
        }
        setSuccessMessage('O evento não constava mais no sistema e foi removido da sua lista.');
        closeDeleteModal();
        setTimeout(() => setSuccessMessage(null), 4000);
        return;
      }

      const updated = await EventService.archiveEvent(eventToDelete.id);
      try {
        const freshList = await EventService.listEvents(
          adminUser?.uid ? { userId: adminUser.uid, role: role || undefined } : undefined
        );
        setEvents(freshList);
      } catch {
        setEvents((prev) =>
          prev.map((e) => (e.id === updated.id ? { ...e, ...updated, status: 'finished' } : e))
        );
      }
      setSuccessMessage('Evento arquivado com sucesso!');
      closeDeleteModal();
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setErrorMessage(handleUserError(err, { operation: 'Arquivar Evento', eventId: eventToDelete.id }));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalFormError(null);
    if (!formName.trim()) {
      setModalFormError('O nome oficial do evento é obrigatório.');
      return;
    }

    // Valida configuração do Arena Voice antes de qualquer gravação
    const arenaValidationError = validateArenaVoiceFormValues({
      useArenaVoice: formUseArenaVoice,
      popularVoteWeight: formPopularWeight,
      arenaVoiceWeight: formArenaWeight,
      chairsCount: formChairsCount,
      chairWeights: formChairWeights,
    });

    if (arenaValidationError) {
      setModalFormError(arenaValidationError);
      return;
    }

    const currentSnapshot = formUseArenaVoice
      ? JSON.stringify({
          useArenaVoice: true,
          pop: formPopularWeight,
          arena: formArenaWeight,
          cnt: formChairsCount,
          weights: formChairWeights.slice(0, formChairsCount),
        })
      : JSON.stringify({ useArenaVoice: false });
    const hasArenaChanges = Boolean(editingEvent?.id && initialArenaSnapshot && currentSnapshot !== initialArenaSnapshot);

    if (editingEvent?.id && editArenaLocked && hasArenaChanges) {
      if (!editControlledOverride) {
        setModalFormError(
          'Este evento já possui votos ou marcações de cadeiras. Habilite a Operação Administrativa Controlada para alterar os pesos ou cadeiras.'
        );
        return;
      }
      if (!editAuditReason.trim()) {
        setModalFormError('Informe o motivo da alteração controlada para registro de auditoria.');
        return;
      }
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (editingEvent?.id) {
        // Atualiza evento existente
        const updated = await EventService.updateEvent(editingEvent.id, {
          name: formName.trim(),
          subtitle: formSubtitle.trim(),
          description: formDescription.trim(),
          eventDate: formEventDate || undefined,
          bannerUrl: formBannerUrl.trim(),
          status: formStatus,
        });

        if (hasArenaChanges) {
          await ArenaVoiceService.configureEvent({
            eventId: editingEvent.id,
            useArenaVoice: formUseArenaVoice,
            popularVoteWeight: formUseArenaVoice ? Number(formPopularWeight) : editInitialPopularWeight,
            arenaVoiceWeight: formUseArenaVoice ? Number(formArenaWeight) : 0,
            chairs: formUseArenaVoice
              ? formChairWeights.slice(0, formChairsCount).map((w, idx) => ({
                  chairNumber: idx + 1,
                  label: `Cadeira ${idx + 1}`,
                  weight: Number(w),
                }))
              : [],
            forceRecalculate: editControlledOverride,
            auditReason: editAuditReason,
          });
        }

        if (currentEventId === editingEvent.id) {
          await refreshCurrentEvent();
        }
        await fetchArenaFlags();

        setEvents((prev) =>
          prev.map((e) =>
            e.id === updated.id
              ? { ...e, ...updated }
              : e
          )
        );
        setSuccessMessage('Evento atualizado com sucesso!');
      } else {
        // Cria novo evento
        const created = await EventService.createEvent({
          name: formName.trim(),
          subtitle: formSubtitle.trim(),
          description: formDescription.trim(),
          eventDate: formEventDate || undefined,
          bannerUrl: formBannerUrl.trim(),
          status: formStatus,
        });

        if (formUseArenaVoice && created.id) {
          await ArenaVoiceService.configureEvent({
            eventId: created.id,
            useArenaVoice: true,
            popularVoteWeight: Number(formPopularWeight),
            arenaVoiceWeight: Number(formArenaWeight),
            chairs: formChairWeights.slice(0, formChairsCount).map((w, idx) => ({
              chairNumber: idx + 1,
              label: `Cadeira ${idx + 1}`,
              weight: Number(w),
            })),
          });
        }

        await fetchArenaFlags();

        const summaryItem: EventSummary = {
          ...created,
          projectsCount: 0,
        };
        setEvents((prev) => [summaryItem, ...prev.filter((e) => e.id !== created.id)]);
        setSuccessMessage('Evento criado com sucesso!');
      }

      closeModal();
      setTimeout(() => setSuccessMessage(null), 4000);

      try {
        const freshList = await EventService.listEvents(
          adminUser?.uid ? { userId: adminUser.uid, role: role || undefined } : undefined
        );
        if (freshList) {
          setEvents(freshList);
        }
      } catch (refreshErr) {
        logTechnicalError(refreshErr, { operation: 'Re-sincronização de eventos após salvar' });
      }
    } catch (err: any) {
      const msg =
        err?.message ||
        handleUserError(err, {
          operation: editingEvent?.id ? 'Atualização de Evento' : 'Criação de Evento',
          eventId: editingEvent?.id,
        });
      setModalFormError(msg);
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Ação de entrada: valida permissão e estabelece o evento no contexto
  const handleEnterEvent = async (eventId: string) => {
    const success = await selectEvent(eventId);
    if (success) {
      const eventRole = await EventService.getUserEventRole(
        eventId,
        adminUser?.uid || '',
        role || undefined
      );
      if (eventRole === 'operator') {
        navigate('/admin/votacao');
      } else {
        navigate('/admin/projetos');
      }
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-arena-red/20 text-arena-red border border-arena-red/40 shadow-neon-glow animate-pulse">
            <Radio className="w-3 h-3" />
            <span>Em andamento</span>
          </span>
        );
      case 'finished':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-gray-500/20 text-gray-300 border border-gray-500/30">
            <Lock className="w-3 h-3" />
            <span>Finalizado</span>
          </span>
        );
      case 'archived':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-gray-800 text-gray-400 border border-gray-700">
            <Archive className="w-3 h-3" />
            <span>Arquivado</span>
          </span>
        );
      case 'draft':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-arena-gold/15 text-arena-gold border border-arena-gold/30">
            <Clock className="w-3 h-3" />
            <span>Em preparação</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header da Área: MEUS EVENTOS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-arena-border/60 pb-5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-arena-red/15 text-arena-red border border-arena-red/30 text-xs font-bold uppercase tracking-wider mb-2">
            <Trophy className="w-3.5 h-3.5" />
            <span>Plataforma Multieventos Arena Voice</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight uppercase">
            MEUS <span className="text-arena-red">EVENTOS</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Selecione uma competição para administrar projetos, controlar rodadas de votação e gerar dashboards.
          </p>
        </div>

        {/* Botão + CRIAR NOVO EVENTO (Permitido para superadmin) */}
        {isSuperadmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-5 py-3 rounded-xl bg-gradient-to-r from-arena-red to-[#B3050F] hover:from-[#FF1E27] hover:to-arena-red text-white text-xs font-black uppercase tracking-wider shadow-neon-glow transition-all flex items-center justify-center gap-2 self-start sm:self-auto shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>CRIAR NOVO EVENTO</span>
          </button>
        )}
      </div>

      {/* Banner de Erro de Autorização / Acesso Revogado */}
      {authorizationError && (
        <div className="p-4 rounded-2xl bg-arena-red/20 border border-arena-red/60 text-arena-red text-xs sm:text-sm flex items-center justify-between shadow-neon-glow animate-fade-in">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span className="font-bold">{authorizationError}</span>
          </div>
          <button
            onClick={clearAuthorizationError}
            className="p-1 text-arena-red hover:bg-white/10 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mensagens de Sucesso e Erro */}
      {successMessage && (
        <div className="p-3.5 rounded-xl bg-arena-green/15 border border-arena-green/40 text-arena-green text-xs flex items-center gap-2 animate-fade-in shadow-green-glow">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-arena-red/15 border border-arena-red/40 text-arena-red text-xs flex items-center gap-2 animate-fade-in">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Lista de Eventos (Grid de Cards) */}
      {isLoading ? (
        <div className="py-20 text-center space-y-3">
          <div className="w-12 h-12 rounded-full border-4 border-arena-red border-t-transparent animate-spin mx-auto" />
          <p className="text-xs text-gray-400 font-mono">Carregando informações...</p>
        </div>
      ) : events.length === 0 ? (
        <div className="py-16 text-center space-y-4 bg-arena-card border border-arena-border rounded-3xl p-8">
          <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-arena-gold mx-auto">
            <Trophy className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-lg font-black text-white">Nenhum evento disponível</h3>
            <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
              {isSuperadmin
                ? 'Nenhum evento cadastrado no sistema. Clique em "CRIAR NOVO EVENTO" para iniciar.'
                : 'Você ainda não possui eventos vinculados ao seu perfil administrativo. Solicite autorização ao Superadministrador.'}
            </p>
          </div>
          {isSuperadmin && (
            <button
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-arena-red text-white text-xs font-bold"
            >
              Criar Primeiro Evento
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="bg-arena-card border border-arena-border hover:border-white/20 rounded-3xl p-5 flex flex-col justify-between shadow-xl transition-all group relative overflow-hidden"
            >
              {/* Efeito Glow discreto no topo */}
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-arena-red via-arena-gold to-arena-blue opacity-50 group-hover:opacity-100 transition-opacity" />

              <div className="space-y-4">
                {/* Header do Card: Status e Botão Editar */}
                <div className="flex items-center justify-between gap-2">
                  {getStatusBadge(ev.status)}

                  <div className="flex items-center gap-1.5">
                    {isSuperadmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(ev)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                          title="Editar Informações do Evento"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteModal(ev)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-arena-red/20 text-gray-400 hover:text-arena-red transition-colors"
                          title="Excluir Evento"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Capa / Banner do Evento (se cadastrado) ou Logo Padrão */}
                <div className="relative aspect-video rounded-2xl bg-gradient-to-br from-[#0c182d] via-[#101c30] to-[#070e1a] border border-arena-border/80 overflow-hidden flex items-center justify-center shadow-inner">
                  {ev.bannerUrl ? (
                    <img
                      src={ev.bannerUrl}
                      alt={ev.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="p-4 flex flex-col items-center justify-center text-center">
                      <ArenaLogo variant="textWithSlogan" width={180} />
                      <span className="text-[10px] text-gray-500 font-mono uppercase tracking-wider mt-1">
                        CPTM • Arena Voice
                      </span>
                    </div>
                  )}
                </div>

                {/* Título e Subtítulo */}
                <div className="space-y-1">
                  <h3 className="text-xl font-black text-white group-hover:text-arena-gold transition-colors line-clamp-1">
                    {ev.name}
                  </h3>
                  {ev.subtitle && (
                    <p className="text-xs font-bold text-arena-blueLight line-clamp-1">
                      {ev.subtitle}
                    </p>
                  )}
                  {ev.description && (
                    <p className="text-xs text-gray-400 line-clamp-2 leading-relaxed">
                      {ev.description}
                    </p>
                  )}
                </div>

                {/* Metadados: Data e Contagem de Projetos */}
                <div className="pt-2 border-t border-arena-border/40 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400 font-mono">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-arena-gold" />
                      <span className="font-bold text-gray-200">
                        {ev.projectsCount} {ev.projectsCount === 1 ? 'projeto' : 'projetos'}
                      </span>
                    </div>

                    {ev.id && arenaFlagsMap[ev.id]?.useArenaVoice && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-arena-red/15 text-arena-red border border-arena-red/30">
                        <Armchair className="w-3 h-3" />
                        <span>{arenaFlagsMap[ev.id].chairsCount} cadeiras</span>
                      </span>
                    )}
                  </div>

                  {ev.eventDate && (
                    <div className="flex items-center gap-1 text-[11px]">
                      <Calendar className="w-3 h-3 text-gray-400" />
                      <span>{ev.eventDate}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Ação Principal: ENTRAR NO EVENTO */}
              <div className="pt-5 mt-4 border-t border-arena-border/60">
                <button
                  type="button"
                  onClick={() => handleEnterEvent(ev.id || '')}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-arena-red to-[#B3050F] hover:from-[#FF1E27] hover:to-arena-red text-white text-xs font-black uppercase tracking-wider shadow-neon-glow transition-all flex items-center justify-center gap-2 group-hover:scale-[1.01]"
                >
                  <span>ENTRAR NO EVENTO</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal de Criação / Edição de Evento */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-arena-card border border-arena-border rounded-3xl p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto animate-fade-in">
            {/* Header do Modal */}
            <div className="flex items-center justify-between border-b border-arena-border/60 pb-3 mb-5">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-arena-gold" />
                <h3 className="text-lg font-black text-white">
                  {editingEvent ? 'Editar Evento' : 'Criar Novo Evento'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalFormError && (
              <div className="mb-4 p-3 rounded-xl bg-arena-red/15 border border-arena-red/40 text-arena-red text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalFormError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEvent} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1">
                  Nome Oficial do Evento *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex: Arena Voice 2027"
                  className="w-full bg-arena-black border border-arena-border rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-blue transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1">
                  Subtítulo / Slogan
                </label>
                <input
                  type="text"
                  value={formSubtitle}
                  onChange={(e) => setFormSubtitle(e.target.value)}
                  placeholder="Ex: Mostra de Inovação Ferroviária CPTM"
                  className="w-full bg-arena-black border border-arena-border rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-blue transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1">
                  Descrição
                </label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Descreva o propósito da competição, público-alvo ou detalhes da edição..."
                  className="w-full bg-arena-black border border-arena-border rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-arena-blue transition-colors resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1">
                    Data de Realização
                  </label>
                  <input
                    type="date"
                    value={formEventDate}
                    onChange={(e) => setFormEventDate(e.target.value)}
                    className="w-full bg-arena-black border border-arena-border rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-arena-blue transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-300 mb-1">
                    Status do Evento
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full bg-arena-black border border-arena-border rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-arena-blue transition-colors"
                  >
                    <option value="draft">Em preparação</option>
                    <option value="active">Em andamento</option>
                    <option value="finished">Finalizado</option>
                    <option value="archived">Arquivado</option>
                  </select>
                </div>
              </div>

              {/* Upload de Imagem no Banner do Evento */}
              <EventBannerUpload
                currentBannerUrl={formBannerUrl}
                onBannerUploaded={(url: string) => setFormBannerUrl(url)}
                onBannerRemoved={() => setFormBannerUrl('')}
              />

              {/* Configuração Arena Voice (Cadeiras + Peso Combinado) */}
              <ArenaVoiceConfigPanel
                useArenaVoice={formUseArenaVoice}
                onUseArenaVoiceChange={setFormUseArenaVoice}
                popularVoteWeight={formPopularWeight}
                onPopularVoteWeightChange={setFormPopularWeight}
                arenaVoiceWeight={formArenaWeight}
                onArenaVoiceWeightChange={setFormArenaWeight}
                chairsCount={formChairsCount}
                onChairsCountChange={setFormChairsCount}
                chairWeights={formChairWeights}
                onChairWeightChange={(idx, val) => {
                  setFormChairWeights((prev) => {
                    const next = [...prev];
                    next[idx] = val;
                    return next;
                  });
                }}
                isLocked={Boolean(editingEvent?.id && editArenaLocked)}
                resultsPublished={Boolean(editingEvent?.id && editResultsPublished)}
                allowControlledOverride={Boolean(editingEvent?.id)}
                controlledOverrideEnabled={editControlledOverride}
                onControlledOverrideToggle={setEditControlledOverride}
                auditReason={editAuditReason}
                onAuditReasonChange={setEditAuditReason}
                disabled={isSubmitting}
              />

              <div className="pt-4 border-t border-arena-border/60 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-arena-red to-[#B3050F] hover:from-[#FF1E27] hover:to-arena-red text-white text-xs font-black uppercase tracking-wider shadow-neon-glow transition-all flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSubmitting ? 'Salvando...' : editingEvent ? 'Salvar Alterações' : 'Criar Evento'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Exclusão e Salvaguarda de Histórico */}
      {isDeleteModalOpen && eventToDelete && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-arena-card border border-arena-border rounded-3xl p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto animate-fade-in space-y-5">
            {/* Header do Modal */}
            <div className="flex items-center justify-between border-b border-arena-border/60 pb-3">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-arena-red" />
                <h3 className="text-lg font-black text-white">
                  Exclusão de Evento
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Identificação do Evento */}
            <div className="p-4 rounded-2xl bg-arena-black border border-arena-border/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-arena-gold font-mono">
                  ID: {eventToDelete.id}
                </span>
                {getStatusBadge(eventToDelete.status)}
              </div>
              <h4 className="text-base font-black text-white">
                {eventToDelete.name}
              </h4>
              {eventToDelete.subtitle && (
                <p className="text-xs text-arena-blueLight font-medium">
                  {eventToDelete.subtitle}
                </p>
              )}
              <div className="pt-2 border-t border-arena-border/40 flex items-center gap-4 text-xs text-gray-400 font-mono">
                <span>{eventToDelete.projectsCount} {eventToDelete.projectsCount === 1 ? 'projeto' : 'projetos'}</span>
                {eventToDelete.eventDate && <span>Data: {eventToDelete.eventDate}</span>}
              </div>
            </div>

            {/* Diagnóstico em Tempo Real do Histórico */}
            {isCheckingHistory ? (
              <div className="py-6 text-center space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-arena-red mx-auto" />
                <p className="text-xs text-gray-400 font-mono">
                  Verificando informações vinculadas ao evento...
                </p>
              </div>
            ) : deleteHistoryCheck?.hasHistory ? (
              /* Caso haja histórico de votação: BLOQUEIO DA EXCLUSÃO FÍSICA */
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-arena-gold/10 border border-arena-gold/40 text-arena-gold space-y-2">
                  <div className="flex items-center gap-2 font-black text-sm">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>Exclusão Definitiva Bloqueada</span>
                  </div>
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {deleteHistoryCheck.summary}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div className="p-3 bg-arena-black rounded-xl border border-arena-border">
                    <div className="text-lg font-black text-white">{deleteHistoryCheck.votesCount}</div>
                    <div className="text-[10px] text-gray-400 uppercase">Votos</div>
                  </div>
                  <div className="p-3 bg-arena-black rounded-xl border border-arena-border">
                    <div className="text-lg font-black text-white">{deleteHistoryCheck.roundsCount}</div>
                    <div className="text-[10px] text-gray-400 uppercase">Rodadas</div>
                  </div>
                  <div className="p-3 bg-arena-black rounded-xl border border-arena-border">
                    <div className="text-lg font-black text-white">{deleteHistoryCheck.resultsCount}</div>
                    <div className="text-[10px] text-gray-400 uppercase">Resultados</div>
                  </div>
                </div>

                <p className="text-xs text-gray-400 leading-relaxed">
                  Para retirar o evento de circulação sem apagar histórico de votação nem violar a rastreabilidade da competição, utilize o <strong className="text-white">Arquivamento do Evento</strong>.
                </p>

                <div className="pt-3 border-t border-arena-border/60 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeDeleteModal}
                    disabled={isDeleting}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                  >
                    Fechar
                  </button>

                  <button
                    type="button"
                    onClick={handleArchiveInstead}
                    disabled={isDeleting}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-arena-gold to-[#D4A017] hover:from-[#FFD700] hover:to-arena-gold text-black text-xs font-black uppercase tracking-wider shadow-gold-glow transition-all flex items-center gap-2"
                  >
                    {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
                    <span>{isDeleting ? 'Arquivando...' : 'Arquivar Evento'}</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Caso NÃO haja histórico: EXCLUSÃO SEGURA PERMITIDA */
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-arena-red/10 border border-arena-red/40 text-arena-red space-y-2">
                  <div className="flex items-center gap-2 font-black text-sm">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <span>
                      {deleteHistoryCheck?.exists === false
                        ? 'Evento Não Localizado no Sistema'
                        : 'Confirmação de Exclusão Definitiva'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {deleteHistoryCheck?.exists === false ? (
                      <>Este evento não consta mais no sistema. Confirme para removê-lo da sua listagem.</>
                    ) : (
                      <>Tem certeza de que deseja excluir permanentemente o evento <strong className="text-white">"{eventToDelete.name}"</strong>?</>
                    )}
                  </p>
                  <p className="text-[11px] text-gray-400">
                    {deleteHistoryCheck?.summary || 'Esta operação apagará o evento e suas configurações associadas. A ação é irreversível.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-arena-border/60 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeDeleteModal}
                    disabled={isDeleting}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    disabled={isDeleting}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-arena-red to-[#B3050F] hover:from-[#FF1E27] hover:to-arena-red text-white text-xs font-black uppercase tracking-wider shadow-neon-glow transition-all flex items-center gap-2"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    <span>
                      {isDeleting
                        ? 'Processando...'
                        : deleteHistoryCheck?.exists === false
                        ? 'Remover da Tela'
                        : 'Sim, Excluir Evento'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminEventsPage;
