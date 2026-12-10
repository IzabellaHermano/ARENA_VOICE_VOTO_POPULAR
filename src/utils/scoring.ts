/**
 * ARENA VOICE — VOTO POPULAR
 * Módulo Oficial de Cálculo e Classificação de Resultados (Single Source of Truth)
 *
 * Fórmulas Oficiais Obrigatórias:
 * 1. Média por Pergunta = Soma de todas as notas válidas recebidas pela pergunta ÷ Quantidade de avaliações válidas da pergunta
 *    Escala: 1 a 5. Exibição: 1 casa decimal com vírgula (ex: "4,3").
 *    Sem avaliações: exibido como "Sem avaliações" (NÃO computado como 0 e não entra no denominador).
 *
 * 2. Média Geral do Projeto (Voto Popular) = Soma das médias das perguntas válidas ÷ Quantidade de perguntas com avaliação válida
 *    Escala: 1 a 5. Exibição: 1 casa decimal com vírgula (ex: "4,3").
 *    Critérios sem avaliação NÃO entram no cálculo e não reduzem a média.
 *
 * 3. Nota Normalizada do Voto Popular (Percentual) = (Média Geral ÷ 5) × 100
 *    Escala: 0% a 100%. Exibição: 1 casa decimal com vírgula e símbolo % (ex: "86,0%").
 *
 * 4. Contribuição do Voto Popular (Pontuação) = (Média Geral ÷ 5) × Peso Configurado do Voto Popular
 *    Pontuação Máxima Possível = Peso Configurado do Voto Popular.
 *
 * 5. Pontuação do Arena Voice (Cadeiras) [quando habilitado no evento]:
 *    Pontuação Interna (%) = (Soma dos pesos das cadeiras que viraram ÷ Soma dos pesos de todas as cadeiras configuradas) × 100
 *    Contribuição Arena Voice = (Soma dos pesos das cadeiras que viraram ÷ Soma total dos pesos das cadeiras) × Peso Percentual do Arena Voice
 *    Regra fundamental: NÃO redistribuir o peso das cadeiras que não viraram.
 *
 * 6. Nota Final Combinada (Pódio Unificado) [quando Arena Voice habilitado]:
 *    Nota Final = Contribuição do Voto Popular + Contribuição do Arena Voice (Escala: 0 a 100 pontos).
 *    - Projeto sem votos: contribuição do Voto Popular igual a 0 (exibição de média como "Sem avaliações").
 *    - Projeto sem cadeiras viradas: contribuição do Arena Voice igual a 0.
 *    - Projeto com somente um dos componentes: contabiliza somente a contribuição disponível.
 *    - Projeto sem nenhuma avaliação (0 votos e sem registro de cadeiras): não inventa pontuação ("Sem avaliações", rank: null).
 *
 * Diretrizes de Precisão e Classificação:
 * - Cálculos matemáticos executados em precisão completa de ponto flutuante (float64 IEEE-754).
 * - Arredondamento de 1 casa decimal exclusivo para exibição.
 * - Preservação estrita de empates reais (ex: dois projetos empatados em 1º recebem "1º Lugar (Empate)", e o seguinte recebe "3º Lugar").
 */

import type {
  ArenaChairBreakdownItem,
  ArenaVoiceBoardData,
  EventSettings,
  ProjectDocument,
  ResultDocument,
} from '../types';

export interface CriterionScoreItem {
  id: string;
  title: string;
  average: number | null;
  formatted: string;
}

export interface ArenaVoiceSettingsInput {
  useArenaVoice?: boolean;
  arenaVoiceWeight?: number;
  chairsCount?: number;
}

export interface ProjectScoringResult {
  projectId: string;
  name: string;
  description?: string;
  bannerUrl?: string;
  order: number;
  active: boolean;
  totalVotes: number;
  hasEvaluations: boolean;
  hasPopularEvaluations: boolean;
  hasChairEvaluations: boolean;

  // Critérios dinâmicos por evento
  criteriaScores?: CriterionScoreItem[];

