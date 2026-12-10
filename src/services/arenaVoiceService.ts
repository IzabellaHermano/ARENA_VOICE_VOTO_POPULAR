/**
 * ARENA VOICE — VOTO POPULAR
 * Serviço Oficial de Gerenciamento das Cadeiras (Arena Voice Integration)
 *
 * Responsável por:
 * 1. Configurar se o evento utiliza Arena Voice, pesos (soma = 100%) e cadeiras (1..5)
 * 2. Consultar o painel completo das cadeiras e marcações por projeto
 * 3. Gravar/corrigir marcações individuais de cadeiras com auditoria e recálculo imediato
 * 4. Validar todas as regras de negócio antes do envio ao servidor PostgreSQL
 */

import { supabase, isSupabaseConfigured } from '@/supabase/client';
import {
  ArenaChairAuditLog,
  ArenaChairConfig,
  ArenaVoiceBoardData,
  ArenaVoiceBoardProject,
  ArenaVoiceConfigData,
  ProjectChairState,
} from '@/types';
import { formatUserErrorMessage, logTechnicalError } from '@/utils/errorHandler';

export interface ConfigureArenaVoicePayload {
  eventId: string;
  useArenaVoice: boolean;
  popularVoteWeight: number;
  arenaVoiceWeight: number;
  chairs: Array<{ chairNumber?: number; label?: string; weight: number }>;
  forceRecalculate?: boolean;
  auditReason?: string;
}

export interface ChairToggleInput {
  chairNumber: number;
  turned: boolean;
}

function mapChairConfig(raw: any): ArenaChairConfig {
  return {
    id: raw.id,
    eventId: raw.event_id,
    chairNumber: Number(raw.chair_number),
    label: raw.label || `Cadeira ${raw.chair_number}`,
    weight: Number(raw.weight),
  };
}

function mapChairState(raw: any): ProjectChairState {
  return {
    chairId: raw.chair_id,
    chairNumber: Number(raw.chair_number),
    label: raw.label || `Cadeira ${raw.chair_number}`,
    weight: Number(raw.weight),
    turned: Boolean(raw.turned),
    updatedAt: raw.updated_at || null,
    updatedBy: raw.updated_by || null,
    updatedByName: raw.updated_by_name || null,
  };
}

function mapBoardProject(raw: any): ArenaVoiceBoardProject {
  return {
    projectId: raw.project_id,
    projectName: raw.project_name || 'Projeto',
    projectCategory: raw.project_category || '',
    projectOrder: Number(raw.project_order ?? 1),
    active: raw.active !== false,
    hasChairRecord: Boolean(raw.has_chair_record),
    chairStates: Array.isArray(raw.chair_states) ? raw.chair_states.map(mapChairState) : [],
    turnedCount: Number(raw.turned_count ?? 0),
    turnedWeight: Number(raw.turned_weight ?? 0),
  };
}

function mapAuditLog(raw: any): ArenaChairAuditLog {
  return {
    id: raw.id,
    eventId: raw.event_id,
    projectId: raw.project_id,
    projectName: raw.project_name || 'Projeto',
    chairNumber: Number(raw.chair_number),
    oldTurned: raw.old_turned === null || raw.old_turned === undefined ? null : Boolean(raw.old_turned),
    newTurned: Boolean(raw.new_turned),
    changedBy: raw.changed_by || null,
    changedByName: raw.changed_by_name || 'Administrador',
    changedAt: raw.changed_at,
    actionType: raw.action_type || 'chair_toggle',
  };
}

export class ArenaVoiceService {
  /**
   * Validação estrita client-side espelhando as regras do banco
   */
  static validateConfiguration(payload: ConfigureArenaVoicePayload): void {
    if (!payload.eventId) {
      throw new Error('Identificador do evento é obrigatório.');
    }

    if (!payload.useArenaVoice) {
      const pop = Number(payload.popularVoteWeight);
      if (isNaN(pop) || pop < 0 || pop > 100) {
        throw new Error('O peso do Voto Popular deve ser entre 0% e 100%.');
      }
      return;
    }

    const pop = Number(payload.popularVoteWeight);
    const arena = Number(payload.arenaVoiceWeight);

    if (isNaN(pop) || pop <= 0 || pop >= 100) {
      throw new Error('O peso do Voto Popular deve ser maior que 0% e menor que 100%.');
    }
    if (isNaN(arena) || arena <= 0 || arena >= 100) {
      throw new Error('O peso do Arena Voice deve ser maior que 0% e menor que 100%.');
    }
    if (Math.abs(pop + arena - 100) > 0.01) {
      throw new Error('O peso do Voto Popular e o peso do Arena Voice devem totalizar exatamente 100%.');
    }

    if (!Array.isArray(payload.chairs) || payload.chairs.length < 1 || payload.chairs.length > 5) {
      throw new Error('Configure entre 1 e 5 cadeiras para o Arena Voice.');
    }

    payload.chairs.forEach((chair, idx) => {
      const w = Number(chair.weight);
      if (isNaN(w) || w <= 0) {
        throw new Error(`A Cadeira ${idx + 1} deve possuir um peso positivo maior que zero.`);
      }
    });
  }

