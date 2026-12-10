import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminEvent } from '@/contexts/AdminEventContext';
import { ArenaVoiceService } from '@/services/arenaVoiceService';
import { ArenaVoiceBoardData, ArenaVoiceBoardProject } from '@/types';
import { handleUserError } from '@/utils/errorHandler';
import {
  Armchair,
  Trophy,
  Percent,
  Layers,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  History,
  Loader2,
  Lock,
  BarChart3,
  RefreshCw,
} from 'lucide-react';

export const AdminArenaVoicePage: React.FC = () => {
  const navigate = useNavigate();
  const { currentEventId, isEventAdmin } = useAdminEvent();
  const activeEventId = currentEventId || '';

  useEffect(() => {
    if (!currentEventId) {
      navigate('/admin/eventos', { replace: true });
    }
  }, [currentEventId, navigate]);

  const [board, setBoard] = useState<ArenaVoiceBoardData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [savingProjectIds, setSavingProjectIds] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    if (!activeEventId) return;
    setErrorMessage(null);
    try {
      const data = await ArenaVoiceService.getBoard(activeEventId);
      setBoard(data);
    } catch (err: any) {
      setErrorMessage(
        err?.message || handleUserError(err, { operation: 'Carregar Cadeiras Arena Voice', eventId: activeEventId })
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeEventId]);

  useEffect(() => {
    setIsLoading(true);
    setBoard(null);
    loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    if (successMessage) {
      const t = setTimeout(() => setSuccessMessage(null), 4000);
      return () => clearTimeout(t);
    }
  }, [successMessage]);

  const handleSetChairState = async (
    project: ArenaVoiceBoardProject,
    chairNumber: number,
    newTurned: boolean
  ) => {
    if (!isEventAdmin) {
      setErrorMessage('Acesso restrito: apenas Administradores ou Superadministradores podem alterar as cadeiras.');
      return;
    }

    if (board?.resultsPublished) {
      setErrorMessage(
        'Os resultados deste evento já foram publicados no Telão. Oculte a publicação na tela de Resultados antes de corrigir as cadeiras.'
      );
      return;
    }

    if (savingProjectIds[project.projectId]) return;

    const currentState = project.chairStates.find((c) => c.chairNumber === chairNumber);
    if (currentState && currentState.turned === newTurned && project.hasChairRecord) {
      return;
    }

    setErrorMessage(null);
    setSavingProjectIds((prev) => ({ ...prev, [project.projectId]: true }));

    // Monta o estado completo de todas as cadeiras configuradas para o projeto
    const updatedChairs = project.chairStates.map((c) => ({
      chairNumber: c.chairNumber,
      turned: c.chairNumber === chairNumber ? newTurned : c.turned,
    }));

    try {
      await ArenaVoiceService.saveProjectChairs(activeEventId, project.projectId, updatedChairs);

      // Atualiza estado local otimizado e recarrega auditoria do servidor
      await loadBoard();
      setSuccessMessage(
        `Cadeira ${chairNumber} do projeto "${project.projectName}" atualizada para "${
          newTurned ? 'Virou' : 'Não virou'
        }" e resultado recalculado.`
      );
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          handleUserError(err, {
            operation: 'Atualizar Cadeira Arena Voice',
            eventId: activeEventId,
            projectId: project.projectId,
          })
      );
    } finally {
      setSavingProjectIds((prev) => ({ ...prev, [project.projectId]: false }));
    }
  };

  const computeProjectPreview = (project: ArenaVoiceBoardProject) => {
    const totalW = board?.totalChairWeight || 0;
    const arenaW = board?.arenaVoiceWeight || 0;
    const turnedW = project.chairStates
      .filter((c) => c.turned)
      .reduce((acc, c) => acc + Number(c.weight || 0), 0);
    const turnedCount = project.chairStates.filter((c) => c.turned).length;
    const internalPct = totalW > 0 ? (turnedW / totalW) * 100 : 0;
    const contributionPts = totalW > 0 ? (turnedW / totalW) * arenaW : 0;

    return {
      turnedCount,
      turnedW,
      internalPct,
      contributionPts,
    };
  };

  const totalEventTurnedChairs = useMemo(() => {
    if (!board) return 0;
    return board.projects.reduce((acc, p) => acc + p.turnedCount, 0);
  }, [board]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-3">
        <Loader2 className="w-10 h-10 text-arena-red animate-spin" />
        <p className="text-xs text-gray-400 font-mono">Carregando painel do Arena Voice...</p>
      </div>
    );
  }

  if (board && !board.useArenaVoice) {
    return (
      <div className="max-w-3xl mx-auto py-12">
        <div className="bg-arena-card border border-arena-border rounded-3xl p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-gray-400">
            <Armchair className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-black text-white">Arena Voice não habilitado neste evento</h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed max-w-lg mx-auto">
            O evento <strong className="text-white">{board.eventName}</strong> está configurado para utilizar exclusivamente o <strong className="text-emerald-400">Voto Popular</strong>.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/admin/resultados')}
              className="px-4 py-2.5 rounded-xl bg-arena-red text-white text-xs font-bold hover:opacity-90 transition-opacity"
            >
              Ir para Resultados
            </button>
            {isEventAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admin/configuracoes')}
                className="px-4 py-2.5 rounded-xl bg-white/10 border border-white/15 text-gray-200 text-xs font-bold hover:bg-white/15 transition-colors"
              >
                Configurações do Evento
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-arena-border/60 pb-5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-arena-red/15 text-arena-red border border-arena-red/30 text-xs font-bold uppercase tracking-wider mb-2">
            <Armchair className="w-3.5 h-3.5" />
            <span>Avaliação das Cadeiras • Arena Voice</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            {board?.eventName || 'Arena Voice'}
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Registre individualmente quais cadeiras viraram para cada projeto. A nota é combinada automaticamente com o Voto Popular.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadBoard}
            className="px-3.5 py-2.5 rounded-xl bg-arena-card hover:bg-white/10 border border-arena-border text-gray-200 text-xs font-bold flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/admin/resultados')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-arena-gold/20 to-amber-600/20 hover:from-arena-gold/30 hover:to-amber-600/30 text-arena-gold border border-arena-gold/40 text-xs font-bold flex items-center gap-2 transition-all"
          >
            <BarChart3 className="w-4 h-4" />
            <span>Ver Pódio Unificado</span>
          </button>
        </div>
      </div>

      {/* Alertas */}
      {successMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2 animate-fade-in">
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

      {!isEventAdmin && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <span>
            <strong className="text-amber-200">Modo Somente Leitura (Operador):</strong> Você pode visualizar as marcações das cadeiras deste evento. Apenas o Administrador do evento ou Superadministrador pode registrar ou corrigir cadeiras.
          </span>
        </div>
      )}

      {board?.resultsPublished && (
        <div className="p-4 rounded-2xl bg-arena-gold/10 border border-arena-gold/30 text-arena-gold text-xs flex items-center gap-3">
          <Lock className="w-5 h-5 shrink-0" />
          <span>
            <strong>Resultados Publicados no Telão:</strong> Para garantir a integridade da exibição pública, oculte a divulgação na tela de Resultados antes de corrigir marcações de cadeiras.
          </span>
        </div>
      )}

      {/* 5 Cards de Resumo Exigidos na Etapa 2 */}
      {board && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-arena-gold" />
              Evento
            </span>
            <div className="text-sm font-black text-white mt-1.5 line-clamp-1" title={board.eventName}>
              {board.eventName}
            </div>
            <span className="text-[10px] text-gray-500 font-mono">
              {totalEventTurnedChairs} viradas no evento
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border">
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center gap-1.5">
              <Armchair className="w-3.5 h-3.5 text-arena-red" />
              Cadeiras Configuradas
            </span>
            <div className="text-2xl font-black text-white mt-1 font-mono">{board.chairsCount}</div>
            <span className="text-[10px] text-gray-500 font-mono">
              Soma dos pesos: {board.totalChairWeight}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-red/30 bg-gradient-to-br from-arena-red/10 to-transparent">
            <span className="text-[10px] font-bold uppercase text-arena-red flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5" />
              Peso Arena Voice
            </span>
            <div className="text-2xl font-black text-white mt-1 font-mono">
              {board.arenaVoiceWeight}%
            </div>
            <span className="text-[10px] text-gray-400">Máximo {board.arenaVoiceWeight} pts</span>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 to-transparent">
            <span className="text-[10px] font-bold uppercase text-emerald-400 flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5" />
              Peso Voto Popular
            </span>
            <div className="text-2xl font-black text-white mt-1 font-mono">
              {board.popularVoteWeight}%
            </div>
            <span className="text-[10px] text-gray-400">Máximo {board.popularVoteWeight} pts</span>
          </div>

          <div className="p-4 rounded-2xl bg-arena-card border border-arena-border col-span-2 md:col-span-1">
            <span className="text-[10px] font-bold uppercase text-gray-400 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-arena-blue" />
              Total de Projetos
            </span>
            <div className="text-2xl font-black text-arena-blueLight mt-1 font-mono">
              {board.projects.length}
            </div>
            <span className="text-[10px] text-gray-500">Cadastrados no evento</span>
          </div>
        </div>
      )}

      {/* Legenda de Pesos Individuais das Cadeiras */}
      {board && board.chairs.length > 0 && (
        <div className="bg-arena-card border border-arena-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400 mr-1">
              Pesos das Cadeiras:
            </span>
            {board.chairs.map((chair) => {
              const sharePct =
                board.totalChairWeight > 0 ? (chair.weight / board.totalChairWeight) * 100 : 0;
              return (
                <div
                  key={chair.chairNumber}
                  className="px-3 py-1.5 rounded-xl bg-arena-black border border-arena-border flex items-center gap-2 text-xs"
                >
                  <Armchair className="w-3.5 h-3.5 text-arena-gold" />
                  <span className="font-bold text-white">{chair.label}</span>
                  <span className="font-mono text-arena-gold font-black">Peso {chair.weight}</span>
                  <span className="text-[10px] text-gray-500 font-mono">
                    ({sharePct.toFixed(1).replace('.', ',')}%)
                  </span>
                </div>
              );
            })}
          </div>
          <div className="text-[11px] text-gray-400 font-mono">
            Fórmula: (Soma Pesos Virados ÷ {board.totalChairWeight}) × {board.arenaVoiceWeight}%
          </div>
        </div>
      )}

      {/* Tabela Principal de Marcação das Cadeiras por Projeto */}
      {board && (
        <div className="bg-arena-card border border-arena-border rounded-2xl overflow-hidden shadow-xl">
          <div className="p-4 sm:p-5 border-b border-arena-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Registro Individual de Cadeiras por Projeto
              </h2>
              <p className="text-xs text-gray-400">
                Selecione <strong className="text-emerald-400">Virou</strong> ou{' '}
                <strong className="text-gray-300">Não virou</strong> em cada cadeira configurada. Cada alteração é gravada e auditada automaticamente.
              </p>
            </div>
          </div>

          {board.projects.length === 0 ? (
            <div className="p-12 text-center text-gray-400 text-sm">
              Nenhum projeto cadastrado neste evento. Cadastre projetos na aba <strong>Projetos</strong> para registrar as cadeiras.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-arena-black text-gray-400 uppercase tracking-wider text-[11px] border-b border-arena-border">
                  <tr>
                    <th className="py-3.5 px-4 min-w-[200px]">Projeto</th>
                    {board.chairs.map((chair) => (
                      <th key={chair.chairNumber} className="py-3.5 px-3 text-center min-w-[140px]">
                        <div className="text-white font-bold">{chair.label}</div>
                        <div className="text-[10px] text-arena-gold font-mono normal-case">
                          Peso {chair.weight}
                        </div>
                      </th>
                    ))}
                    <th className="py-3.5 px-3 text-center">Total Viradas</th>
                    <th className="py-3.5 px-4 text-center bg-arena-red/10 text-arena-gold font-bold">
                      Arena Voice ({board.arenaVoiceWeight} pts)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-arena-border/50 text-gray-200">
                  {board.projects.map((project) => {
                    const preview = computeProjectPreview(project);
                    const isSaving = Boolean(savingProjectIds[project.projectId]);
                    const disabled = !isEventAdmin || board.resultsPublished || isSaving;

                    // Última atualização para auditoria visual rápida na linha
                    const lastEdited = project.chairStates
                      .filter((c) => Boolean(c.updatedAt))
                      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];

                    return (
                      <tr key={project.projectId} className="hover:bg-white/[0.03] transition-colors">
                        <td className="py-4 px-4">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center font-mono text-[10px] font-bold text-gray-400 shrink-0">
                              #{project.projectOrder}
                            </span>
                            <div>
                              <div className="font-bold text-white text-sm">{project.projectName}</div>
                              {project.projectCategory && (
                                <div className="text-[10px] text-arena-blueLight">{project.projectCategory}</div>
                              )}
                              {lastEdited?.updatedAt && (
                                <div className="text-[10px] text-gray-500 mt-0.5">
                                  Atualizado por {lastEdited.updatedByName || 'Admin'} em{' '}
                                  {new Date(lastEdited.updatedAt).toLocaleString('pt-BR')}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {board.chairs.map((chairCfg) => {
                          const state = project.chairStates.find(
                            (cs) => cs.chairNumber === chairCfg.chairNumber
                          );
                          const isTurned = Boolean(state?.turned);

                          return (
                            <td key={chairCfg.chairNumber} className="py-4 px-2 text-center">
                              <div className="inline-flex rounded-xl bg-arena-black p-1 border border-arena-border/80 gap-1">
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => handleSetChairState(project, chairCfg.chairNumber, true)}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                                    isTurned
                                      ? 'bg-emerald-500 text-black shadow-sm'
                                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                                  } disabled:opacity-60 disabled:cursor-not-allowed`}
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Virou</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => handleSetChairState(project, chairCfg.chairNumber, false)}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                                    !isTurned
                                      ? 'bg-white/15 text-white border border-white/15'
                                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                                  } disabled:opacity-60 disabled:cursor-not-allowed`}
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>Não virou</span>
                                </button>
                              </div>
                            </td>
                          );
                        })}

                        <td className="py-4 px-3 text-center">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 font-mono font-black text-white">
                            {isSaving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-arena-gold" />
                            ) : (
                              <>
                                <span>{preview.turnedCount}</span>
                                <span className="text-gray-500 font-normal">/ {board.chairsCount}</span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="py-4 px-4 text-center bg-arena-red/5">
                          <div className="font-mono font-black text-base text-arena-gold">
                            {preview.contributionPts.toFixed(1).replace('.', ',')} pts
                          </div>
                          <div className="text-[10px] text-gray-400 font-mono">
                            {preview.internalPct.toFixed(1).replace('.', ',')}% interno
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Trilha de Auditoria das Cadeiras (Admin / Superadmin) */}
      {isEventAdmin && board && (
        <div className="bg-arena-card border border-arena-border rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-arena-border/60 pb-3">
            <div className="flex items-center gap-2 text-sm sm:text-base font-black text-white">
              <History className="w-4 h-4 text-arena-blue" />
              <span>Auditoria das Marcações de Cadeiras</span>
            </div>
            <span className="text-xs text-gray-400 font-mono">{board.auditLogs.length} registros</span>
          </div>

          {board.auditLogs.length === 0 ? (
            <p className="text-xs text-gray-500 text-center py-4 italic">
              Nenhuma marcação ou correção de cadeira registrada até o momento.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-arena-black text-gray-400 uppercase text-[10px] border-b border-arena-border">
                  <tr>
                    <th className="py-2.5 px-3">Data e Hora</th>
                    <th className="py-2.5 px-3">Projeto</th>
                    <th className="py-2.5 px-3">Cadeira</th>
                    <th className="py-2.5 px-3">Estado Anterior</th>
                    <th className="py-2.5 px-3">Novo Estado</th>
                    <th className="py-2.5 px-3 text-right">Responsável</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-arena-border/40 font-mono text-[11px]">
                  {board.auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/5">
                      <td className="py-2.5 px-3 text-gray-400">
                        {new Date(log.changedAt).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-bold text-white">{log.projectName}</td>
                      <td className="py-2.5 px-3 text-arena-gold">Cadeira {log.chairNumber}</td>
                      <td className="py-2.5 px-3 text-gray-400">
                        {log.oldTurned === null ? 'Inicial' : log.oldTurned ? 'Virou' : 'Não virou'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-bold ${
                            log.newTurned ? 'text-emerald-400' : 'text-gray-300'
                          }`}
                        >
                          {log.newTurned ? 'Virou' : 'Não virou'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-sans text-gray-300">
                        {log.changedByName || 'Administrador'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminArenaVoicePage;
