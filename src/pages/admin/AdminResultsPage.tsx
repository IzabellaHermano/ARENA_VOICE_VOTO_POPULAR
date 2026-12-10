import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArenaLogo } from '@/components/branding';
import { EventService, mapResultRow } from '@/services/eventService';
import { useAdminEvent } from '@/contexts/AdminEventContext';
import { ProjectDocument, ResultDocument, EventDocument, EventSettings, ArenaVoiceBoardData, ArenaChairBreakdownItem } from '@/types';
import { SettingsService } from '@/services/settingsService';
import { QuestionService } from '@/services/questionService';
import { ArenaVoiceService } from '@/services/arenaVoiceService';
import { supabase, isSupabaseConfigured } from '@/supabase/client';
import { EventQuestion } from '@/types/supabase';
import { buildRankedResults, ProjectScoringResult } from '@/utils/scoring';
import {
  PublishResultsBanner,
  ProjectResultCard,
  CriteriaComparisonChart,
  ArenaVoiceComparisonChart,
  ParticipationChart,
  ResultsTable,
  ExportModal,
} from '@/components/results';
import {
  Download,
  ExternalLink,
  Trophy,
  Loader2,
  LayoutGrid,
  BarChart3,
  Table as TableIcon,
  Armchair,
} from 'lucide-react';