  /**
   * Obtém configuração do Arena Voice do evento e status de travas históricas
   */
  static async getConfig(eventId: string): Promise<ArenaVoiceConfigData> {
    if (!eventId) {
      throw new Error('ID do evento é obrigatório.');
    }

    if (!isSupabaseConfigured) {
      return {
        eventId,
        useArenaVoice: false,
        popularVoteWeight: 20,
        arenaVoiceWeight: 0,
        chairsCount: 0,
        chairs: [],
        hasVotes: false,
        hasChairEvaluations: false,
        isLocked: false,
        resultsPublished: false,
      };
    }

    const { data, error } = await supabase.rpc('get_arena_voice_config', {
      p_event_id: eventId,
    });

    if (error) {
      // Se a RPC ainda não foi publicada no banco, retorna configuração padrão segura sem quebrar UI
      const msg = (error.message || '').toLowerCase();
      if (error.code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist')) {
        return {
          eventId,
          useArenaVoice: false,
          popularVoteWeight: 20,
          arenaVoiceWeight: 0,
          chairsCount: 0,
          chairs: [],
          hasVotes: false,
          hasChairEvaluations: false,
          isLocked: false,
          resultsPublished: false,
        };
      }
      logTechnicalError(error, { operation: 'Consultar Configuração Arena Voice', eventId });
      throw new Error(formatUserErrorMessage(error, { operation: 'Consultar Configuração Arena Voice', eventId }));
    }

    const raw = data as any;
    return {
      eventId: raw.event_id || eventId,
      useArenaVoice: Boolean(raw.use_arena_voice),
      popularVoteWeight: Number(raw.popular_vote_weight ?? 20),
      arenaVoiceWeight: Number(raw.arena_voice_weight ?? 0),
      chairsCount: Number(raw.chairs_count ?? 0),
      chairs: Array.isArray(raw.chairs) ? raw.chairs.map(mapChairConfig) : [],
      hasVotes: Boolean(raw.has_votes),
      hasChairEvaluations: Boolean(raw.has_chair_evaluations),
      isLocked: Boolean(raw.is_locked),
      resultsPublished: Boolean(raw.results_published),
    };
  }

  /**
   * Salva ou atualiza configuração completa do Arena Voice no evento
   */
  static async configureEvent(payload: ConfigureArenaVoicePayload): Promise<{
    success: boolean;
    useArenaVoice: boolean;
    popularVoteWeight: number;
    arenaVoiceWeight: number;
    chairsCount: number;
    chairs: ArenaChairConfig[];
  }> {
    this.validateConfiguration(payload);

    if (!isSupabaseConfigured) {
      return {
        success: true,
        useArenaVoice: payload.useArenaVoice,
        popularVoteWeight: payload.popularVoteWeight,
        arenaVoiceWeight: payload.arenaVoiceWeight,
        chairsCount: payload.useArenaVoice ? payload.chairs.length : 0,
        chairs: payload.useArenaVoice
          ? payload.chairs.map((c, idx) => ({
              chairNumber: idx + 1,
              label: c.label?.trim() || `Cadeira ${idx + 1}`,
              weight: Number(c.weight),
            }))
          : [],
      };
    }

    const formattedChairs = payload.useArenaVoice
      ? payload.chairs.map((c, idx) => ({
          chair_number: idx + 1,
          label: c.label?.trim() || `Cadeira ${idx + 1}`,
          weight: Number(c.weight),
        }))
      : [];

    const { data, error } = await supabase.rpc('configure_arena_voice_event', {
      p_event_id: payload.eventId,
      p_use_arena_voice: payload.useArenaVoice,
      p_popular_vote_weight: Number(payload.popularVoteWeight),
      p_arena_voice_weight: payload.useArenaVoice ? Number(payload.arenaVoiceWeight) : 0,
      p_chairs_weights: formattedChairs,
      p_force_recalculate: Boolean(payload.forceRecalculate),
      p_audit_reason: payload.auditReason?.trim() || null,
    });

    if (error) {
      logTechnicalError(error, { operation: 'Configurar Arena Voice', eventId: payload.eventId });
      // Repassa mensagens claras de trava histórica ou validação
      const rawMsg = error.message || '';
      if (
        rawMsg.includes('Configuração bloqueada') ||
        rawMsg.includes('publicados') ||
        rawMsg.includes('100%') ||
        rawMsg.includes('Cadeira') ||
        rawMsg.includes('Acesso negado')
      ) {
        throw new Error(rawMsg);
      }
      throw new Error(formatUserErrorMessage(error, { operation: 'Configurar Arena Voice', eventId: payload.eventId }));
    }

    const res = data as any;
    return {
      success: Boolean(res?.success ?? true),
      useArenaVoice: Boolean(res?.use_arena_voice),
      popularVoteWeight: Number(res?.popular_vote_weight ?? payload.popularVoteWeight),
      arenaVoiceWeight: Number(res?.arena_voice_weight ?? payload.arenaVoiceWeight),
      chairsCount: Number(res?.chairs_count ?? formattedChairs.length),
      chairs: Array.isArray(res?.chairs) ? res.chairs.map(mapChairConfig) : [],
    };
  }