  // Configuração de Pesos
  popularVoteWeight: number;
  useArenaVoice: boolean;
  arenaVoiceWeight: number;
  chairsCount: number;

  // Valores brutos de ponto flutuante do Voto Popular (ou null se sem votos)
  rawInnovation: number | null;
  rawImpact: number | null;
  rawDevelopment: number | null;
  rawGeneral: number | null;
  rawPercentage: number | null;
  rawPoints: number | null;

  // Valores brutos do Arena Voice (Cadeiras) e Nota Final Unificada
  turnedChairsCount: number;
  turnedChairsWeight: number;
  totalChairsWeight: number;
  rawArenaVoicePercentage: number;
  rawArenaVoicePoints: number;
  rawFinalScore: number | null;
  chairsBreakdown: ArenaChairBreakdownItem[];

  // Valores formatados para exibição (1 casa decimal)
  formattedInnovation: string;
  formattedImpact: string;
  formattedDevelopment: string;
  formattedGeneral: string;
  formattedPercentage: string;
  formattedPoints: string;
  formattedPopularContribution: string;
  formattedArenaVoicePercentage: string;
  formattedArenaVoicePoints: string;
  formattedFinalScore: string;

  // Posição no ranking (1, 2, 3...) respeitando empates reais (ex: 1º, 1º, 3º...)
  rank: number | null;
  tie: boolean;
}

/**
 * Formata um número decimal com 1 casa decimal e vírgula no padrão brasileiro
 */
export function formatScore(value: number | null | undefined, fallback: string = 'Sem avaliações'): string {
  if (value === null || value === undefined || isNaN(value)) {
    return fallback;
  }
  return value.toFixed(1).replace('.', ',');
}

/**
 * Formata percentual com 1 casa decimal e símbolo %
 */
export function formatPercent(value: number | null | undefined, fallback: string = 'Sem avaliações'): string {
  if (value === null || value === undefined || isNaN(value)) {
    return fallback;
  }
  return `${value.toFixed(1).replace('.', ',')}%`;
}

/**
 * Calcula a pontuação oficial do projeto a partir do resultado consolidado,
 * peso do Voto Popular e configuração do Arena Voice (cadeiras)
 */
