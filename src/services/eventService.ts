import { supabase, isSupabaseConfigured } from '@/supabase/client';
import {
  EventDocument,
  ProjectDocument,
  RoundDocument,
  ResultDocument,
  generateDeterministicVoteId,
} from '@/types';
import { calculateApprovalStats, ApprovalStats } from '@/utils/approvalCalculator';
import { QuestionService } from './questionService';
import { logTechnicalError, formatUserErrorMessage } from '@/utils/errorHandler';

export type { ApprovalStats };

export const DEFAULT_EVENT_ID = 'arena-voice-2026';

export interface SubmitVotePayload {
  eventId: string;
  roundId: string;
  projectId: string;
  innovation?: number;
  impact?: number;
  development?: number;
  answers?: Array<{ questionId: string; score: number }>;
}

export interface CreateEventPayload {
  id?: string;
  name: string;
  subtitle?: string;
  description?: string;
  eventDate?: string;
  bannerUrl?: string;
  status?: 'draft' | 'active' | 'finished' | 'archived';
}

export interface UpdateEventPayload {
  name?: string;
  subtitle?: string;
  description?: string;
  eventDate?: string;
  bannerUrl?: string;
  status?: 'draft' | 'active' | 'finished' | 'archived';
  resultsPublished?: boolean;
}

export interface EventSummary extends EventDocument {
  projectsCount: number;
}

export interface CreateProjectPayload {
  id?: string;
  eventId?: string;
  name: string;
  category?: string;
  description?: string;
  bannerUrl?: string;
  order?: number;
  active?: boolean;
  status?: 'active' | 'inactive' | 'draft';
}

export interface UpdateProjectPayload {
  name?: string;
  category?: string;
  description?: string;
  bannerUrl?: string;
  order?: number;
  active?: boolean;
  status?: 'active' | 'inactive' | 'draft';
}

export interface ProjectHistoryCheck {
  hasHistory: boolean;
  canDelete: boolean;
  roundsCount: number;
  votesCount: number;
  resultsCount: number;
  summary: string;
}

export interface EventHistoryCheck {
  hasHistory: boolean;
  canDelete: boolean;
  exists?: boolean;
  projectsCount: number;
  roundsCount: number;
  votesCount: number;
  resultsCount: number;
  summary: string;
}

export interface DeleteEventResult {
  success: boolean;
  id: string;
  alreadyDeleted?: boolean;
}

export type Unsubscribe = () => void;

function encodeEventMeta(
  description: string,
  meta: { bannerUrl?: string; subtitle?: string; eventDate?: string }
): string {
  let existingMeta: any = {};
  let cleanDesc = description || '';
  const match = cleanDesc.match(/<!--arena-meta:(\{.*?\})-->/s);
  if (match) {
    try {
      existingMeta = JSON.parse(match[1]);
      cleanDesc = cleanDesc.replace(/<!--arena-meta:\{.*?\}-->/s, '').trim();
    } catch {}
  }
  const mergedMeta = { ...existingMeta };
  if (meta.bannerUrl !== undefined) mergedMeta.bannerUrl = meta.bannerUrl;
  if (meta.subtitle !== undefined) mergedMeta.subtitle = meta.subtitle;
  if (meta.eventDate !== undefined) mergedMeta.eventDate = meta.eventDate;

  if (!mergedMeta.bannerUrl) delete mergedMeta.bannerUrl;
  if (!mergedMeta.subtitle) delete mergedMeta.subtitle;
  if (!mergedMeta.eventDate) delete mergedMeta.eventDate;

  if (Object.keys(mergedMeta).length > 0) {
    return `${cleanDesc} <!--arena-meta:${JSON.stringify(mergedMeta)}-->`.trim();
  }
  return cleanDesc;
}

// Utilitários de mapeamento entre colunas do PostgreSQL (snake_case) e Interfaces TypeScript (camelCase)
function mapEventRow(row: any): EventDocument {
  let description = row.description || '';
  let subtitle = row.subtitle || '';
  let eventDate = row.event_date || null;
  let bannerUrl = row.banner_url || '';

  // Decodifica metadados incorporados na descrição (persistência resiliente de banner, subtitle e data)
  const metaMatch = description.match(/<!--arena-meta:(\{.*?\})-->/s);
  if (metaMatch) {
    try {
      const meta = JSON.parse(metaMatch[1]);
      if (!bannerUrl && meta.bannerUrl) bannerUrl = meta.bannerUrl;
      if (!subtitle && meta.subtitle) subtitle = meta.subtitle;
      if (!eventDate && meta.eventDate) eventDate = meta.eventDate;
      description = description.replace(/<!--arena-meta:\{.*?\}-->/s, '').trim();
    } catch (err) {
      console.warn('Aviso ao decodificar metadados do evento:', err);
    }
  }

  return {
    id: row.id,
    name: row.name,
    description,
    subtitle,
    eventDate,
    bannerUrl,
    status: row.status,
    currentRoundId: row.current_round_id || null,
    currentProjectId: row.current_project_id || null,
    resultsPublished: row.results_published ?? false,
    createdAt: { seconds: Math.floor(new Date(row.created_at || Date.now()).getTime() / 1000), nanoseconds: 0 } as any,
    updatedAt: { seconds: Math.floor(new Date(row.updated_at || Date.now()).getTime() / 1000), nanoseconds: 0 } as any,
  };
}

function mapProjectRow(row: any): ProjectDocument {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    category: row.category || '',
    description: row.description || '',
    bannerUrl: row.banner_url || row.image_url || '',
    order: row.order ?? 1,
    active: row.active ?? true,
    status: row.status || (row.active ? 'active' : 'inactive'),
    createdAt: { seconds: Math.floor(new Date(row.created_at || Date.now()).getTime() / 1000), nanoseconds: 0 } as any,
    updatedAt: { seconds: Math.floor(new Date(row.updated_at || Date.now()).getTime() / 1000), nanoseconds: 0 } as any,
  };
}

function createTimestamp(dateVal: any) {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  const millis = isNaN(d.getTime()) ? Date.now() : d.getTime();
  const seconds = Math.floor(millis / 1000);
  return {
    seconds,
    nanoseconds: 0,
    toMillis: () => millis,
    toDate: () => new Date(millis),
  } as any;
}

function mapRoundRow(row: any): RoundDocument {
  return {
    id: row.id,
    eventId: row.event_id,
    projectId: row.project_id,
    status: row.status,
    startedAt: createTimestamp(row.started_at),
    endedAt: createTimestamp(row.ended_at),
    durationSeconds: row.duration_seconds !== undefined && row.duration_seconds !== null ? Number(row.duration_seconds) : undefined,
    questionsSnapshot: row.questions_snapshot,
    createdAt: createTimestamp(row.created_at || Date.now()),
    updatedAt: createTimestamp(row.updated_at || Date.now()),
  };
}

