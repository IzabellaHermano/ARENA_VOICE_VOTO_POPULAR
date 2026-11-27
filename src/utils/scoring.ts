/**
 * ARENA VOICE — VOTO POPULAR
 * Módulo Oficial de Cálculo e Classificação de Resultados (Single Source of Truth)
 *
 * Fórmulas Oficiais Obrigatórias:
 * 1. Média por Pergunta = Soma de todas as notas válidas recebidas pela pergunta ÷ Quantidade de avaliações válidas da pergunta
 *    Escala: 1 a 5. Exibição: 1 casa decimal com vírgula (ex: "4,3").
 *    Sem avaliações: exibido como "Sem avaliações" (NÃO computado como 0 e não entra no denominador).
 *
 * 2. Média Geral do Projeto = Soma das médias das perguntas válidas ÷ Quantidade de perguntas com avaliação válida
 *    Escala: 1 a 5. Exibição: 1 casa decimal com vírgula (ex: "4,3").
 *    Critérios sem avaliação NÃO entram no cálculo e não reduzem a média.
 *    Projetos sem votos aparecem estritamente como "Sem avaliações" (NUNCA 0 ou 0.0).
 *
 * 3. Nota Normalizada (Percentual) = (Média Geral ÷ 5) × 100
 *    Escala: 0% a 100%. Exibição: 1 casa decimal com vírgula e símbolo % (ex: "86,0%").
 *
 * 4. Nota do Voto Popular (Pontuação Final) = (Média Geral ÷ 5) × Peso Configurado
 *    Pontuação Máxima Possível = Peso Configurado (ex: peso 50% = máx 50 pontos; peso 80% = máx 80 pontos; peso 100% = máx 100 pontos).
 *    Exibição: 1 casa decimal com vírgula (ex: "43,0").
 *
 * Diretrizes de Precisão e Classificação:
 * - Cálculos matemáticos executados em precisão completa de ponto flutuante (float64 IEEE-754).
 * - Ordenação decrescente por Média Geral / Pontuação Final em precisão completa.
 * - Desempate por total de votos válidos e depois pela ordem do projeto.
 * - Preservação estrita de empates reais (ex: dois projetos empatados em 1º recebem "1º Lugar (Empate)", e o seguinte recebe "3º Lugar").
 * - Projetos sem votos não possuem rank numérico (rank: null, tie: false) e exibem "Sem avaliações".
 */

import type { ProjectDocument, ResultDocument } from '../types';

export interface CriterionScoreItem {
  id: string;
  title: string;
  average: number | null;
  formatted: string;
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

  // Critérios dinâmicos por evento
  criteriaScores?: CriterionScoreItem[];

  // Configuração do Peso do Voto Popular (10% a 100%)
  popularVoteWeight: number;

  // Valores brutos de ponto flutuante (precisão completa) ou null se sem votos
  rawInnovation: number | null;
  rawImpact: number | null;
  rawDevelopment: number | null;
  rawGeneral: number | null;
  rawPercentage: number | null;
  rawPoints: number | null;