export function calculateProjectScore(
  project: { id?: string; name: string; description?: string; bannerUrl?: string; order?: number; active?: boolean },
  resultDoc?: Partial<ResultDocument> | null,
  eventPopularWeight: number = 20,
  configuredQuestions?: Array<{ id: string; title: string; position?: number; active?: boolean }>,
  arenaVoiceConfig?: ArenaVoiceSettingsInput
): ProjectScoringResult {
  const projectId = project.id || '';
  const totalVotes = Number(resultDoc?.totalVotes || 0);

  // Peso do Voto Popular configurado no evento
  const effectivePopularWeight =
    eventPopularWeight !== undefined && eventPopularWeight !== null && !isNaN(eventPopularWeight) && eventPopularWeight >= 0
      ? Number(eventPopularWeight)
      : Number(resultDoc?.popularVoteWeight ?? 20);

  // Configuração do Arena Voice
  const useArenaVoice = Boolean(arenaVoiceConfig?.useArenaVoice);
  const effectiveArenaWeight = useArenaVoice
    ? Number(arenaVoiceConfig?.arenaVoiceWeight ?? resultDoc?.arenaVoiceWeight ?? 0)
    : 0;
  const chairsBreakdown: ArenaChairBreakdownItem[] =
    useArenaVoice && Array.isArray(resultDoc?.chairsBreakdown) ? resultDoc!.chairsBreakdown : [];
  const chairsCount = useArenaVoice
    ? Number(arenaVoiceConfig?.chairsCount || chairsBreakdown.length || 0)
    : 0;

  // Cálculo das Cadeiras do Arena Voice
  let turnedChairsCount = 0;
  let turnedChairsWeight = 0;
  let totalChairsWeight = 0;
  let rawArenaVoicePercentage = 0;
  let rawArenaVoicePoints = 0;

  if (useArenaVoice) {
    if (chairsBreakdown.length > 0) {
      totalChairsWeight = chairsBreakdown.reduce((acc, c) => acc + Number(c.weight || 0), 0);
      const turnedOnes = chairsBreakdown.filter((c) => Boolean(c.turned));
      turnedChairsCount = turnedOnes.length;
      turnedChairsWeight = turnedOnes.reduce((acc, c) => acc + Number(c.weight || 0), 0);
    } else {
      turnedChairsCount = Number(resultDoc?.arenaVoiceTurnedCount || 0);
      turnedChairsWeight = Number(resultDoc?.arenaVoiceTurnedWeight || 0);
      totalChairsWeight = Number(resultDoc?.arenaVoiceTotalWeight || 0);
    }

    if (totalChairsWeight > 0) {
      rawArenaVoicePercentage = (turnedChairsWeight / totalChairsWeight) * 100.0;
      rawArenaVoicePoints = (turnedChairsWeight / totalChairsWeight) * effectiveArenaWeight;
    } else if (resultDoc?.arenaVoicePoints !== undefined && resultDoc.arenaVoicePoints !== null) {
      rawArenaVoicePoints = Number(resultDoc.arenaVoicePoints);
      rawArenaVoicePercentage = Number(resultDoc.arenaVoicePercentage || 0);
    }
  }

  const hasChairEvaluations =
    useArenaVoice &&
    (Boolean(resultDoc?.hasChairRecord) ||
      turnedChairsCount > 0 ||
      rawArenaVoicePoints > 0 ||
      (resultDoc?.finalScore !== undefined && resultDoc?.finalScore !== null && totalVotes === 0));

  // Ordena perguntas configuradas pela posição se informadas (somente perguntas ativas)
  const sortedQuestions = configuredQuestions
    ? [...configuredQuestions]
        .filter((q) => q.active !== false)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : undefined;

  // 1. Métricas das Perguntas e Voto Popular
  let criteriaScores: CriterionScoreItem[] | undefined = undefined;
  let rawInnovation: number | null = null;
  let rawImpact: number | null = null;
  let rawDevelopment: number | null = null;
  let rawGeneral: number | null = null;
  let rawPercentage: number | null = null;
  let rawPoints: number | null = null;

  if (totalVotes === 0) {
    criteriaScores =
      sortedQuestions && sortedQuestions.length > 0
        ? sortedQuestions.map((q) => ({
            id: q.id,
            title: q.title,
            average: null,
            formatted: 'Sem avaliações',
          }))
        : undefined;
  } else {
    const qMetrics: any[] = Array.isArray(resultDoc?.questionsMetrics) ? resultDoc!.questionsMetrics! : [];

    const sumInnovation =
      resultDoc?.sumInnovation !== undefined
        ? Number(resultDoc.sumInnovation)
        : resultDoc?.averageInnovation
        ? Number(resultDoc.averageInnovation) * totalVotes
        : 0;

    const sumImpact =
      resultDoc?.sumImpact !== undefined
        ? Number(resultDoc.sumImpact)
        : resultDoc?.averageImpact
        ? Number(resultDoc.averageImpact) * totalVotes
        : 0;

    const sumDevelopment =
      resultDoc?.sumDevelopment !== undefined
        ? Number(resultDoc.sumDevelopment)
        : resultDoc?.averageDevelopment
        ? Number(resultDoc.averageDevelopment) * totalVotes
        : 0;

    rawInnovation =
      resultDoc?.averageInnovation !== undefined && resultDoc.averageInnovation !== null
        ? Number(resultDoc.averageInnovation)
        : sumInnovation > 0
        ? sumInnovation / totalVotes
        : null;

    rawImpact =
      resultDoc?.averageImpact !== undefined && resultDoc.averageImpact !== null
        ? Number(resultDoc.averageImpact)
        : sumImpact > 0
        ? sumImpact / totalVotes
        : null;

    rawDevelopment =
      resultDoc?.averageDevelopment !== undefined && resultDoc.averageDevelopment !== null
        ? Number(resultDoc.averageDevelopment)
        : sumDevelopment > 0
        ? sumDevelopment / totalVotes
        : null;

    if (sortedQuestions && sortedQuestions.length > 0) {
      criteriaScores = sortedQuestions.map((q) => {
        const qm = qMetrics.find(
          (m: any) =>
            (m.question_id && String(m.question_id).trim().toLowerCase() === String(q.id).trim().toLowerCase()) ||
            (m.id && String(m.id).trim().toLowerCase() === String(q.id).trim().toLowerCase()) ||
            (m.title && m.title.trim().toLowerCase() === q.title.trim().toLowerCase())
        );

        let qAvg: number | null = null;
        if (qm) {
          const hasAnswers = typeof qm.total_answers === 'number' ? qm.total_answers > 0 : true;
          if (typeof qm.average_score === 'number' && (hasAnswers || qm.average_score > 0)) {
            qAvg = Number(qm.average_score);
          } else if (typeof qm.sum_score === 'number' && typeof qm.total_answers === 'number' && qm.total_answers > 0) {
            qAvg = Number(qm.sum_score) / Number(qm.total_answers);
          }
        }

        if (qAvg === null && qMetrics.length === 0 && sortedQuestions.length === 3) {
          const lower = q.title.toLowerCase();
          if (lower.includes('inova') && rawInnovation !== null) {
            qAvg = rawInnovation;
          } else if (lower.includes('impact') && rawImpact !== null) {
            qAvg = rawImpact;
          } else if ((lower.includes('desenv') || lower.includes('tecnol')) && rawDevelopment !== null) {
            qAvg = rawDevelopment;
          }
        }

        return {
          id: q.id,
          title: q.title,
          average: qAvg,
          formatted: qAvg !== null ? formatScore(qAvg) : 'Sem avaliações',
        };
      });
    } else if (qMetrics.length > 0) {
      criteriaScores = qMetrics.map((qm: any) => {
        const avg =
          typeof qm.average_score === 'number'
            ? Number(qm.average_score)
            : qm.total_answers > 0
            ? Number(qm.sum_score) / Number(qm.total_answers)
            : null;
        return {
          id: qm.question_id || qm.id || '',
          title: qm.title || 'Critério',
          average: avg,
          formatted: avg !== null ? formatScore(avg) : 'Sem avaliações',
        };
      });
    }

    let calculatedGeneral: number | null = null;
    if (criteriaScores && criteriaScores.length > 0) {
      const validScores = criteriaScores.filter((c) => c.average !== null && !isNaN(c.average));
      if (validScores.length > 0) {
        calculatedGeneral = validScores.reduce((acc, c) => acc + c.average!, 0) / validScores.length;
      }
    }

    if (calculatedGeneral === null) {
      const legacyValid = [rawInnovation, rawImpact, rawDevelopment].filter(
        (s): s is number => s !== null && !isNaN(s)
      );
      if (legacyValid.length > 0) {
        calculatedGeneral = legacyValid.reduce((acc, s) => acc + s, 0) / legacyValid.length;
      }
    }

    rawGeneral =
      calculatedGeneral !== null
        ? calculatedGeneral
        : resultDoc?.averageGeneral !== undefined &&
          resultDoc.averageGeneral !== null &&
          Number(resultDoc.averageGeneral) > 0
        ? Number(resultDoc.averageGeneral)
        : null;

    if (rawGeneral !== null) {
      rawPercentage = (rawGeneral / 5.0) * 100.0;
      rawPoints = (rawGeneral / 5.0) * effectivePopularWeight;
    }
  }

  const hasPopularEvaluations = rawGeneral !== null && totalVotes > 0;

  // 2. Nota Final Unificada
  let hasEvaluations = hasPopularEvaluations;
  let rawFinalScore: number | null = rawPoints;

  if (useArenaVoice) {
    hasEvaluations = hasPopularEvaluations || hasChairEvaluations;
    if (hasEvaluations) {
      const popularContrib = rawPoints !== null ? rawPoints : 0;
      rawFinalScore = popularContrib + rawArenaVoicePoints;
    } else {
      rawFinalScore = null;
    }
  }

  return {
    projectId,
    name: project.name,
    description: project.description,
    bannerUrl: project.bannerUrl,
    order: project.order ?? 1,
    active: project.active ?? true,
    totalVotes,
    hasEvaluations,
    hasPopularEvaluations,
    hasChairEvaluations,
    criteriaScores,
    popularVoteWeight: effectivePopularWeight,
    useArenaVoice,
    arenaVoiceWeight: effectiveArenaWeight,
    chairsCount,
    rawInnovation,
    rawImpact,
    rawDevelopment,
    rawGeneral,
    rawPercentage,
    rawPoints,
    turnedChairsCount,
    turnedChairsWeight,
    totalChairsWeight,
    rawArenaVoicePercentage,
    rawArenaVoicePoints,
    rawFinalScore,
    chairsBreakdown,
    formattedInnovation: formatScore(rawInnovation),
    formattedImpact: formatScore(rawImpact),
    formattedDevelopment: formatScore(rawDevelopment),
    formattedGeneral: formatScore(rawGeneral),
    formattedPercentage: formatPercent(rawPercentage),
    formattedPoints: formatScore(rawPoints),
    formattedPopularContribution: useArenaVoice
      ? hasEvaluations
        ? formatScore(rawPoints !== null ? rawPoints : 0)
        : 'Sem avaliações'
      : formatScore(rawPoints),
    formattedArenaVoicePercentage: useArenaVoice
      ? hasEvaluations
        ? formatPercent(rawArenaVoicePercentage)
        : 'Sem avaliações'
      : '0,0%',
    formattedArenaVoicePoints: useArenaVoice
      ? hasEvaluations
        ? formatScore(rawArenaVoicePoints)
        : 'Sem avaliações'
      : '0,0',
    formattedFinalScore: formatScore(rawFinalScore),
    rank: null,
    tie: false,
  };
}