export function mapResultRow(row: any): ResultDocument {
  let questionsMetrics: any[] = [];
  if (Array.isArray(row.questions_metrics)) {
    questionsMetrics = row.questions_metrics;
  } else if (typeof row.questions_metrics === 'string') {
    try {
      const parsed = JSON.parse(row.questions_metrics);
      if (Array.isArray(parsed)) {
        questionsMetrics = parsed;
      }
    } catch {
      questionsMetrics = [];
    }
  }

  let chairsBreakdown: any[] = [];
  if (Array.isArray(row.chairs_breakdown)) {
    chairsBreakdown = row.chairs_breakdown;
  } else if (typeof row.chairs_breakdown === 'string') {
    try {
      const parsed = JSON.parse(row.chairs_breakdown);
      if (Array.isArray(parsed)) {
        chairsBreakdown = parsed;
      }
    } catch {
      chairsBreakdown = [];
    }
  }

  return {
    id: row.id,
    eventId: row.event_id,
    projectId: row.project_id,
    totalVotes: Number(row.total_votes || 0),
    sumInnovation: Number(row.sum_innovation || 0),
    sumImpact: Number(row.sum_impact || 0),
    sumDevelopment: Number(row.sum_development || 0),
    averageInnovation: row.average_innovation !== null ? Number(row.average_innovation) : null,
    averageImpact: row.average_impact !== null ? Number(row.average_impact) : null,
    averageDevelopment: row.average_development !== null ? Number(row.average_development) : null,
    averageGeneral: row.average_general !== null ? Number(row.average_general) : null,
    percentage: row.percentage !== null ? Number(row.percentage) : null,
    popularPoints: row.popular_points !== null ? Number(row.popular_points) : null,
    popularVoteWeight: row.popular_vote_weight !== undefined && row.popular_vote_weight !== null ? Number(row.popular_vote_weight) : 20.0,
    questionsMetrics,
    arenaVoiceTurnedCount: row.arena_voice_turned_count !== undefined && row.arena_voice_turned_count !== null ? Number(row.arena_voice_turned_count) : 0,
    arenaVoiceTurnedWeight: row.arena_voice_turned_weight !== undefined && row.arena_voice_turned_weight !== null ? Number(row.arena_voice_turned_weight) : 0,
    arenaVoiceTotalWeight: row.arena_voice_total_weight !== undefined && row.arena_voice_total_weight !== null ? Number(row.arena_voice_total_weight) : 0,
    arenaVoicePercentage: row.arena_voice_percentage !== undefined && row.arena_voice_percentage !== null ? Number(row.arena_voice_percentage) : 0,
    arenaVoicePoints: row.arena_voice_points !== undefined && row.arena_voice_points !== null ? Number(row.arena_voice_points) : 0,
    arenaVoiceWeight: row.arena_voice_weight !== undefined && row.arena_voice_weight !== null ? Number(row.arena_voice_weight) : 0,
    finalScore: row.final_score !== undefined && row.final_score !== null ? Number(row.final_score) : null,
    chairsBreakdown,
    hasChairRecord: Boolean(
      row.has_chair_record ??
        ((chairsBreakdown.length > 0 && row.final_score !== null) ||
          Number(row.arena_voice_turned_count || 0) > 0)
    ),
    updatedAt: { seconds: Math.floor(new Date(row.updated_at || Date.now()).getTime() / 1000), nanoseconds: 0 } as any,
  };
}

const RESULTS_EXTENDED_COLUMNS =
  'id, event_id, project_id, total_votes, sum_innovation, sum_impact, sum_development, average_innovation, average_impact, average_development, average_general, percentage, popular_points, popular_vote_weight, questions_metrics, arena_voice_turned_count, arena_voice_turned_weight, arena_voice_total_weight, arena_voice_percentage, arena_voice_points, arena_voice_weight, final_score, chairs_breakdown, updated_at' as const;

const RESULTS_LEGACY_COLUMNS =
  'id, event_id, project_id, total_votes, sum_innovation, sum_impact, sum_development, average_innovation, average_impact, average_development, average_general, percentage, popular_points, questions_metrics, updated_at' as const;

async function selectResultsWithFallback(filters: { eventId?: string; id?: string }): Promise<{ data: any; error: any }> {
  const executeQuery = async (
    columns: typeof RESULTS_EXTENDED_COLUMNS | typeof RESULTS_LEGACY_COLUMNS
  ): Promise<{ data: any; error: any }> => {
    const base = supabase.from('results').select<string, Record<string, any>>(columns);
    if (filters.id) {
      return await base.eq('id', filters.id).maybeSingle();
    }
    if (filters.eventId) {
      return await base.eq('event_id', filters.eventId);
    }
    return await base;
  };

  const primary = await executeQuery(RESULTS_EXTENDED_COLUMNS);
  if (!primary.error) {
    return primary;
  }

  const msg = (primary.error.message || '').toLowerCase();
  if (primary.error.code === '42703' || msg.includes('column')) {
    return await executeQuery(RESULTS_LEGACY_COLUMNS);
  }

  return primary;
}