  // Valores formatados para exibição (1 casa decimal: ex "4,3", "86,0%", "17,2" ou "Sem avaliações")
  formattedInnovation: string;
  formattedImpact: string;
  formattedDevelopment: string;
  formattedGeneral: string;
  formattedPercentage: string;
  formattedPoints: string;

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
 * Calcula a pontuação oficial do projeto a partir do resultado consolidado e do peso do Voto Popular
 */
export function calculateProjectScore(
  project: { id?: string; name: string; description?: string; bannerUrl?: string; order?: number; active?: boolean },
  resultDoc?: Partial<ResultDocument> | null,
  eventPopularWeight: number = 20,
  configuredQuestions?: Array<{ id: string; title: string; position?: number; active?: boolean }>
): ProjectScoringResult {
  const projectId = project.id || '';
  const totalVotes = Number(resultDoc?.totalVotes || 0);

  // O peso configurado do evento é soberano. Se omitido, usa o do documento ou fallback de 20.
  const effectivePopularWeight =
    eventPopularWeight !== undefined && eventPopularWeight !== null && !isNaN(eventPopularWeight) && eventPopularWeight > 0
      ? Number(eventPopularWeight)
      : Number(resultDoc?.popularVoteWeight ?? 20);

  // Ordena perguntas configuradas pela posição se informadas (somente perguntas ativas)
  const sortedQuestions = configuredQuestions
    ? [...configuredQuestions]
        .filter((q) => q.active !== false)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : undefined;

  // Caso 1: Projeto sem votos/avaliações
  if (totalVotes === 0) {
    const defaultScores: CriterionScoreItem[] | undefined = sortedQuestions && sortedQuestions.length > 0
      ? sortedQuestions.map((q) => ({
          id: q.id,
          title: q.title,
          average: null,
          formatted: 'Sem avaliações',
        }))
      : undefined;

    return {
      projectId,
      name: project.name,
      description: project.description,
      bannerUrl: project.bannerUrl,
      order: project.order ?? 1,
      active: project.active ?? true,
      totalVotes: 0,
      hasEvaluations: false,
      criteriaScores: defaultScores,
      popularVoteWeight: effectivePopularWeight,
      rawInnovation: null,
      rawImpact: null,
      rawDevelopment: null,
      rawGeneral: null,
      rawPercentage: null,
      rawPoints: null,
      formattedInnovation: 'Sem avaliações',
      formattedImpact: 'Sem avaliações',
      formattedDevelopment: 'Sem avaliações',
      formattedGeneral: 'Sem avaliações',
      formattedPercentage: 'Sem avaliações',
      formattedPoints: 'Sem avaliações',
      rank: null,
      tie: false,
    };
  }

  // Caso 2: Projeto com avaliações registradas
  // Extrai métricas das perguntas gravadas em questionsMetrics
  const qMetrics: any[] = Array.isArray(resultDoc?.questionsMetrics) ? resultDoc.questionsMetrics : [];

  // Médias individuais clássicas (legadas)
  const sumInnovation = resultDoc?.sumInnovation !== undefined
    ? Number(resultDoc.sumInnovation)
    : (resultDoc?.averageInnovation ? Number(resultDoc.averageInnovation) * totalVotes : 0);

  const sumImpact = resultDoc?.sumImpact !== undefined
    ? Number(resultDoc.sumImpact)
    : (resultDoc?.averageImpact ? Number(resultDoc.averageImpact) * totalVotes : 0);

  const sumDevelopment = resultDoc?.sumDevelopment !== undefined
    ? Number(resultDoc.sumDevelopment)
    : (resultDoc?.averageDevelopment ? Number(resultDoc.averageDevelopment) * totalVotes : 0);

  const rawInnovation = totalVotes > 0 && resultDoc?.averageInnovation !== undefined && resultDoc.averageInnovation !== null
    ? Number(resultDoc.averageInnovation)
    : (totalVotes > 0 && sumInnovation > 0 ? sumInnovation / totalVotes : null);

  const rawImpact = totalVotes > 0 && resultDoc?.averageImpact !== undefined && resultDoc.averageImpact !== null
    ? Number(resultDoc.averageImpact)
    : (totalVotes > 0 && sumImpact > 0 ? sumImpact / totalVotes : null);

  const rawDevelopment = totalVotes > 0 && resultDoc?.averageDevelopment !== undefined && resultDoc.averageDevelopment !== null
    ? Number(resultDoc.averageDevelopment)
    : (totalVotes > 0 && sumDevelopment > 0 ? sumDevelopment / totalVotes : null);

  // Mapeamento dinâmico dos critérios do evento
  let criteriaScores: CriterionScoreItem[] | undefined = undefined;

  if (sortedQuestions && sortedQuestions.length > 0) {
    criteriaScores = sortedQuestions.map((q) => {
      // 1. Procura por correspondência exata de ID (UUID / texto) ou título (case-insensitive trim)
      const qm = qMetrics.find((m: any) =>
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

      // 2. Fallback estrito para métricas clássicas APENAS se qMetrics for vazio e o evento usar as 3 perguntas padrão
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
      const avg = typeof qm.average_score === 'number'
        ? Number(qm.average_score)
        : (qm.total_answers > 0 ? Number(qm.sum_score) / Number(qm.total_answers) : null);
      return {
        id: qm.question_id || qm.id || '',
        title: qm.title || 'Critério',
        average: avg,
        formatted: avg !== null ? formatScore(avg) : 'Sem avaliações',
      };
    });
  }

  // 2.2. MÉDIA GERAL DO PROJETO:
  // Média aritmética das perguntas válidas (cada critério tem peso igual na média geral do projeto)
  // Critérios sem avaliação ("Sem avaliações") NÃO entram no cálculo e não reduzem a média.
  let calculatedGeneral: number | null = null;
  if (criteriaScores && criteriaScores.length > 0) {
    const validScores = criteriaScores.filter((c) => c.average !== null && !isNaN(c.average));
    if (validScores.length > 0) {
      calculatedGeneral = validScores.reduce((acc, c) => acc + c.average!, 0) / validScores.length;
    }
  }

  if (calculatedGeneral === null) {
    const legacyValid = [rawInnovation, rawImpact, rawDevelopment].filter((s): s is number => s !== null && !isNaN(s));
    if (legacyValid.length > 0) {
      calculatedGeneral = legacyValid.reduce((acc, s) => acc + s, 0) / legacyValid.length;
    }
  }

  // Se ainda for null mas o banco possuir averageGeneral válido (> 0)
  const rawGeneral: number | null = calculatedGeneral !== null
    ? calculatedGeneral
    : (resultDoc?.averageGeneral !== undefined && resultDoc.averageGeneral !== null && Number(resultDoc.averageGeneral) > 0
        ? Number(resultDoc.averageGeneral)
        : null);

  // 2.3. NOTA NORMALIZADA (PERCENTUAL):
  // (Média Geral ÷ 5) × 100
  const rawPercentage = rawGeneral !== null ? (rawGeneral / 5.0) * 100.0 : null;

  // 2.4. NOTA DO VOTO POPULAR (PONTUAÇÃO FINAL):
  // (Média Geral ÷ 5) × Peso Configurado (Máximo = Peso Configurado)
  const rawPoints = rawGeneral !== null ? (rawGeneral / 5.0) * effectivePopularWeight : null;

  return {
    projectId,
    name: project.name,
    description: project.description,
    bannerUrl: project.bannerUrl,
    order: project.order ?? 1,
    active: project.active ?? true,
    totalVotes,
    hasEvaluations: rawGeneral !== null,
    criteriaScores,
    popularVoteWeight: effectivePopularWeight,
    rawInnovation,
    rawImpact,
    rawDevelopment,
    rawGeneral,
    rawPercentage,
    rawPoints,
    formattedInnovation: formatScore(rawInnovation),
    formattedImpact: formatScore(rawImpact),
    formattedDevelopment: formatScore(rawDevelopment),
    formattedGeneral: formatScore(rawGeneral),
    formattedPercentage: formatPercent(rawPercentage),
    formattedPoints: formatScore(rawPoints),
    rank: null,
    tie: false,
  };
}

/**
 * Ordena os projetos pelo resultado geral em precisão completa e atribui ranks com respeito a empates reais
 */
export function rankProjects(items: ProjectScoringResult[]): ProjectScoringResult[] {
  // Separa projetos avaliados daqueles sem avaliações
  const evaluated = items.filter((p) => p.hasEvaluations && p.rawGeneral !== null);
  const unevaluated = items.filter((p) => !p.hasEvaluations || p.rawGeneral === null);

  // Ordena os avaliados por Média Geral decrescente (usando precisão completa float)
  evaluated.sort((a, b) => {
    if (Math.abs(b.rawGeneral! - a.rawGeneral!) > 1e-9) {
      return b.rawGeneral! - a.rawGeneral!;
    }
    // Desempate secundário por Total de Votos
    if ((b.totalVotes || 0) !== (a.totalVotes || 0)) {
      return (b.totalVotes || 0) - (a.totalVotes || 0);
    }
    // Desempate terciário por ordem do projeto
    return a.order - b.order;
  });

  // Ordena os não avaliados pela ordem sequencial do evento
  unevaluated.sort((a, b) => a.order - b.order);

  // Atribui ranking com suporte a empates reais
  // Exemplo de empate real: se 1º e 2º têm 4.3333333, ambos recebem 1º lugar. O seguinte recebe 3º lugar.
  const rankedEvaluated: ProjectScoringResult[] = [];
  const EPSILON = 1e-9;

  for (let i = 0; i < evaluated.length; i++) {
    const current = { ...evaluated[i] };

    if (i === 0) {
      current.rank = 1;
      current.tie = false;
    } else {
      const prev = rankedEvaluated[i - 1];
      const isTied = Math.abs(current.rawGeneral! - prev.rawGeneral!) < EPSILON;

      if (isTied) {
        current.rank = prev.rank;
        current.tie = true;
        prev.tie = true;
      } else {
        // Posição correspondente ao índice ordinal clássico (1-based)
        current.rank = i + 1;
        current.tie = false;
      }
    }

    rankedEvaluated.push(current);
  }

  // Projetos sem avaliações não possuem rank numérico
  const formattedUnevaluated = unevaluated.map((p) => ({
    ...p,
    rank: null,
    tie: false,
  }));

  return [...rankedEvaluated, ...formattedUnevaluated];
}

/**
 * Consolida uma lista de projetos e seus respectivos documentos de resultado
 */
export function buildRankedResults(
  projects: (ProjectDocument | { id: string; name: string; description?: string; bannerUrl?: string; order?: number; active?: boolean })[],
  resultsMap: Map<string, Partial<ResultDocument>> | Record<string, Partial<ResultDocument>>,
  eventPopularWeight: number = 20,
  configuredQuestions?: Array<{ id: string; title: string; position?: number; active?: boolean }>
): ProjectScoringResult[] {
  const getDoc = (id: string): Partial<ResultDocument> | undefined => {
    if (resultsMap instanceof Map) {
      return resultsMap.get(id);
    }
    return resultsMap[id];
  };

  const calculated = projects.map((project) => {
    const resDoc = getDoc(project.id || '');
    return calculateProjectScore(project, resDoc, eventPopularWeight, configuredQuestions);
  });

  return rankProjects(calculated);
}