/**
 * Ordena os projetos pelo resultado oficial em precisão completa e atribui ranks com respeito a empates reais
 */
export function rankProjects(items: ProjectScoringResult[]): ProjectScoringResult[] {
  const getPrimaryScore = (p: ProjectScoringResult): number | null =>
    p.useArenaVoice ? p.rawFinalScore : p.rawGeneral;

  // Separa projetos com pelo menos um componente avaliado daqueles sem avaliações
  const evaluated = items.filter((p) => p.hasEvaluations && getPrimaryScore(p) !== null);
  const unevaluated = items.filter((p) => !p.hasEvaluations || getPrimaryScore(p) === null);

  const EPSILON = 1e-9;

  // Ordena avaliados por Nota Final (se Arena Voice) ou Média Geral decrescente
  evaluated.sort((a, b) => {
    const scoreA = getPrimaryScore(a)!;
    const scoreB = getPrimaryScore(b)!;
    if (Math.abs(scoreB - scoreA) > EPSILON) {
      return scoreB - scoreA;
    }
    // Regra de desempate existente para ordenação de exibição: Total de Votos, depois ordem do projeto
    // (Empates no escore primário ainda recebem a mesma colocação e flag tie = true)
    if ((b.totalVotes || 0) !== (a.totalVotes || 0)) {
      return (b.totalVotes || 0) - (a.totalVotes || 0);
    }
    return a.order - b.order;
  });

  // Ordena não avaliados pela ordem sequencial do evento
  unevaluated.sort((a, b) => a.order - b.order);

  // Atribui ranking preservando empates reais (ex: 1º, 1º, 3º)
  const rankedEvaluated: ProjectScoringResult[] = [];

  for (let i = 0; i < evaluated.length; i++) {
    const current = { ...evaluated[i] };

    if (i === 0) {
      current.rank = 1;
      current.tie = false;
    } else {
      const prev = rankedEvaluated[i - 1];
      const isTied = Math.abs(getPrimaryScore(current)! - getPrimaryScore(prev)!) < EPSILON;

      if (isTied) {
        current.rank = prev.rank;
        current.tie = true;
        prev.tie = true;
      } else {
        current.rank = i + 1;
        current.tie = false;
      }
    }

    rankedEvaluated.push(current);
  }

  const formattedUnevaluated = unevaluated.map((p) => ({
    ...p,
    rank: null,
    tie: false,
  }));

  return [...rankedEvaluated, ...formattedUnevaluated];
}