export const EventService = {
  /**
   * Verifica se um usuário possui acesso a um evento específico
   */
  async hasUserEventAccess(
    eventId: string,
    userId: string,
    role?: string,
    requiredRole: 'operator' | 'admin' = 'operator'
  ): Promise<boolean> {
    if (!eventId || !userId) return false;

    if (isSupabaseConfigured) {
      try {
        // 0. Verifica se o evento de fato existe no banco
        const { data: evExists } = await supabase
          .from('events')
          .select('id')
          .eq('id', eventId)
          .maybeSingle();

        if (!evExists) {
          return false;
        }

        // Superadmin sempre tem acesso irrestrito a eventos existentes
        if (role === 'superadmin') return true;

        // 1. Tenta verificar via RPC atômica segura has_event_access
        try {
          const { data: rpcAccess, error: rpcErr } = await supabase.rpc('has_event_access', {
            p_event_id: eventId,
            p_required_role: requiredRole,
          });
          if (!rpcErr && typeof rpcAccess === 'boolean') {
            return rpcAccess;
          }
        } catch {
          // Ignora erro de assinatura e consulta tabela
        }

        // 2. Consulta direta na tabela public.event_admins
        const { data, error } = await supabase
          .from('event_admins')
          .select('id, role')
          .eq('event_id', eventId)
          .eq('user_id', userId)
          .maybeSingle();

        if (!error && data) {
          if (requiredRole === 'admin') {
            return data.role === 'admin';
          }
          return true;
        }

        // Se a tabela event_admins ainda não existir (aguardando execução do patch SQL)
        if (error && (error.code === '42P01' || error.message.includes('not find'))) {
          return true;
        }

        return false;
      } catch (err) {
        console.warn('Erro ao verificar permissão do evento:', err);
        return false;
      }
    }

    return true;
  },

  /**
   * Consulta o papel efetivo do usuário para um determinado evento
   */
  async getUserEventRole(
    eventId: string,
    userId: string,
    globalRole?: string
  ): Promise<'superadmin' | 'admin' | 'operator' | null> {
    if (!eventId || !userId) return null;
    if (globalRole === 'superadmin') return 'superadmin';

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('event_admins')
          .select('role')
          .eq('event_id', eventId)
          .eq('user_id', userId)
          .maybeSingle();

        if (!error && data) {
          return (data.role === 'admin' ? 'admin' : 'operator') as 'admin' | 'operator';
        }
      } catch (err) {
        console.warn('Erro ao consultar papel no evento:', err);
      }
    }

    return null;
  },

  /**
   * Consulta a lista de eventos com contagem de projetos, respeitando o perfil do usuário
   */
  async listEvents(userContext?: { userId?: string; role?: string }): Promise<EventSummary[]> {
    if (!isSupabaseConfigured) {
      return [];
    }

    const { data: events, error } = await supabase
      .from('events')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      logTechnicalError(error, { operation: 'Listagem de Eventos' });
      throw new Error(formatUserErrorMessage(error, { operation: 'Listagem de Eventos' }));
    }

    // Se o usuário não for superadmin, filtra apenas os eventos aos quais foi atribuído
    let authorizedEvents = events || [];
    if (userContext?.userId && userContext.role !== 'superadmin') {
      try {
        const { data: assignments, error: eaError } = await supabase
          .from('event_admins')
          .select('event_id')
          .eq('user_id', userContext.userId);

        if (!eaError && assignments) {
          const authorizedSet = new Set(assignments.map((a: any) => a.event_id));
          authorizedEvents = authorizedEvents.filter((ev: any) => authorizedSet.has(ev.id));
        }
      } catch {
        // Se a tabela não existir, mantém a lista do SELECT
      }
    }

    // Consulta contagem de projetos agrupada por evento
    const { data: projects } = await supabase
      .from('projects')
      .select('event_id');

    const countMap: Record<string, number> = {};
    (projects || []).forEach((p: any) => {
      if (p.event_id) {
        countMap[p.event_id] = (countMap[p.event_id] || 0) + 1;
      }
    });

    return authorizedEvents.map((ev: any) => ({
      ...mapEventRow(ev),
      projectsCount: countMap[ev.id] || 0,
    }));
  },

  /**
   * Monitora em tempo real a lista de eventos com contagem de projetos
   */
  subscribeToEventsList(
    onUpdate: (events: EventSummary[]) => void,
    onError?: (err: Error) => void,
    userContext?: { userId?: string; role?: string }
  ): Unsubscribe {
    if (!isSupabaseConfigured) {
      onUpdate([]);
      return () => {};
    }

    let isSubscribed = true;

    const fetchAll = async () => {
      try {
        const events = await this.listEvents(userContext);
        if (isSubscribed) {
          onUpdate(events);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchAll();

    const channelId = `events_list_sub_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => {
        if (isSubscribed) fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => {
        if (isSubscribed) fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_admins' }, () => {
        if (isSubscribed) fetchAll();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          fetchAll();
        }
      });

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
    };
  },

  /**
   * Cria um novo evento oficial no Supabase (public.events)
   */
  async createEvent(payload: CreateEventPayload): Promise<EventDocument> {
    if (!payload.name || !payload.name.trim()) {
      throw new Error('O nome do evento é obrigatório.');
    }

    const trimmedName = payload.name.trim();

    // Gera um ID/slug único e limpo
    let id = payload.id?.trim();
    if (!id) {
      const slug = trimmedName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      id = slug ? `${slug}-${Date.now().toString(36)}` : `evento-${Date.now().toString(36)}`;
    }

    const status = payload.status || 'draft';

    const descWithMeta = encodeEventMeta(payload.description?.trim() || '', {
      bannerUrl: payload.bannerUrl?.trim(),
      subtitle: payload.subtitle?.trim(),
      eventDate: payload.eventDate,
    });

    const now = new Date().toISOString();
    const finalStatus = status === 'archived' ? 'draft' : status;

    // Monta o payload estritamente com as colunas canônicas da tabela public.events
    // Metadados visuais (subtitle, eventDate, bannerUrl) são codificados com segurança em description
    const insertPayload: Record<string, any> = {
      id,
      name: trimmedName,
      description: descWithMeta,
      status: finalStatus,
      results_published: false,
      created_at: now,
      updated_at: now,
    };

    // Executa a inserção atômica no Supabase sem cláusula RETURNING conflitante
    const { error: insertError } = await supabase
      .from('events')
      .insert(insertPayload);

    if (insertError) {
      logTechnicalError(insertError, { operation: 'Cadastrar Evento', eventId: id });
      throw new Error(formatUserErrorMessage(insertError, { operation: 'Cadastrar Evento', eventId: id }));
    }

    // Mapeia o documento criado a partir do payload confirmado
    const created = mapEventRow(insertPayload);

    // Inicializa perguntas padrão para o evento de forma controlada
    try {
      await QuestionService.ensureDefaultQuestions(id);
    } catch (qErr: any) {
      logTechnicalError(qErr, { operation: 'Semear Perguntas Padrão', eventId: id });
    }

    return created;
  },

  /**
   * Atualiza dados de um evento existente no Supabase
   */
  async updateEvent(eventId: string, payload: UpdateEventPayload): Promise<EventDocument> {
    if (!eventId) throw new Error('ID do evento é obrigatório.');

    // 1. Verifica se o evento realmente existe no banco de dados
    const { data: currentEv } = await supabase
      .from('events')
      .select('id, description')
      .eq('id', eventId)
      .maybeSingle();

    if (!currentEv) {
      logTechnicalError(
        new Error(`[updateEvent] Evento com ID "${eventId}" não foi localizado no banco de dados para atualização.`),
        { operation: 'Atualizar Evento', eventId }
      );
      throw new Error('Não foi possível localizar o evento solicitado para atualização. Atualize a página e tente novamente.');
    }

    const existingDesc = currentEv.description || '';
    const baseDesc = payload.description !== undefined ? payload.description.trim() : existingDesc;
    const descWithMeta = encodeEventMeta(baseDesc, {
      bannerUrl: payload.bannerUrl !== undefined ? payload.bannerUrl.trim() : undefined,
      subtitle: payload.subtitle !== undefined ? payload.subtitle.trim() : undefined,
      eventDate: payload.eventDate,
    });

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
      description: descWithMeta,
    };

    if (payload.name !== undefined) updatePayload.name = payload.name.trim();
    if (payload.status !== undefined) {
      updatePayload.status = payload.status === 'archived' ? 'draft' : payload.status;
    }
    if (payload.resultsPublished !== undefined) updatePayload.results_published = payload.resultsPublished;

    const { error: updateError } = await supabase
      .from('events')
      .update(updatePayload)
      .eq('id', eventId);

    if (updateError) {
      logTechnicalError(updateError, { operation: 'Atualizar Evento', eventId });
      throw new Error(formatUserErrorMessage(updateError, { operation: 'Atualizar Evento', eventId }));
    }

    // Busca os dados atualizados para retornar o documento completo
    const { data: updatedRow } = await supabase
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (updatedRow) {
      return mapEventRow(updatedRow);
    }

    return mapEventRow({
      ...currentEv,
      ...updatePayload,
      id: eventId,
    });
  },

  /**
   * Diagnostica a integridade e histórico de um evento antes de exclusão.
   * Identifica projetos, rodadas, votos e resultados vinculados.
   */
  async checkEventHistory(eventId: string): Promise<EventHistoryCheck> {
    if (!eventId) {
      return {
        hasHistory: false,
        canDelete: false,
        exists: false,
        projectsCount: 0,
        roundsCount: 0,
        votesCount: 0,
        resultsCount: 0,
        summary: 'Identificador do evento não informado.',
      };
    }

    if (!isSupabaseConfigured) {
      return {
        hasHistory: false,
        canDelete: true,
        exists: false,
        projectsCount: 0,
        roundsCount: 0,
        votesCount: 0,
        resultsCount: 0,
        summary: 'Serviço temporariamente indisponível.',
      };
    }

    try {
      // 0. Verifica se o evento realmente existe no banco
      const { data: eventRow } = await supabase
        .from('events')
        .select('id, name')
        .eq('id', eventId)
        .maybeSingle();

      if (!eventRow) {
        return {
          hasHistory: false,
          canDelete: true,
          exists: false,
          projectsCount: 0,
          roundsCount: 0,
          votesCount: 0,
          resultsCount: 0,
          summary: 'O evento não foi localizado no sistema. Ele será removido da sua listagem.',
        };
      }

      const [projectsRes, roundsRes, resultsRes, votesRes] = await Promise.all([
        supabase.from('projects').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
        supabase.from('rounds').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
        supabase.from('results').select('id, total_votes').eq('event_id', eventId),
        supabase.from('votes').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
      ]);

      const projectsCount = projectsRes.count || 0;
      const roundsCount = roundsRes.count || 0;
      let votesCount = votesRes.count || 0;
      const resultsCount = resultsRes.data?.length || 0;

      // Se votesRes vier 0 por causa de restrições de leitura, confere a soma de total_votes em results
      if (votesCount === 0 && resultsRes.data && resultsRes.data.length > 0) {
        votesCount = resultsRes.data.reduce((acc: number, r: any) => acc + Number(r.total_votes || 0), 0);
      }

      // Verifica também se existem registros de cadeiras do Arena Voice vinculados
      let chairEvaluationsCount = 0;
      try {
        const chairRes = await supabase
          .from('project_chair_evaluations')
          .select('id', { count: 'exact', head: true })
          .eq('event_id', eventId);
        if (!chairRes.error) {
          chairEvaluationsCount = chairRes.count || 0;
        }
      } catch {
        chairEvaluationsCount = 0;
      }

      // Regra de proteção histórica: qualquer voto, rodada, resultado ou marcação de cadeira caracteriza histórico permanente
      const hasHistory =
        roundsCount > 0 ||
        votesCount > 0 ||
        resultsCount > 0 ||
        chairEvaluationsCount > 0 ||
        eventId === 'arena-voice-2026';

      let summary = '';
      if (eventId === 'arena-voice-2026') {
        summary = 'O evento oficial "Arena Voice 2026" é protegido institucionalmente contra exclusão definitiva.';
      } else if (hasHistory) {
        summary = `O evento possui histórico com ${votesCount} voto(s), ${roundsCount} rodada(s) e ${resultsCount} resultado(s) associados. Para preservar a integridade da auditoria, eventos com histórico de votação não podem ser excluídos definitivamente.`;
      } else if (projectsCount > 0) {
        summary = `O evento possui ${projectsCount} projeto(s) cadastrado(s), sem rodadas ou votos associados. A exclusão definitiva removerá as configurações e projetos associados.`;
      } else {
        summary = 'Nenhum projeto, rodada ou voto vinculado. Exclusão segura permitida.';
      }

      return {
        hasHistory,
        canDelete: !hasHistory,
        exists: true,
        projectsCount,
        roundsCount,
        votesCount,
        resultsCount,
        summary,
      };
    } catch (err: any) {
      logTechnicalError(err, { operation: 'Verificação de Histórico', eventId });
      return {
        hasHistory: false,
        canDelete: false,
        exists: true,
        projectsCount: 0,
        roundsCount: 0,
        votesCount: 0,
        resultsCount: 0,
        summary: 'Não foi possível verificar o histórico do evento. Tente novamente.',
      };
    }
  },

  /**
   * Exclusão segura de evento:
   * Bloqueia exclusão física se houver histórico de votos ou rodadas.
   * Permite exclusão caso o evento seja seguro (sem histórico de votação).
   */
  async deleteEvent(eventId: string, force = false): Promise<DeleteEventResult> {
    if (!eventId) {
      throw new Error('Identificador do evento é obrigatório para exclusão.');
    }

    if (!isSupabaseConfigured) {
      throw new Error('Serviço temporariamente indisponível.');
    }

    // 0. Verifica primeiro se o evento realmente existe no banco de dados
    const { data: existingEvent } = await supabase
      .from('events')
      .select('id, name')
      .eq('id', eventId)
      .maybeSingle();

    if (!existingEvent) {
      logTechnicalError(
        new Error(`[deleteEvent] Evento com ID "${eventId}" já não existe no banco de dados.`),
        { operation: 'Exclusão de Evento', eventId }
      );
      // Retorna sucesso com flag alreadyDeleted para que o frontend limpe o estado sem erro
      return { success: true, id: eventId, alreadyDeleted: true };
    }

    if (eventId === 'arena-voice-2026') {
      throw new Error('O evento oficial "Arena Voice 2026" é protegido institucionalmente e não pode ser excluído.');
    }

    if (!force) {
      const history = await this.checkEventHistory(eventId);
      if (history.hasHistory) {
        throw new Error(
          `Não é possível excluir este evento pois ele possui histórico registrado (${history.summary}). Utilize o arquivamento para manter a rastreabilidade da votação.`
        );
      }
    }

    // Executa a exclusão atômica no banco de dados com solicitação de retorno da chave primária (id)
    // As tabelas filhas (projects, event_questions, event_settings, etc.) são removidas automaticamente via ON DELETE CASCADE no PostgreSQL
    const { data: deleteData, error: deleteError } = await supabase
      .from('events')
      .delete()
      .eq('id', eventId)
      .select('id');

    if (deleteError) {
      logTechnicalError(deleteError, { operation: 'Exclusão de Evento', eventId });
      throw new Error(formatUserErrorMessage(deleteError, { operation: 'Exclusão de Evento', eventId }));
    }

    // Confirmação transacional estrita: valida se o banco confirmou a exclusão de exatamente 1 linha
    const wasConfirmed = Array.isArray(deleteData) && deleteData.some((row: any) => row.id === eventId);
    if (!wasConfirmed) {
      // Verificação de persistência secundária: o evento ainda consta no banco de dados?
      const { data: checkRow } = await supabase
        .from('events')
        .select('id')
        .eq('id', eventId)
        .maybeSingle();

      if (checkRow) {
        throw new Error(
          'A exclusão não foi autorizada ou não pôde ser confirmada pelo sistema. O evento permanece registrado no banco de dados.'
        );
      }
      return { success: true, id: eventId, alreadyDeleted: true };
    }

    return { success: true, id: eventId, alreadyDeleted: false };
  },

  /**
   * Arquiva um evento (muda status para finalizado de forma segura)
   */
  async archiveEvent(eventId: string): Promise<EventDocument> {
    if (!eventId) throw new Error('ID do evento é obrigatório.');

    // Verifica se o evento existe antes de tentar arquivar
    const { data: ev } = await supabase
      .from('events')
      .select('id')
      .eq('id', eventId)
      .maybeSingle();

    if (!ev) {
      logTechnicalError(
        new Error(`[archiveEvent] Tentativa de arquivar evento inexistente com ID "${eventId}".`),
        { operation: 'Arquivar Evento', eventId }
      );
      throw new Error('Não foi possível localizar o evento solicitado para arquivamento.');
    }

    return this.updateEvent(eventId, {
      status: 'finished',
    });
  },

  /**
   * Obtém detalhes de um evento específico pelo ID
   */
  async getEventById(eventId: string): Promise<EventDocument | null> {
    if (!eventId) return null;
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .eq('id', eventId)
      .maybeSingle();

    if (error) {
      console.warn(`Erro ao buscar evento ${eventId}:`, error.message);
      return null;
    }

    return data ? mapEventRow(data) : null;
  },

  /**
   * Consulta o evento atualmente ativo ou com votação em andamento no Supabase
   */
  async getActiveEvent(): Promise<EventDocument | null> {
    if (!isSupabaseConfigured) {
      return null;
    }

    try {
      // 1. Prioriza evento ativo com rodada aberta
      const { data: openEvent } = await supabase
        .from('events')
        .select('*')
        .eq('status', 'active')
        .not('current_round_id', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (openEvent) return mapEventRow(openEvent);

      // 2. Busca evento ativo mais recentemente atualizado
      const { data: latestActive } = await supabase
        .from('events')
        .select('*')
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestActive) return mapEventRow(latestActive);

      // 3. Fallback: Busca o evento mais recente com resultados publicados no telão
      const { data: latestPublished } = await supabase
        .from('events')
        .select('*')
        .eq('results_published', true)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestPublished) return mapEventRow(latestPublished);
    } catch (err) {
      logTechnicalError(err, { operation: 'Consultar Evento Ativo' });
    }

    return null;
  },

  /**
   * Monitora o evento principal em tempo real via Supabase Realtime
   */
  subscribeToCurrentEvent(
    eventId: string,
    onUpdate: (event: EventDocument | null) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    if (!isSupabaseConfigured || !eventId) {
      onUpdate(null);
      return () => {};
    }

    let isSubscribed = true;

    // 1. Consulta inicial via SELECT
    const fetchEvent = async () => {
      try {
        const { data, error } = await supabase
          .from('events')
          .select('*')
          .eq('id', eventId)
          .maybeSingle();

        if (!isSubscribed) return;
        if (error) {
          console.warn('Erro ao consultar evento no Supabase:', error.message);
          if (onError) onError(new Error(error.message));
          return;
        }

        if (data) {
          onUpdate(mapEventRow(data));
        } else {
          // Se o evento não existe no banco, emite null (NUNCA auto-cria eventos em leituras)
          onUpdate(null);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchEvent();

    // 2. Canal Realtime no PostgreSQL com tratamento de ciclo de vida
    const channelId = `event_sub_${eventId}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events', filter: `id=eq.${eventId}` },
        (payload) => {
          if (!isSubscribed) return;
          if (payload.new && (payload.new as any).id) {
            onUpdate(mapEventRow(payload.new));
          } else {
            fetchEvent();
          }
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchEvent();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime events] status: ${status}`, err?.message);
          // Tenta re-sincronizar via REST em caso de instabilidade do WebSocket
          fetchEvent();
        }
      });

    // 3. Listener de reconexão de rede
    const handleOnline = () => {
      fetchEvent();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora a rodada ativa do evento diretamente na tabela rounds
   * Sincronização direta e instantânea com garantia de estado para qualquer evento
   */
  subscribeToActiveRound(
    roundId: string | null | undefined,
    onUpdate: (round: RoundDocument | null) => void,
    onError?: (err: Error) => void,
    eventId?: string | null
  ): Unsubscribe {
    if (!isSupabaseConfigured) {
      onUpdate(null);
      return () => {};
    }

    let isSubscribed = true;
    const targetEventId = eventId || undefined;

    // 1. Consulta inicial
    const fetchRound = async () => {
      try {
        let query = supabase.from('rounds').select('*');

        if (roundId) {
          query = query.eq('id', roundId);
        } else if (targetEventId) {
          // Busca a rodada 'open' mais recente do evento especificado
          query = query
            .eq('event_id', targetEventId)
            .eq('status', 'open')
            .order('started_at', { ascending: false })
            .limit(1);
        } else {
          // Busca qualquer rodada 'open' mais recente
          query = query
            .eq('status', 'open')
            .order('started_at', { ascending: false })
            .limit(1);
        }

        const { data, error } = await query.maybeSingle();

        if (!isSubscribed) return;
        if (error) {
          console.warn('Erro ao consultar rodada no Supabase:', error.message);
          if (onError) onError(new Error(error.message));
          return;
        }

        if (data) {
          onUpdate(mapRoundRow(data));
        } else {
          onUpdate(null);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchRound();

    // 2. Canal Realtime ouvindo a tabela rounds para o evento com isolamento estrito
    const channelId = `round_sub_${targetEventId || roundId || 'any'}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const filter = targetEventId
      ? `event_id=eq.${targetEventId}`
      : roundId
      ? `id=eq.${roundId}`
      : undefined;

    const channelConfig: any = { event: '*', schema: 'public', table: 'rounds' };
    if (filter) {
      channelConfig.filter = filter;
    }

    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        channelConfig,
        (payload) => {
          if (!isSubscribed) return;
          if (payload.eventType === 'DELETE') {
            onUpdate(null);
            return;
          }
          if (payload.new && (payload.new as any).id) {
            const newRow = payload.new as any;
            if (targetEventId && newRow.event_id === targetEventId) {
              onUpdate(mapRoundRow(newRow));
            } else if (roundId && newRow.id === roundId) {
              onUpdate(mapRoundRow(newRow));
            } else if (!targetEventId && !roundId) {
              onUpdate(mapRoundRow(newRow));
            }
          } else {
            fetchRound();
          }
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchRound();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime rounds] status: ${status}`, err?.message);
          fetchRound();
        }
      });

    const handleOnline = () => {
      fetchRound();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora a rodada mais recente da competição (seja aberta ou recém-encerrada)
   * Essencial para o ciclo de vida completo do Telão (Estados 1, 2, 3 e 4)
   */
  subscribeToLatestRound(
    eventId: string,
    onUpdate: (round: RoundDocument | null) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    if (!isSupabaseConfigured) {
      onUpdate(null);
      return () => {};
    }

    let isSubscribed = true;

    const fetchLatest = async () => {
      try {
        const { data, error } = await supabase
          .from('rounds')
          .select('*')
          .eq('event_id', eventId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!isSubscribed) return;
        if (error) {
          if (onError) onError(new Error(error.message));
          return;
        }

        if (data) {
          onUpdate(mapRoundRow(data));
        } else {
          onUpdate(null);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchLatest();

    const channelId = `latest_round_sub_${eventId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rounds', filter: `event_id=eq.${eventId}` },
        () => {
          fetchLatest();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          fetchLatest();
        }
      });

    const handleOnline = () => {
      fetchLatest();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora um projeto específico em tempo real
   */
  subscribeToProject(
    projectId: string,
    onUpdate: (project: ProjectDocument | null) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    if (!projectId) {
      onUpdate(null);
      return () => {};
    }

    if (!isSupabaseConfigured) {
      onUpdate(null);
      return () => {};
    }

    let isSubscribed = true;

    const fetchProject = async () => {
      try {
        const { data, error } = await supabase
          .from('projects')
          .select('*')
          .eq('id', projectId)
          .maybeSingle();

        if (!isSubscribed) return;
        if (error && onError) onError(new Error(error.message));
        if (data) onUpdate(mapProjectRow(data));
        else onUpdate(null);
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchProject();

    const channelId = `project_sub_${projectId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects', filter: `id=eq.${projectId}` },
        (payload) => {
          if (!isSubscribed) return;
          if (payload.new) onUpdate(mapProjectRow(payload.new));
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchProject();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime project] status: ${status}`, err?.message);
          fetchProject();
        }
      });

    const handleOnline = () => {
      fetchProject();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora a lista completa de projetos do evento em tempo real
   */
  subscribeToProjectsList(
    eventId: string,
    onUpdate: (projects: ProjectDocument[]) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    if (!isSupabaseConfigured) {
      onUpdate([]);
      return () => {};
    }

    let isSubscribed = true;

    const fetchProjects = async () => {
      try {
        const { data, error } = await supabase
          .from('projects')
          .select('*')
          .eq('event_id', eventId)
          .order('order', { ascending: true });

        if (!isSubscribed) return;
        if (error) {
          if (onError) onError(new Error(error.message));
          return;
        }

        if (data && data.length > 0) {
          onUpdate(data.map(mapProjectRow));
        } else {
          onUpdate([]);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchProjects();

    const channelId = `projects_list_sub_${eventId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects', filter: `event_id=eq.${eventId}` },
        () => {
          fetchProjects();
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchProjects();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime projects list] status: ${status}`, err?.message);
          fetchProjects();
        }
      });

    const handleOnline = () => {
      fetchProjects();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora os resultados consolidados de um projeto em tempo real
   */
  subscribeToProjectResult(
    eventId: string,
    projectId: string,
    onUpdate: (result: ResultDocument | null) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    const resultDocId = `${eventId}_${projectId}`;

    if (!isSupabaseConfigured) {
      onUpdate(null);
      return () => {};
    }

    let isSubscribed = true;

    const fetchResult = async () => {
      try {
        const { data, error } = await selectResultsWithFallback({ id: resultDocId });

        if (!isSubscribed) return;
        if (error && onError) {
          onError(new Error(error.message));
          return;
        }

        if (data) {
          onUpdate(mapResultRow(data));
        } else {
          onUpdate(null);
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchResult();

    const channelId = `result_sub_${resultDocId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'results', filter: `id=eq.${resultDocId}` },
        (payload) => {
          if (!isSubscribed) return;
          if (payload.new) {
            onUpdate(mapResultRow(payload.new));
          } else {
            fetchResult();
          }
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchResult();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime result] status: ${status}`, err?.message);
          fetchResult();
        }
      });

    const handleOnline = () => {
      fetchResult();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Monitora em tempo real TODOS os resultados consolidados do evento
   * Fonte oficial e verdadeira de dados (sem inserção de dados fictícios)
   */
  subscribeToAllEventResults(
    eventId: string,
    onUpdate: (results: ResultDocument[]) => void,
    onError?: (err: Error) => void
  ): Unsubscribe {
    if (!isSupabaseConfigured) {
      onUpdate([]);
      return () => {};
    }

    let isSubscribed = true;

    const fetchAllResults = async () => {
      try {
        let resultsRows: any[] | null = null;

        const { data, error } = await selectResultsWithFallback({ eventId });

        if (!error && Array.isArray(data)) {
          resultsRows = data;
        } else {
          // Fallback resiliente via RPC administrativa (bypassa restrições pontuais de colunas)
          const { data: rpcData } = await supabase.rpc('get_admin_results', {
            p_event_id: eventId,
          });
          if (rpcData && Array.isArray(rpcData.results)) {
            resultsRows = rpcData.results;
          } else if (error && onError) {
            onError(new Error(error.message));
            return;
          }
        }

        if (!isSubscribed) return;
        if (resultsRows) {
          onUpdate(resultsRows.map(mapResultRow));
        }
      } catch (err: any) {
        if (isSubscribed && onError) onError(err);
      }
    };

    fetchAllResults();

    const channelId = `all_results_sub_${eventId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'results', filter: `event_id=eq.${eventId}` },
        () => {
          fetchAllResults();
        }
      )
      .subscribe((status, err) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          fetchAllResults();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[Realtime all results] status: ${status}`, err?.message);
          fetchAllResults();
        }
      });

    const handleOnline = () => {
      fetchAllResults();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  },

  /**
   * Alterna a autorização de divulgação pública dos resultados no telão
   */
  async toggleResultsPublished(eventId: string, published: boolean): Promise<void> {
    if (isSupabaseConfigured) {
      // Antes de publicar os resultados no telão, garante reconciliação completa (Voto Popular + Arena Voice) em public.results
      if (published) {
        await this.reconcileResults(eventId).catch(() => {});
      }

      const { error } = await supabase
        .from('events')
        .update({ results_published: published, updated_at: new Date().toISOString() })
        .eq('id', eventId);

      if (error) throw new Error(error.message);
      return;
    }
  },

  /**
   * Verifica se o participante já registrou voto no projeto especificado
   */
  async checkUserVote(
    eventId: string,
    projectId: string,
    voterUid: string
  ): Promise<boolean> {
    if (!voterUid) return false;

    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from('votes')
          .select('id')
          .eq('event_id', eventId)
          .eq('project_id', projectId)
          .eq('voter_id', voterUid)
          .maybeSingle();

        return Boolean(data?.id);
      } catch (err) {
        console.warn('Falha na consulta direta de voto no Supabase:', err);
      }
    }

    const localKey = `voted_${eventId}_${projectId}_${voterUid}`;
    return localStorage.getItem(localKey) === 'true';
  },

  // ==========================================
  // FUNÇÕES RPC ATÔMICAS DO SUPABASE (PL/pgSQL)
  // ==========================================

  /**
   * Abre uma rodada no servidor de forma atômica com duração configurável
   */
  async openRound(eventId: string, projectId: string, durationSeconds?: number) {
    if (isSupabaseConfigured) {
      const payload: Record<string, any> = {
        p_event_id: eventId,
        p_project_id: projectId,
      };

      if (durationSeconds !== undefined && durationSeconds !== null) {
        payload.p_duration_seconds = Math.round(Number(durationSeconds));
      }

      const { data, error } = await supabase.rpc('open_round', payload);

      if (error) {
        // Fallback caso a assinatura RPC não tenha p_duration_seconds ainda
        if (error.message.includes('parameter') || error.code === '42883') {
          const { data: fbData, error: fbErr } = await supabase.rpc('open_round', {
            p_event_id: eventId,
            p_project_id: projectId,
          });
          if (fbErr) throw new Error(fbErr.message);
          return fbData as { success: boolean; round_id: string; project_id: string };
        }
        throw new Error(error.message);
      }
      return data as { success: boolean; round_id: string; project_id: string };
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Encerra a rodada ativa no servidor
   */
  async closeRound(eventId: string, roundId?: string | null) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('close_round', {
        p_event_id: eventId,
        p_round_id: roundId || null,
      });

      if (error) throw new Error(error.message);

      // Reconcilia os resultados do evento após o encerramento da rodada
      this.reconcileResults(eventId).catch((e) =>
        console.warn('[EventService] Aviso reconcile pós-fechamento de rodada:', e?.message)
      );

      return data as { success: boolean; round_id: string };
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Prepara o próximo projeto em estado de espera ('waiting')
   * Se nextProjectId for omitido, a procedure avança automaticamente para o próximo por ordem
   */
  async prepareNextRound(eventId: string, nextProjectId?: string) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('prepare_next_round', {
        p_event_id: eventId,
        p_next_project_id: nextProjectId || null,
      });

      if (error) throw new Error(error.message);
      return data as { success: boolean; project_id: string };
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Envia o voto oficial do público para a transação atômica do Supabase
   * O voter_id é extraído exclusivamente pelo auth.uid() no servidor PostgreSQL!
   */
  async submitVote(payload: SubmitVotePayload) {
    if (isSupabaseConfigured) {
      const rpcPayload: any = {
        p_event_id: payload.eventId,
        p_round_id: payload.roundId,
        p_project_id: payload.projectId,
      };

      if (payload.answers && payload.answers.length > 0) {
        rpcPayload.p_answers = payload.answers.map((a) => ({
          question_id: a.questionId,
          score: Math.round(Number(a.score)),
        }));
        // Também repassa scores para compatibilidade retroativa
        const inno = payload.answers[0]?.score ?? payload.innovation ?? 3;
        const imp = payload.answers[1]?.score ?? payload.impact ?? 3;
        const dev = payload.answers[2]?.score ?? payload.development ?? 3;
        rpcPayload.p_innovation = inno;
        rpcPayload.p_impact = imp;
        rpcPayload.p_development = dev;
      } else {
        // Envia array vazio para assinatura canônica de 7 parâmetros
        rpcPayload.p_answers = [];
        rpcPayload.p_innovation = payload.innovation ?? 3;
        rpcPayload.p_impact = payload.impact ?? 3;
        rpcPayload.p_development = payload.development ?? 3;
      }

      const { data, error } = await supabase.rpc('submit_vote', rpcPayload);

      if (error) {
        throw new Error(error.message);
      }

      return data as { success: boolean; vote_id: string };
    }

    // Fallback local de demonstração
    const voteDocId = generateDeterministicVoteId(payload.eventId, payload.projectId, 'local_voter');
    return {
      success: true,
      vote_id: voteDocId,
      message: 'Voto registrado com sucesso (modo local).',
    };
  },

  /**
   * Consulta segura do Pódio Oficial Público (somente eventos publicados ou preview autorizado)
   */
  async getPublicPodium(eventId: string): Promise<{
    published: boolean;
    popularVoteWeight: number;
    useArenaVoice: boolean;
    arenaVoiceWeight: number;
    chairsCount: number;
    results: ResultDocument[];
  } | null> {
    if (!isSupabaseConfigured || !eventId) return null;
    try {
      const { data, error } = await supabase.rpc('get_public_podium', {
        p_event_id: eventId,
      });
      if (error || !data) return null;
      const raw = data as any;
      if (!raw.published) {
        return {
          published: false,
          popularVoteWeight: Number(raw.popular_vote_weight ?? 20),
          useArenaVoice: Boolean(raw.use_arena_voice),
          arenaVoiceWeight: Number(raw.arena_voice_weight ?? 0),
          chairsCount: Number(raw.chairs_count ?? 0),
          results: [],
        };
      }
      return {
        published: true,
        popularVoteWeight: Number(raw.popular_vote_weight ?? 20),
        useArenaVoice: Boolean(raw.use_arena_voice),
        arenaVoiceWeight: Number(raw.arena_voice_weight ?? 0),
        chairsCount: Number(raw.chairs_count ?? 0),
        results: Array.isArray(raw.results) ? raw.results.map(mapResultRow) : [],
      };
    } catch {
      return null;
    }
  },

  /**
   * Consulta os resultados de auditoria para o painel de controle
   */
  async getAdminResults(eventId: string) {
    if (isSupabaseConfigured) {
      // Reconcilia preventivamente no servidor para garantir questions_metrics atualizados
      try {
        await supabase.rpc('reconcile_results', { p_event_id: eventId });
      } catch (recErr: any) {
        // Silencioso se não tiver permissão ou se o evento já estiver publicado (código 55000)
      }

      const { data, error } = await supabase.rpc('get_admin_results', {
        p_event_id: eventId,
      });

      if (error) throw new Error(error.message);
      return data as { success: boolean; results: Array<Record<string, unknown>> };
    }

    return {
      success: true,
      results: [],
    };
  },

  /**
   * Reconcilia os resultados do evento no servidor
   */
  async reconcileResults(eventId: string, projectId?: string) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('reconcile_results', {
        p_event_id: eventId,
        p_project_id: projectId || null,
      });

      if (error) throw new Error(error.message);
      return data as { success: boolean; reconciled_projects: number };
    }

    return { success: true, reconciled_projects: 0 };
  },

  /**
   * Cadastra um novo projeto oficial no Supabase (public.projects)
   */
  async createProject(projectData: CreateProjectPayload): Promise<ProjectDocument> {
    if (!projectData.name || !projectData.name.trim()) {
      throw new Error('O nome do projeto é obrigatório.');
    }

    const trimmedName = projectData.name.trim();
    const eventId = projectData.eventId || DEFAULT_EVENT_ID;

    let id = projectData.id?.trim();
    if (!id) {
      const slug = trimmedName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      id = slug ? `proj_${slug}_${Date.now().toString(36)}` : `proj_${Date.now()}`;
    }

    let order = projectData.order;
    if (order === undefined || order === null || order < 1) {
      if (isSupabaseConfigured) {
        const { count } = await supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('event_id', eventId);
        order = (count || 0) + 1;
      } else {
        order = 1;
      }
    }

    const active = projectData.active ?? true;
    const status = projectData.status || (active ? 'active' : 'inactive');

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('projects')
        .insert({
          id,
          event_id: eventId,
          name: trimmedName,
          category: projectData.category?.trim() || '',
          description: projectData.description?.trim() || '',
          banner_url: projectData.bannerUrl?.trim() || '',
          image_url: projectData.bannerUrl?.trim() || '',
          order,
          active,
          status,
        })
        .select('*')
        .single();

      if (error) {
        console.error('Erro ao inserir projeto no Supabase:', error);
        throw new Error('Não foi possível cadastrar o projeto. Tente novamente.');
      }

      return mapProjectRow(data);
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Atualiza os dados de um projeto existente diretamente no Supabase
   * Preserva a chave primária (id) e a integridade de rodadas e votos
   */
  async updateProject(projectId: string, projectData: UpdateProjectPayload): Promise<ProjectDocument> {
    if (!projectId) {
      throw new Error('Identificador do projeto é obrigatório para atualização.');
    }

    if (projectData.name !== undefined && !projectData.name.trim()) {
      throw new Error('O nome do projeto não pode ser vazio.');
    }

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (projectData.name !== undefined) updatePayload.name = projectData.name.trim();
    if (projectData.category !== undefined) updatePayload.category = projectData.category.trim();
    if (projectData.description !== undefined) updatePayload.description = projectData.description.trim();
    if (projectData.bannerUrl !== undefined) {
      updatePayload.banner_url = projectData.bannerUrl.trim();
      updatePayload.image_url = projectData.bannerUrl.trim();
    }
    if (projectData.order !== undefined) updatePayload.order = Number(projectData.order);
    if (projectData.active !== undefined) {
      updatePayload.active = Boolean(projectData.active);
      if (!projectData.status) {
        updatePayload.status = projectData.active ? 'active' : 'inactive';
      }
    }
    if (projectData.status !== undefined) updatePayload.status = projectData.status;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('projects')
        .update(updatePayload)
        .eq('id', projectId)
        .select('*')
        .single();

      if (error) {
        console.error('Erro ao atualizar projeto no Supabase:', error);
        throw new Error('Não foi possível atualizar o projeto. Tente novamente.');
      }

      return mapProjectRow(data);
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Verifica a integridade histórica de um projeto (rodadas, votos e resultados)
   * Garante que nenhum projeto com votos computados seja excluído acidentalmente
   */
  async checkProjectHistory(projectId: string): Promise<ProjectHistoryCheck> {
    if (!isSupabaseConfigured) {
      return {
        hasHistory: false,
        canDelete: true,
        roundsCount: 0,
        votesCount: 0,
        resultsCount: 0,
        summary: 'Sistema temporariamente desconectado.',
      };
    }

    try {
      const [roundsRes, resultsRes] = await Promise.all([
        supabase.from('rounds').select('id', { count: 'exact', head: true }).eq('project_id', projectId),
        supabase.from('results').select('id, total_votes').eq('project_id', projectId).maybeSingle(),
      ]);

      const roundsCount = roundsRes.count || 0;
      const votesCount = Number(resultsRes.data?.total_votes || 0);
      const resultsCount = resultsRes.data ? 1 : 0;

      let chairEvalCount = 0;
      try {
        const chairRes = await supabase
          .from('project_chair_evaluations')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', projectId);
        if (!chairRes.error) {
          chairEvalCount = chairRes.count || 0;
        }
      } catch {
        chairEvalCount = 0;
      }

      const hasHistory = roundsCount > 0 || votesCount > 0 || chairEvalCount > 0;

      return {
        hasHistory,
        canDelete: !hasHistory,
        roundsCount,
        votesCount,
        resultsCount,
        summary: hasHistory
          ? `O projeto possui histórico com ${roundsCount} rodada(s), ${votesCount} voto(s) e ${resultsCount} resultado(s) associados.`
          : 'Nenhum histórico de rodada ou voto associado. Exclusão segura permitida.',
      };
    } catch (err: any) {
      console.warn('Erro ao verificar histórico do projeto:', err);
      return {
        hasHistory: false,
        canDelete: false,
        roundsCount: 0,
        votesCount: 0,
        resultsCount: 0,
        summary: 'Erro ao verificar integridade.',
      };
    }
  },

  /**
   * Exclusão segura de projeto:
   * Bloqueia exclusão física se houver histórico de votos ou rodadas.
   * Permite exclusão caso o projeto seja limpo (sem vínculos).
   */
  async deleteProject(projectId: string, force = false): Promise<{ success: boolean; id: string }> {
    if (!projectId) {
      throw new Error('Identificador do projeto é obrigatório para exclusão.');
    }

    if (!force) {
      const history = await this.checkProjectHistory(projectId);
      if (history.hasHistory) {
        throw new Error(
          `Não é possível excluir fisicamente este projeto pois ele possui histórico registrado (${history.summary}). Para retirá-lo da votação sem violar a rastreabilidade da competição, utilize a opção de desativar o projeto.`
        );
      }
    }

    if (isSupabaseConfigured) {
      // Limpa referência de current_project_id no evento se for o projeto atual
      await supabase
        .from('events')
        .update({ current_project_id: null })
        .eq('current_project_id', projectId);

      const { error } = await supabase.from('projects').delete().eq('id', projectId);
      if (error) {
        console.error('Erro ao excluir projeto no Supabase:', error);
        throw new Error('Não foi possível excluir o projeto. Tente novamente.');
      }

      return { success: true, id: projectId };
    }

    throw new Error('Serviço temporariamente indisponível.');
  },

  /**
   * Alterna o estado ativo/inativo de um projeto diretamente no Supabase
   */
  async toggleProjectActive(projectId: string, active: boolean): Promise<ProjectDocument> {
    return this.updateProject(projectId, {
      active,
      status: active ? 'active' : 'inactive',
    });
  },

  /**
   * Consulta e calcula as estatísticas de aprovação consolidadas do projeto (Ponteiro Dinâmico)
   * Utiliza exclusivamente a tabela public.results para garantir o SIGILO ABSOLUTO DO VOTO
   */
  async getProjectApprovalStats(
    eventId: string,
    projectId: string,
    _roundId?: string
  ): Promise<ApprovalStats> {
    if (!isSupabaseConfigured || !projectId) {
      return calculateApprovalStats([]);
    }

    try {
      // Consulta exclusivamente a tabela de métricas consolidadas public.results
      const { data: resRow, error } = await supabase
        .from('results')
        .select('id, total_votes, average_general')
        .eq('id', `${eventId}_${projectId}`)
        .maybeSingle();

      if (error) {
        console.warn('Erro ao consultar resultados consolidados para ponteiro:', error.message);
      }

      if (resRow && resRow.total_votes > 0) {
        const preAgg = {
          totalVotes: Number(resRow.total_votes || 0),
          averageGeneral: resRow.average_general !== null ? Number(resRow.average_general) : 3.0,
        };
        return calculateApprovalStats([], preAgg);
      }

      return calculateApprovalStats([]);
    } catch (err) {
      console.warn('Falha no cálculo do ponteiro:', err);
      return calculateApprovalStats([]);
    }
  },

  /**
   * Monitora em tempo real as estatísticas de aprovação do projeto (Ponteiro Dinâmico)
   * Dispara atualização após cada consolidação registrada em public.results
   */
  subscribeToProjectApprovalStats(
    eventId: string,
    projectId: string,
    roundId: string | undefined,
    onUpdate: (stats: ApprovalStats) => void
  ): Unsubscribe {
    if (!isSupabaseConfigured || !projectId) {
      onUpdate(calculateApprovalStats([]));
      return () => {};
    }

    let isSubscribed = true;

    const fetchStats = async () => {
      if (!isSubscribed) return;
      const stats = await this.getProjectApprovalStats(eventId, projectId, roundId);
      if (isSubscribed) onUpdate(stats);
    };

    fetchStats();

    // Escuta mudanças atômicas em public.results (atualizada atomicamente em cada voto registrado)
    const resultDocId = `${eventId}_${projectId}`;
    const channelId = `approval_gauge_${resultDocId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'results', filter: `id=eq.${resultDocId}` },
        () => {
          fetchStats();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          fetchStats();
        }
      });

    return () => {
      isSubscribed = false;
      supabase.removeChannel(channel);
    };
  },
};

export default EventService;