  /**
   * Consulta o painel completo de marcação de cadeiras e auditoria para o evento
   */
  static async getBoard(eventId: string): Promise<ArenaVoiceBoardData> {
    if (!eventId) {
      throw new Error('ID do evento é obrigatório.');
    }

    const { data, error } = await supabase.rpc('get_arena_voice_board', {
      p_event_id: eventId,
    });

    if (error) {
      logTechnicalError(error, { operation: 'Carregar Painel Arena Voice', eventId });
      const rawMsg = error.message || '';
      if (error.code === '42883' || rawMsg.includes('does not exist') || rawMsg.includes('could not find')) {
        throw new Error(
          'Módulo de banco de dados do Arena Voice (cadeiras) ainda não foi aplicado no Supabase. Execute os scripts SQL da funcionalidade.'
        );
      }
      throw new Error(formatUserErrorMessage(error, { operation: 'Carregar Painel Arena Voice', eventId }));
    }

    const raw = data as any;
    return {
      eventId: raw.event_id,
      eventName: raw.event_name || 'Evento',
      eventStatus: raw.event_status || 'draft',
      resultsPublished: Boolean(raw.results_published),
      useArenaVoice: Boolean(raw.use_arena_voice),
      popularVoteWeight: Number(raw.popular_vote_weight ?? 20),
      arenaVoiceWeight: Number(raw.arena_voice_weight ?? 0),
      chairsCount: Number(raw.chairs_count ?? 0),
      totalChairWeight: Number(raw.total_chair_weight ?? 0),
      chairs: Array.isArray(raw.chairs) ? raw.chairs.map(mapChairConfig) : [],
      projects: Array.isArray(raw.projects) ? raw.projects.map(mapBoardProject) : [],
      auditLogs: Array.isArray(raw.audit_logs) ? raw.audit_logs.map(mapAuditLog) : [],
    };
  }

  /**
   * Grava ou corrige as marcações individuais de cadeiras de um projeto
   */
  static async saveProjectChairs(
    eventId: string,
    projectId: string,
    chairs: ChairToggleInput[]
  ): Promise<{ success: boolean }> {
    if (!eventId || !projectId) {
      throw new Error('Evento e projeto são obrigatórios para registrar as cadeiras.');
    }

    const payload = chairs.map((c) => ({
      chair_number: c.chairNumber,
      turned: Boolean(c.turned),
    }));

    const { data, error } = await supabase.rpc('upsert_project_chair_evaluations', {
      p_event_id: eventId,
      p_project_id: projectId,
      p_chairs: payload,
    });

    if (error) {
      logTechnicalError(error, { operation: 'Registrar Cadeiras do Projeto', eventId, projectId });
      const rawMsg = error.message || '';
      if (
        rawMsg.includes('publicados') ||
        rawMsg.includes('Acesso negado') ||
        rawMsg.includes('inexistente') ||
        rawMsg.includes('outro evento')
      ) {
        throw new Error(rawMsg);
      }
      throw new Error(
        formatUserErrorMessage(error, { operation: 'Registrar Cadeiras do Projeto', eventId, projectId })
      );
    }

    return { success: Boolean((data as any)?.success ?? true) };
  }
}

export default ArenaVoiceService;