export interface UnifiedEventStandings {
  rankedResults: ProjectScoringResult[];
  firstPlace: ProjectScoringResult | undefined;
  secondPlace: ProjectScoringResult | undefined;
  thirdPlace: ProjectScoringResult | undefined;
  otherPlaces: ProjectScoringResult[];
  topProject: ProjectScoringResult | undefined;
  totalVotesCount: number;
  totalTurnedChairsCount: number;
  useArenaVoice: boolean;
  popularVoteWeight: number;
  arenaVoiceWeight: number;
  chairsCount: number;
}

/**
 * Fonte Única de Verdade (Painel Administrativo + Telão Oficial + Exportação):
 * Consolida projetos, resultados persistidos, configurações de peso, critérios dinâmicos
 * e marcações das cadeiras em uma única apuração unificada e determinística.
 */
export function computeUnifiedEventStandings(params: {
  projects: (
    | ProjectDocument
    | { id: string; name: string; description?: string; bannerUrl?: string; order?: number; active?: boolean }
  )[];
  resultsList: Partial<ResultDocument>[];
  eventSettings?: Partial<EventSettings> | null;
  questions?: Array<{ id: string; title: string; position?: number; active?: boolean }>;
  arenaBoard?: ArenaVoiceBoardData | null;
  eventId?: string;
}): UnifiedEventStandings {
  const { projects, resultsList, eventSettings, questions, arenaBoard, eventId = '' } = params;

  const resultsMap = new Map<string, Partial<ResultDocument>>();
  resultsList.forEach((r) => {
    if (r.projectId) {
      resultsMap.set(r.projectId, r);
    }
  });

  // Detecta de forma segura se o evento utiliza Arena Voice sem depender de um único estado assíncrono
  const hasArenaDataInResults = resultsList.some(
    (r) =>
      Number(r.arenaVoiceWeight || 0) > 0 ||
      Number(r.arenaVoiceTotalWeight || 0) > 0 ||
      (Array.isArray(r.chairsBreakdown) && r.chairsBreakdown.length > 0)
  );
  const useArenaVoice = Boolean(
    eventSettings?.useArenaVoice || arenaBoard?.useArenaVoice || hasArenaDataInResults
  );

  const popularVoteWeight = Number(
    eventSettings?.popularVoteWeight ??
      arenaBoard?.popularVoteWeight ??
      resultsList.find((r) => r.popularVoteWeight !== undefined && r.popularVoteWeight !== null)?.popularVoteWeight ??
      20
  );

  const arenaVoiceWeight = useArenaVoice
    ? Number(
        eventSettings?.arenaVoiceWeight ??
          arenaBoard?.arenaVoiceWeight ??
          resultsList.find((r) => Number(r.arenaVoiceWeight || 0) > 0)?.arenaVoiceWeight ??
          0
      )
    : 0;

  const chairsCount = useArenaVoice
    ? Number(
        eventSettings?.chairsCount ||
          arenaBoard?.chairsCount ||
          resultsList.find((r) => Array.isArray(r.chairsBreakdown) && r.chairsBreakdown.length > 0)?.chairsBreakdown
            ?.length ||
          0
      )
    : 0;

  // Quando o board administrativo das cadeiras estiver disponível, sincroniza eventuais projetos sem breakdown atualizado
  if (useArenaVoice && arenaBoard && arenaBoard.projects.length > 0) {
    const totalChairWeight =
      arenaBoard.totalChairWeight > 0
        ? arenaBoard.totalChairWeight
        : arenaBoard.chairs.reduce((acc, c) => acc + Number(c.weight || 0), 0);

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
      const arenaPts = totalChairWeight > 0 ? (turnedWeight / totalChairWeight) * arenaVoiceWeight : 0;
      const boardHasRecord = Boolean(bp.hasChairRecord || turnedCount > 0);

      if (!existing) {
        resultsMap.set(bp.projectId, {
          id: eventId ? `${eventId}_${bp.projectId}` : bp.projectId,
          eventId,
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
          popularVoteWeight,
          questionsMetrics: [],
          arenaVoiceTurnedCount: turnedCount,
          arenaVoiceTurnedWeight: turnedWeight,
          arenaVoiceTotalWeight: totalChairWeight,
          arenaVoicePercentage: arenaPct,
          arenaVoicePoints: arenaPts,
          arenaVoiceWeight,
          finalScore: boardHasRecord ? arenaPts : null,
          chairsBreakdown: breakdownFromBoard,
          hasChairRecord: boardHasRecord,
          updatedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
        });
      } else {
        const existingTurned = existing.arenaVoiceTurnedCount ?? 0;
        const needsBoardSync =
          !existing.chairsBreakdown ||
          existing.chairsBreakdown.length === 0 ||
          existingTurned !== turnedCount ||
          (boardHasRecord && !existing.hasChairRecord);

        if (needsBoardSync) {
          const popPts = (existing.totalVotes ?? 0) > 0 ? (existing.popularPoints ?? 0) : 0;
          const effectiveHasAny = (existing.totalVotes ?? 0) > 0 || boardHasRecord;
          resultsMap.set(bp.projectId, {
            ...existing,
            arenaVoiceTurnedCount: turnedCount,
            arenaVoiceTurnedWeight: turnedWeight,
            arenaVoiceTotalWeight: totalChairWeight,
            arenaVoicePercentage: arenaPct,
            arenaVoicePoints: arenaPts,
            arenaVoiceWeight,
            chairsBreakdown: breakdownFromBoard,
            hasChairRecord: Boolean(existing.hasChairRecord || boardHasRecord),
            finalScore: effectiveHasAny ? popPts + arenaPts : null,
          });
        }
      }
    });
  }

  const rankedResults = buildRankedResults(
    projects,
    resultsMap,
    popularVoteWeight,
    questions,
    useArenaVoice
      ? {
          useArenaVoice: true,
          arenaVoiceWeight,
          chairsCount,
        }
      : undefined
  );

  const firstPlace = rankedResults.find((p) => p.rank === 1 && p.hasEvaluations);
  const secondPlace = rankedResults.find((p) => p.rank === 2 && p.hasEvaluations);
  const thirdPlace = rankedResults.find((p) => p.rank === 3 && p.hasEvaluations);
  const otherPlaces = rankedResults.filter(
    (p) => p !== firstPlace && p !== secondPlace && p !== thirdPlace
  );

  const totalVotesCount = rankedResults.reduce((acc, p) => acc + (p.totalVotes || 0), 0);
  const totalTurnedChairsCount = rankedResults.reduce((acc, p) => acc + (p.turnedChairsCount || 0), 0);

  return {
    rankedResults,
    firstPlace,
    secondPlace,
    thirdPlace,
    otherPlaces,
    topProject: firstPlace,
    totalVotesCount,
    totalTurnedChairsCount,
    useArenaVoice,
    popularVoteWeight,
    arenaVoiceWeight,
    chairsCount,
  };
}

/**
 * Consolida uma lista de projetos e seus respectivos documentos de resultado
 */
export function buildRankedResults(
  projects: (
    | ProjectDocument
    | { id: string; name: string; description?: string; bannerUrl?: string; order?: number; active?: boolean }
  )[],
  resultsMap: Map<string, Partial<ResultDocument>> | Record<string, Partial<ResultDocument>>,
  eventPopularWeight: number = 20,
  configuredQuestions?: Array<{ id: string; title: string; position?: number; active?: boolean }>,
  arenaVoiceConfig?: ArenaVoiceSettingsInput
): ProjectScoringResult[] {
  const getDoc = (id: string): Partial<ResultDocument> | undefined => {
    if (resultsMap instanceof Map) {
      return resultsMap.get(id);
    }
    return resultsMap[id];
  };

  const calculated = projects.map((project) => {
    const resDoc = getDoc(project.id || '');
    return calculateProjectScore(project, resDoc, eventPopularWeight, configuredQuestions, arenaVoiceConfig);
  });

  return rankProjects(calculated);
}