export const AdminResultsPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentEventId } = useAdminEvent();
  const activeEventId = currentEventId || '';

  // Redireciona para Meus Eventos se nenhum evento foi selecionado
  useEffect(() => {
    if (!currentEventId) {
      navigate('/admin/eventos', { replace: true });
    }
  }, [currentEventId, navigate]);

  const [activeEvent, setActiveEvent] = useState<EventDocument | null>(null);
  const [projects, setProjects] = useState<ProjectDocument[]>([]);
  const [resultsList, setResultsList] = useState<ResultDocument[]>([]);
  const [questions, setQuestions] = useState<EventQuestion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdatingPublish, setIsUpdatingPublish] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'cards' | 'charts' | 'table'>('cards');
  const [eventSettings, setEventSettings] = useState<EventSettings | null>(null);
  const [arenaBoard, setArenaBoard] = useState<ArenaVoiceBoardData | null>(null);

  // Limpa o cache ao alternar de evento para evitar mistura de dados (Teste C)
  useEffect(() => {
    setProjects([]);
    setResultsList([]);
    setQuestions([]);
    setActiveEvent(null);
    setEventSettings(null);
    setArenaBoard(null);
    setIsLoading(true);
  }, [activeEventId]);

  // Carrega e monitora configurações do evento ativo em tempo real
  useEffect(() => {
    if (!activeEventId) return;
    const unsub = SettingsService.subscribeToSettings(
      activeEventId,
      (st) => setEventSettings(st),
      (err) => console.warn('Aviso subscribeToSettings:', err)
    );
    return () => unsub();
  }, [activeEventId]);

  // Carrega e monitora perguntas/critérios configurados do evento ativo
  useEffect(() => {
    if (!activeEventId) return;
    const unsub = QuestionService.subscribeToQuestions(
      activeEventId,
      (qs) => {
        setQuestions(qs || []);
      },
      (err) => console.warn('Aviso subscribeToQuestions:', err)
    );
    return () => unsub();
  }, [activeEventId]);

  // 1. Escuta o evento em tempo real (para status de publicação resultsPublished)
  useEffect(() => {
    if (!activeEventId) return;

    const unsub = EventService.subscribeToCurrentEvent(activeEventId, (ev) => {
      if (ev) {
        setActiveEvent(ev);
      }
    });
    return () => unsub();
  }, [activeEventId]);

  // 2. Escuta os projetos em tempo real exclusivamente do Supabase
  useEffect(() => {
    if (!activeEventId) return;

    const unsub = EventService.subscribeToProjectsList(activeEventId, (projs) => {
      setProjects(projs || []);
      setIsLoading(false);
    });
    return () => unsub();
  }, [activeEventId]);

  // 3. Escuta todos os resultados consolidados do evento em tempo real
  useEffect(() => {
    if (!activeEventId) return;

    // Carga inicial imediata via RPC administrativa para resposta instantânea
    EventService.getAdminResults(activeEventId)
      .then((res) => {
        if (res?.results) {
          setResultsList(res.results.map(mapResultRow));
        } else {
          setResultsList([]);
        }
      })
      .catch((err) => console.warn('Aviso getAdminResults inicial:', err));

    const unsub = EventService.subscribeToAllEventResults(activeEventId, (resList) => {
      setResultsList(resList || []);
    });
    return () => unsub();
  }, [activeEventId]);

  const useArenaVoice = Boolean(eventSettings?.useArenaVoice);

  // 3.1 Sincroniza em tempo real as marcações das cadeiras e pesos quando Arena Voice estiver ativo
  useEffect(() => {
    if (!activeEventId || !useArenaVoice) {
      setArenaBoard(null);
      return;
    }

    let isSubscribed = true;

    const refreshArenaData = async () => {
      try {
        const boardData = await ArenaVoiceService.getBoard(activeEventId);
        if (isSubscribed) {
          setArenaBoard(boardData);
        }
      } catch (err) {
        console.warn('Aviso getBoard em Resultados:', err);
      }
    };

    refreshArenaData();

    if (!isSupabaseConfigured) {
      return () => {
        isSubscribed = false;
      };
    }

    const handleChairUpdate = () => {
      refreshArenaData();
      EventService.getAdminResults(activeEventId)
        .then((res) => {
          if (isSubscribed && res?.results) {
            setResultsList(res.results.map(mapResultRow));
          }
        })
        .catch(() => {});
    };

    const chairChannel = supabase
      .channel(`results_arena_chairs_${activeEventId}_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'project_chair_evaluations', filter: `event_id=eq.${activeEventId}` },
        handleChairUpdate
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_arena_chairs', filter: `event_id=eq.${activeEventId}` },
        handleChairUpdate
      )
      .subscribe();

    return () => {
      isSubscribed = false;
      supabase.removeChannel(chairChannel);
    };
  }, [activeEventId, useArenaVoice]);

  // 4. Constrói o ranking matemático oficial respeitando todas as regras (com ou sem Arena Voice)
  const rankedResults: ProjectScoringResult[] = useMemo(() => {
    const resultsMap = new Map<string, ResultDocument>();
    resultsList.forEach((r) => {
      resultsMap.set(r.projectId, r);
    });

    // Enriquece/sincroniza com dados diretos das cadeiras caso results ainda não tenha sido reconciliado
    if (useArenaVoice && arenaBoard && arenaBoard.projects.length > 0) {
      const totalChairWeight =
        arenaBoard.totalChairWeight > 0
          ? arenaBoard.totalChairWeight
          : arenaBoard.chairs.reduce((acc, c) => acc + Number(c.weight || 0), 0);
      const arenaWeightPct = Number(eventSettings?.arenaVoiceWeight ?? arenaBoard.arenaVoiceWeight ?? 0);

      arenaBoard.projects.forEach((bp) => {
        const existing = resultsMap.get(bp.projectId);
        const breakdownFromBoard: ArenaChairBreakdownItem[] = bp.chairStates.map((c) => ({
          chair_number: c.chairNumber,
          label: c.label,
          weight: c.weight,
          turned: c.turned,
        }));

        const turnedCount = bp.chairStates.filter((c) => c.turned).length;
        const turnedWeight = bp.chairStates
          .filter((c) => c.turned)
          .reduce((acc, c) => acc + Number(c.weight || 0), 0);
        const arenaPct = totalChairWeight > 0 ? (turnedWeight / totalChairWeight) * 100 : 0;
        const arenaPts = totalChairWeight > 0 ? (turnedWeight / totalChairWeight) * arenaWeightPct : 0;
        const boardHasRecord = Boolean(bp.hasChairRecord || turnedCount > 0);

        if (!existing) {
          resultsMap.set(bp.projectId, {
            id: `${activeEventId}_${bp.projectId}`,
            eventId: activeEventId,
            projectId: bp.projectId,
            totalVotes: 0,
            sumInnovation: 0,
            sumImpact: 0,
            sumDevelopment: 0,
            averageInnovation: null,
            averageImpact: null,
            averageDevelopment: null,
            averageGeneral: null,
            percentage: null,
            popularPoints: null,
            popularVoteWeight: eventSettings?.popularVoteWeight ?? arenaBoard.popularVoteWeight ?? 50,
            questionsMetrics: [],
            arenaVoiceTurnedCount: turnedCount,
            arenaVoiceTurnedWeight: turnedWeight,
            arenaVoiceTotalWeight: totalChairWeight,
            arenaVoicePercentage: arenaPct,
            arenaVoicePoints: arenaPts,
            arenaVoiceWeight: arenaWeightPct,
            finalScore: boardHasRecord ? arenaPts : null,
            chairsBreakdown: breakdownFromBoard,
            hasChairRecord: boardHasRecord,
            updatedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
          });
        } else {
          // Garante consistência caso results esteja sem breakdown atualizado ou com total desatualizado
          const existingTurned = existing.arenaVoiceTurnedCount ?? 0;
          const needsBoardSync =
            !existing.chairsBreakdown ||
            existing.chairsBreakdown.length === 0 ||
            existingTurned !== turnedCount ||
            (boardHasRecord && !existing.hasChairRecord);

          if (needsBoardSync) {
            const popPts = existing.totalVotes > 0 ? (existing.popularPoints ?? 0) : 0;
            const effectiveHasAny = existing.totalVotes > 0 || boardHasRecord;
            resultsMap.set(bp.projectId, {
              ...existing,
              arenaVoiceTurnedCount: turnedCount,
              arenaVoiceTurnedWeight: turnedWeight,
              arenaVoiceTotalWeight: totalChairWeight,
              arenaVoicePercentage: arenaPct,
              arenaVoicePoints: arenaPts,
              arenaVoiceWeight: arenaWeightPct,
              chairsBreakdown: breakdownFromBoard,
              hasChairRecord: Boolean(existing.hasChairRecord || boardHasRecord),
              finalScore: effectiveHasAny ? popPts + arenaPts : null,
            });
          }
        }
      });
    }

    return buildRankedResults(
      projects,
      resultsMap,
      eventSettings?.popularVoteWeight ?? 20,
      questions,
      useArenaVoice
        ? {
            useArenaVoice: true,
            arenaVoiceWeight: eventSettings?.arenaVoiceWeight ?? 0,
            chairsCount: eventSettings?.chairsCount ?? 0,
          }
        : undefined
    );
  }, [
    activeEventId,
    projects,
    resultsList,
    arenaBoard,
    eventSettings?.popularVoteWeight,
    eventSettings?.useArenaVoice,
    eventSettings?.arenaVoiceWeight,
    eventSettings?.chairsCount,
    useArenaVoice,
    questions,
  ]);

  // Estatísticas Rápidas
  const totalVotesCount = useMemo(() => {
    return rankedResults.reduce((acc, p) => acc + (p.totalVotes || 0), 0);
  }, [rankedResults]);

  const totalTurnedChairsCount = useMemo(() => {
    return rankedResults.reduce((acc, p) => acc + (p.turnedChairsCount || 0), 0);
  }, [rankedResults]);

  const topProject = rankedResults.find((p) => p.rank === 1);

  // Manipulador de Publicação no Telão
  const handleTogglePublish = async (newStatus: boolean) => {
    setIsUpdatingPublish(true);
    try {
      await EventService.toggleResultsPublished(activeEventId, newStatus);
      setActiveEvent((prev) => (prev ? { ...prev, resultsPublished: newStatus } : null));
    } catch (err) {
      console.warn('Erro ao atualizar status de divulgação:', err);
      // Fallback local se erro
      setActiveEvent((prev) =>
        prev
          ? { ...prev, resultsPublished: newStatus }
          : ({ id: activeEventId, resultsPublished: newStatus } as any)
      );
    } finally {
      setIsUpdatingPublish(false);
    }
  };

  const isPublished = activeEvent?.resultsPublished ?? false;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Principal */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-arena-border/60 pb-5">
        <div>
          <div className="flex items-center gap-3">
            <ArenaLogo variant="textWithSlogan" width={240} />
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-2">
            {useArenaVoice
              ? 'Dashboard Geral de Resultados — Pódio Unificado'
              : 'Dashboard Geral de Resultados — Voto Popular'}
          </h2>
          <p className="text-xs text-gray-400">
            {useArenaVoice
              ? `Consolidação oficial combinando Voto Popular (${eventSettings?.popularVoteWeight ?? 60}%) e Arena Voice (${eventSettings?.arenaVoiceWeight ?? 40}%).`
              : 'Apuração em tempo real com dados agregados do sistema.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botão de Exibição do Telão */}
          <a
            href={activeEventId ? `/telao/${activeEventId}` : '/resultados/telao'}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-gradient-to-r from-arena-gold/20 to-amber-600/20 hover:from-arena-gold/30 hover:to-amber-600/30 text-arena-gold border border-arena-gold/40 text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all shadow-yellow-glow"
          >
            <Trophy className="w-4 h-4 text-arena-gold" />
            <span>Abrir Telão</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>

          {/* Botão de Exportação */}
          <button
            onClick={() => setIsExportModalOpen(true)}
            className="bg-arena-card hover:bg-white/10 text-gray-200 border border-arena-border text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all"
          >
            <Download className="w-4 h-4 text-arena-blueLight" />
            <span>Exportar Relatórios</span>
          </button>
        </div>
      </div>

      {/* Banner de Controle de Divulgação */}
      <PublishResultsBanner
        isPublished={isPublished}
        onTogglePublish={handleTogglePublish}
        isUpdating={isUpdatingPublish}
      />

      {/* Cards de Estatísticas Rápidas do Evento */}
      {useArenaVoice ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400">Total de Projetos</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-white">{projects.length}</span>
              <span className="text-[10px] text-arena-blue font-bold">Na competição</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400">Votos Computados</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-arena-blueLight font-mono">{totalVotesCount}</span>
              <span className="text-[10px] text-gray-400 font-semibold">Únicos</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-emerald-500/30">
            <span className="text-[11px] font-semibold uppercase text-emerald-400">Peso Voto Popular</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-emerald-400 font-mono">
                {eventSettings?.popularVoteWeight ?? 60}%
              </span>
              <span className="text-[10px] text-gray-400">Público</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-red/30">
            <span className="text-[11px] font-semibold uppercase text-arena-red">Peso Arena Voice</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-arena-red font-mono">
                {eventSettings?.arenaVoiceWeight ?? 40}%
              </span>
              <span className="text-[10px] text-gray-400">{eventSettings?.chairsCount ?? 0} cadeiras</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400 flex items-center gap-1">
              <Armchair className="w-3.5 h-3.5 text-arena-gold" />
              Cadeiras Viradas
            </span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-white font-mono">{totalTurnedChairsCount}</span>
              <span className="text-[10px] text-gray-400">No evento</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-gold/30 bg-gradient-to-br from-arena-gold/10 to-transparent">
            <span className="text-[11px] font-bold uppercase text-arena-gold">Líder Atual</span>
            <div className="mt-1">
              <span className="text-sm font-black text-white line-clamp-1 block">
                {topProject ? topProject.name : 'Aguardando'}
              </span>
              <span className="text-xs font-black text-arena-gold font-mono">
                {topProject?.hasEvaluations ? `${topProject.formattedFinalScore} pts` : '-'}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400">Total de Projetos</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-white">{projects.length}</span>
              <span className="text-xs text-arena-blue font-bold">Na competição</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400">Votos Computados</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-arena-blueLight font-mono">{totalVotesCount}</span>
              <span className="text-xs text-gray-400 font-semibold">100% únicos</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-gold/30 bg-gradient-to-br from-arena-gold/10 to-transparent">
            <span className="text-[11px] font-bold uppercase text-arena-gold">Líder Atual</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-sm sm:text-base font-black text-white line-clamp-1">
                {topProject ? topProject.name : 'Aguardando'}
              </span>
              <span className="text-xs font-black text-arena-gold font-mono shrink-0 ml-1">
                {topProject?.hasEvaluations ? `${topProject.formattedPoints} pts` : '-'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[11px] font-semibold uppercase text-gray-400">Peso no Evento</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-black text-emerald-400 font-mono">
                {eventSettings?.popularVoteWeight ?? 20}%
              </span>
              <span className="text-xs text-gray-400 font-semibold">Voto Popular</span>
            </div>
          </div>
        </div>
      )}

      {/* Abas de Visualização do Dashboard */}
      <div className="flex items-center gap-1.5 p-1 bg-black/40 rounded-xl border border-arena-border w-fit">
        <button
          onClick={() => setActiveTab('cards')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === 'cards'
              ? 'bg-arena-red text-white shadow-neon-glow'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Resumo dos Projetos</span>
        </button>

        <button
          onClick={() => setActiveTab('charts')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === 'charts'
              ? 'bg-arena-red text-white shadow-neon-glow'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Gráficos Comparativos</span>
        </button>

        <button
          onClick={() => setActiveTab('table')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === 'table'
              ? 'bg-arena-red text-white shadow-neon-glow'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <TableIcon className="w-3.5 h-3.5" />
          <span>Tabela Detalhada</span>
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center p-12 gap-2 text-arena-blue text-sm">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Carregando resultados...</span>
        </div>
      ) : (
        <>
          {/* Conteúdo da Aba: Cards de Projetos */}
          {activeTab === 'cards' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-6 animate-fade-in">
              {rankedResults.map((project) => (
                <ProjectResultCard
                  key={project.projectId}
                  project={project}
                  popularVoteWeight={eventSettings?.popularVoteWeight ?? 20}
                />
              ))}
            </div>
          )}

          {/* Conteúdo da Aba: Gráficos Comparativos */}
          {activeTab === 'charts' && (
            <div className="space-y-6 animate-fade-in">
              {useArenaVoice && (
                <ArenaVoiceComparisonChart
                  projects={rankedResults}
                  popularVoteWeight={eventSettings?.popularVoteWeight ?? 60}
                  arenaVoiceWeight={eventSettings?.arenaVoiceWeight ?? 40}
                  chairsCount={eventSettings?.chairsCount ?? 0}
                />
              )}
              <CriteriaComparisonChart projects={rankedResults} questions={questions} />
              <ParticipationChart projects={rankedResults} />
            </div>
          )}

          {/* Conteúdo da Aba: Tabela Detalhada */}
          {activeTab === 'table' && (
            <div className="animate-fade-in">
              <ResultsTable
                results={rankedResults}
                questions={questions}
                popularVoteWeight={eventSettings?.popularVoteWeight ?? 20}
                useArenaVoice={useArenaVoice}
                arenaVoiceWeight={eventSettings?.arenaVoiceWeight ?? 0}
                chairsCount={eventSettings?.chairsCount ?? 0}
              />
            </div>
          )}
        </>
      )}

      {/* Modal de Exportação */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        results={rankedResults}
        eventName={activeEvent?.name || 'Arena Voice 2026'}
        popularVoteWeight={eventSettings?.popularVoteWeight ?? 20}
        questions={questions}
      />
    </div>
  );
};

export default AdminResultsPage;
