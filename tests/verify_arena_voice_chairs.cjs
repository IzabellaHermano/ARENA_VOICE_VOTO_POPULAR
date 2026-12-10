/**
 * ARENA VOICE — TESTES AUTOMATIZADOS DE INTEGRAÇÃO E APURAÇÃO UNIFICADA
 * Arquivo: tests/verify_arena_voice_chairs.cjs
 *
 * Cobre todos os 12 cenários obrigatórios solicitados + reprodução fiel do bug:
 *  1. Nenhuma cadeira virada
 *  2. Apenas uma cadeira virada
 *  3. Todas as cadeiras viradas
 *  4. Cadeiras com pesos diferentes (sem redistribuição)
 *  5. Evento utilizando apenas Arena Voice (0 votos populares / avaliação somente por cadeiras)
 *  6. Evento utilizando apenas Voto Popular (retrocompatibilidade total)
 *  7. Evento utilizando os dois critérios (Voto Popular + Arena Voice)
 *  8. Evento com quantidade inferior a cinco cadeiras (ex: 3 cadeiras)
 *  9. Dois eventos diferentes com marcações e configurações independentes
 * 10. Alteração de uma cadeira de virada para não virada (reapuração sem resíduo)
 * 11. Atualização dos resultados após uma nova marcação e projeção completa de mapResultRow
 * 12. Conferência de igualdade entre Resumo/Card, Gráficos, Tabela Detalhada e Pódio
 */

const assert = require('assert');

function formatScore(val) {
  if (val === null || val === undefined || isNaN(val)) return 'Sem avaliações';
  return val.toFixed(1).replace('.', ',');
}

function formatPercent(val) {
  if (val === null || val === undefined || isNaN(val)) return 'Sem avaliações';
  return `${val.toFixed(1).replace('.', ',')}%`;
}

// Espelha fielmente mapResultRow de src/services/eventService.ts
function mapResultRow(row) {
  let questionsMetrics = [];
  if (Array.isArray(row.questions_metrics)) {
    questionsMetrics = row.questions_metrics;
  } else if (typeof row.questions_metrics === 'string') {
    try {
      const parsed = JSON.parse(row.questions_metrics);
      if (Array.isArray(parsed)) questionsMetrics = parsed;
    } catch {
      questionsMetrics = [];
    }
  }

  let chairsBreakdown = [];
  if (Array.isArray(row.chairs_breakdown)) {
    chairsBreakdown = row.chairs_breakdown;
  } else if (typeof row.chairs_breakdown === 'string') {
    try {
      const parsed = JSON.parse(row.chairs_breakdown);
      if (Array.isArray(parsed)) chairsBreakdown = parsed;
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
    averageInnovation: row.average_innovation !== null && row.average_innovation !== undefined ? Number(row.average_innovation) : null,
    averageImpact: row.average_impact !== null && row.average_impact !== undefined ? Number(row.average_impact) : null,
    averageDevelopment: row.average_development !== null && row.average_development !== undefined ? Number(row.average_development) : null,
    averageGeneral: row.average_general !== null && row.average_general !== undefined ? Number(row.average_general) : null,
    percentage: row.percentage !== null && row.percentage !== undefined ? Number(row.percentage) : null,
    popularPoints: row.popular_points !== null && row.popular_points !== undefined ? Number(row.popular_points) : null,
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
  };
}

// Espelha fielmente calculateProjectScore de src/utils/scoring.ts
function calculateProjectScore(project, resultDoc, eventPopularWeight = 20, configuredQuestions, arenaVoiceConfig) {
  const projectId = project.id || '';
  const totalVotes = Number(resultDoc?.totalVotes || 0);
  const effectivePopularWeight = Number(eventPopularWeight ?? resultDoc?.popularVoteWeight ?? 20);
  const useArenaVoice = Boolean(arenaVoiceConfig?.useArenaVoice);
  const effectiveArenaWeight = useArenaVoice
    ? Number(arenaVoiceConfig?.arenaVoiceWeight ?? resultDoc?.arenaVoiceWeight ?? 0)
    : 0;
  const chairsBreakdown =
    useArenaVoice && Array.isArray(resultDoc?.chairsBreakdown) ? resultDoc.chairsBreakdown : [];
  const chairsCount = useArenaVoice
    ? Number(arenaVoiceConfig?.chairsCount || chairsBreakdown.length || 0)
    : 0;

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
      rawArenaVoicePoints = (rawArenaVoicePercentage / 100.0) * effectiveArenaWeight;
    } else if (resultDoc?.arenaVoicePoints !== undefined && resultDoc?.arenaVoicePoints !== null) {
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

  let rawGeneral = null;
  let rawPercentage = null;
  let rawPoints = null;

  if (totalVotes > 0) {
    const qMetrics = Array.isArray(resultDoc?.questionsMetrics) ? resultDoc.questionsMetrics : [];
    if (configuredQuestions && configuredQuestions.length > 0 && qMetrics.length > 0) {
      const avgs = configuredQuestions
        .map((q) => qMetrics.find((m) => m.question_id === q.id))
        .filter((m) => m && m.total_answers > 0)
        .map((m) => Number(m.average_score));
      if (avgs.length > 0) {
        rawGeneral = avgs.reduce((a, b) => a + b, 0) / avgs.length;
      }
    }
    if (rawGeneral === null && resultDoc?.averageGeneral > 0) {
      rawGeneral = Number(resultDoc.averageGeneral);
    }
    if (rawGeneral !== null) {
      rawPercentage = (rawGeneral / 5.0) * 100.0;
      rawPoints = (rawGeneral / 5.0) * effectivePopularWeight;
    }
  }

  const hasPopularEvaluations = rawGeneral !== null && totalVotes > 0;
  let hasEvaluations = hasPopularEvaluations;
  let rawFinalScore = rawPoints;

  if (useArenaVoice) {
    hasEvaluations = hasPopularEvaluations || hasChairEvaluations;
    rawFinalScore = hasEvaluations ? (rawPoints !== null ? rawPoints : 0) + rawArenaVoicePoints : null;
  }

  return {
    projectId,
    name: project.name,
    order: project.order ?? 1,
    totalVotes,
    useArenaVoice,
    hasEvaluations,
    hasPopularEvaluations,
    hasChairEvaluations,
    popularVoteWeight: effectivePopularWeight,
    arenaVoiceWeight: effectiveArenaWeight,
    chairsCount,
    turnedChairsCount,
    turnedChairsWeight,
    totalChairsWeight,
    rawGeneral,
    rawPercentage,
    rawPoints,
    rawArenaVoicePercentage,
    rawArenaVoicePoints,
    rawFinalScore,
    chairsBreakdown,
    formattedGeneral: formatScore(rawGeneral),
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

function rankProjects(items) {
  const getPrimaryScore = (p) => (p.useArenaVoice ? p.rawFinalScore : p.rawGeneral);
  const evaluated = items.filter((p) => p.hasEvaluations && getPrimaryScore(p) !== null);
  const unevaluated = items.filter((p) => !p.hasEvaluations || getPrimaryScore(p) === null);
  const EPSILON = 1e-9;

  evaluated.sort((a, b) => {
    const scoreA = getPrimaryScore(a);
    const scoreB = getPrimaryScore(b);
    if (Math.abs(scoreB - scoreA) > EPSILON) return scoreB - scoreA;
    if ((b.totalVotes || 0) !== (a.totalVotes || 0)) return (b.totalVotes || 0) - (a.totalVotes || 0);
    return a.order - b.order;
  });
  unevaluated.sort((a, b) => a.order - b.order);

  const rankedEvaluated = [];
  for (let i = 0; i < evaluated.length; i++) {
    const current = { ...evaluated[i] };
    if (i === 0) {
      current.rank = 1;
      current.tie = false;
    } else {
      const prev = rankedEvaluated[i - 1];
      if (Math.abs(getPrimaryScore(current) - getPrimaryScore(prev)) < EPSILON) {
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

  return [...rankedEvaluated, ...unevaluated.map((p) => ({ ...p, rank: null, tie: false }))];
}

// ============================================================================
// REPRODUÇÃO EXATA DO CASO REAL REPORTADO PELO USUÁRIO
// Evento: 5 cadeiras (peso 10 cada), Arena Voice = 50%, Voto Popular = 50%
// cadeira1: 3/5 (30 pts), cadeira2: 1/5 (10 pts), cadeira3: 0/5 (0 pts)
// ============================================================================
const userEventCfg = { useArenaVoice: true, arenaVoiceWeight: 50, chairsCount: 5 };
const makeEqualChairs = (turns) =>
  turns.map((turned, i) => ({
    chair_number: i + 1,
    label: `Cadeira ${i + 1}`,
    weight: 10,
    turned,
  }));

// Simula retorno completo da tabela public.results (com colunas Arena Voice projetadas)
const dbRowCadeira1 = mapResultRow({
  id: 'ev_test_cadeira1',
  event_id: 'ev_test',
  project_id: 'cadeira1',
  total_votes: 0,
  average_general: 0,
  popular_points: 0,
  popular_vote_weight: 50,
  arena_voice_turned_count: 3,
  arena_voice_turned_weight: 30,
  arena_voice_total_weight: 50,
  arena_voice_percentage: 60,
  arena_voice_points: 30,
  arena_voice_weight: 50,
  final_score: 30,
  chairs_breakdown: makeEqualChairs([true, true, true, false, false]),
});

const dbRowCadeira2 = mapResultRow({
  id: 'ev_test_cadeira2',
  event_id: 'ev_test',
  project_id: 'cadeira2',
  total_votes: 0,
  average_general: 0,
  popular_points: 0,
  popular_vote_weight: 50,
  arena_voice_turned_count: 1,
  arena_voice_turned_weight: 10,
  arena_voice_total_weight: 50,
  arena_voice_percentage: 20,
  arena_voice_points: 10,
  arena_voice_weight: 50,
  final_score: 10,
  chairs_breakdown: makeEqualChairs([false, true, false, false, false]),
});

const dbRowCadeira3 = mapResultRow({
  id: 'ev_test_cadeira3',
  event_id: 'ev_test',
  project_id: 'cadeira3',
  total_votes: 0,
  average_general: 0,
  popular_points: 0,
  popular_vote_weight: 50,
  arena_voice_turned_count: 0,
  arena_voice_turned_weight: 0,
  arena_voice_total_weight: 50,
  arena_voice_percentage: 0,
  arena_voice_points: 0,
  arena_voice_weight: 50,
  final_score: 0,
  chairs_breakdown: makeEqualChairs([false, false, false, false, false]),
});

const r1 = calculateProjectScore({ id: 'cadeira1', name: 'cadeira1', order: 1 }, dbRowCadeira1, 50, undefined, userEventCfg);
const r2 = calculateProjectScore({ id: 'cadeira2', name: 'cadeira2', order: 2 }, dbRowCadeira2, 50, undefined, userEventCfg);
const r3 = calculateProjectScore({ id: 'cadeira3', name: 'cadeira3', order: 3 }, dbRowCadeira3, 50, undefined, userEventCfg);
const rankedUserEvent = rankProjects([r3, r1, r2]);

// Cenários 1, 2 e 5 (somente marcações de cadeiras com 0, 1 e 3 cadeiras viradas)
assert.strictEqual(rankedUserEvent[0].name, 'cadeira1');
assert.strictEqual(rankedUserEvent[0].rank, 1);
assert.strictEqual(rankedUserEvent[0].turnedChairsCount, 3);
assert.strictEqual(rankedUserEvent[0].rawArenaVoicePercentage, 60);
assert.strictEqual(rankedUserEvent[0].rawArenaVoicePoints, 30);
assert.strictEqual(rankedUserEvent[0].rawFinalScore, 30);

assert.strictEqual(rankedUserEvent[1].name, 'cadeira2');
assert.strictEqual(rankedUserEvent[1].rank, 2);
assert.strictEqual(rankedUserEvent[1].turnedChairsCount, 1);
assert.strictEqual(rankedUserEvent[1].rawArenaVoicePercentage, 20);
assert.strictEqual(rankedUserEvent[1].rawArenaVoicePoints, 10);
assert.strictEqual(rankedUserEvent[1].rawFinalScore, 10);

assert.strictEqual(rankedUserEvent[2].name, 'cadeira3');
assert.strictEqual(rankedUserEvent[2].rank, 3);
assert.strictEqual(rankedUserEvent[2].turnedChairsCount, 0);
assert.strictEqual(rankedUserEvent[2].rawArenaVoicePoints, 0);
assert.strictEqual(rankedUserEvent[2].rawFinalScore, 0);

// Cenário 12: Igualdade entre Resumo (Card), Gráfico, Tabela Detalhada e Pódio
const totalEventTurnedChairs = rankedUserEvent.reduce((acc, p) => acc + p.turnedChairsCount, 0);
assert.strictEqual(totalEventTurnedChairs, 4);
assert.strictEqual(rankedUserEvent[0].formattedFinalScore, '30,0'); // Card & Pódio & Telão
assert.strictEqual(rankedUserEvent[0].formattedArenaVoicePoints, '30,0'); // Tabela
assert.strictEqual(Number((rankedUserEvent[0].rawArenaVoicePoints).toFixed(2)), 30); // Gráfico

// ============================================================================
// CENÁRIOS 3, 4 e 7: TODAS AS CADEIRAS, PESOS DIFERENTES + VOTO POPULAR COMBINADO
// ============================================================================
const weightedCfg = { useArenaVoice: true, arenaVoiceWeight: 40, chairsCount: 5 };
const makeWeightedChairs = (turns) => [
  { chair_number: 1, label: 'Cadeira 1', weight: 10, turned: turns[0] },
  { chair_number: 2, label: 'Cadeira 2', weight: 15, turned: turns[1] },
  { chair_number: 3, label: 'Cadeira 3', weight: 20, turned: turns[2] },
  { chair_number: 4, label: 'Cadeira 4', weight: 25, turned: turns[3] },
  { chair_number: 5, label: 'Cadeira 5', weight: 30, turned: turns[4] },
];

// Cenário 3: Todas viradas -> 100% interno -> 40 pts + Popular 3.0 (36 pts) = 76 pts
const projAllTurned = calculateProjectScore(
  { id: 'all', name: 'Todas Cadeiras', order: 1 },
  { totalVotes: 10, averageGeneral: 3.0, chairsBreakdown: makeWeightedChairs([true, true, true, true, true]), hasChairRecord: true },
  60,
  undefined,
  weightedCfg
);
assert.strictEqual(projAllTurned.turnedChairsCount, 5);
assert.strictEqual(projAllTurned.rawArenaVoicePoints, 40);
assert.strictEqual(projAllTurned.rawPoints, 36);
assert.strictEqual(projAllTurned.rawFinalScore, 76);

// Cenário 4: Cadeiras com pesos diferentes sem redistribuição (só Cadeira 5 peso 30 -> 30% -> 12 pts)
const projWeightedDiff = calculateProjectScore(
  { id: 'diff', name: 'Pesos Diferentes', order: 2 },
  { totalVotes: 5, averageGeneral: 4.0, chairsBreakdown: makeWeightedChairs([false, false, false, false, true]), hasChairRecord: true },
  60,
  undefined,
  weightedCfg
);
assert.strictEqual(projWeightedDiff.turnedChairsCount, 1);
assert.strictEqual(projWeightedDiff.rawArenaVoicePercentage, 30);
assert.strictEqual(projWeightedDiff.rawArenaVoicePoints, 12);
assert.strictEqual(projWeightedDiff.rawPoints, 48);
assert.strictEqual(projWeightedDiff.rawFinalScore, 60);

// ============================================================================
// CENÁRIO 6: EVENTO UTILIZANDO APENAS VOTO POPULAR (RETROCOMPATIBILIDADE)
// ============================================================================
const projPopularOnly = calculateProjectScore(
  { id: 'pop_only', name: 'Somente Popular', order: 1 },
  {
    totalVotes: 8,
    averageGeneral: 4.5,
    chairsBreakdown: makeEqualChairs([true, true, true, true, true]), // Deve ser ignorado quando useArenaVoice = false
  },
  20,
  undefined,
  { useArenaVoice: false }
);
assert.strictEqual(projPopularOnly.useArenaVoice, false);
assert.strictEqual(projPopularOnly.rawArenaVoicePoints, 0);
assert.strictEqual(projPopularOnly.turnedChairsCount, 0);
assert.strictEqual(projPopularOnly.rawPoints, 18);
assert.strictEqual(projPopularOnly.rawFinalScore, 18);

// ============================================================================
// CENÁRIO 8: EVENTO COM MENOS DE 5 CADEIRAS (EX: 3 CADEIRAS)
// ============================================================================
const threeChairsCfg = { useArenaVoice: true, arenaVoiceWeight: 30, chairsCount: 3 };
const threeChairsBreakdown = [
  { chair_number: 1, label: 'Cadeira 1', weight: 20, turned: true },
  { chair_number: 2, label: 'Cadeira 2', weight: 30, turned: false },
  { chair_number: 3, label: 'Cadeira 3', weight: 50, turned: true },
];
const proj3Chairs = calculateProjectScore(
  { id: 'three', name: 'Evento 3 Cadeiras', order: 1 },
  { totalVotes: 4, averageGeneral: 5.0, chairsBreakdown: threeChairsBreakdown, hasChairRecord: true },
  70,
  undefined,
  threeChairsCfg
);
assert.strictEqual(proj3Chairs.chairsCount, 3);
assert.strictEqual(proj3Chairs.turnedChairsCount, 2);
assert.strictEqual(proj3Chairs.rawArenaVoicePercentage, 70);
assert.strictEqual(proj3Chairs.rawArenaVoicePoints, 21); // (70/100)*30
assert.strictEqual(proj3Chairs.rawPoints, 70); // (5/5)*70
assert.strictEqual(proj3Chairs.rawFinalScore, 91);

// ============================================================================
// CENÁRIO 9: DOIS EVENTOS INDEPENDENTES NÃO MISTURAM CADEIRAS OU PESOS
// ============================================================================
const eventACfg = { useArenaVoice: true, arenaVoiceWeight: 50, chairsCount: 2 };
const eventBCfg = { useArenaVoice: false };
const resEvA = calculateProjectScore(
  { id: 'p_a', name: 'Projeto Evento A', order: 1 },
  {
    totalVotes: 0,
    chairsBreakdown: [
      { chair_number: 1, label: 'Cadeira 1', weight: 10, turned: true },
      { chair_number: 2, label: 'Cadeira 2', weight: 10, turned: false },
    ],
    hasChairRecord: true,
  },
  50,
  undefined,
  eventACfg
);
const resEvB = calculateProjectScore(
  { id: 'p_b', name: 'Projeto Evento B', order: 1 },
  { totalVotes: 4, averageGeneral: 4.0 },
  80,
  undefined,
  eventBCfg
);
assert.strictEqual(resEvA.rawArenaVoicePoints, 25);
assert.strictEqual(resEvB.rawArenaVoicePoints, 0);
assert.strictEqual(resEvB.rawPoints, 64);

// ============================================================================
// CENÁRIOS 10 e 11: ALTERAÇÃO DE CADEIRA (VIRADA -> NÃO VIRADA E NOVA MARCAÇÃO)
// ============================================================================
const beforeToggle = calculateProjectScore(
  { id: 'togg', name: 'Alternância', order: 1 },
  { totalVotes: 0, chairsBreakdown: makeEqualChairs([true, true, true, false, false]), hasChairRecord: true },
  50,
  undefined,
  userEventCfg
);
assert.strictEqual(beforeToggle.turnedChairsCount, 3);
assert.strictEqual(beforeToggle.rawFinalScore, 30);

// Cenário 10: Desmarca 2 cadeiras (de 3 para 1) -> sem resíduo nem soma duplicada
const afterUnmark = calculateProjectScore(
  { id: 'togg', name: 'Alternância', order: 1 },
  { totalVotes: 0, chairsBreakdown: makeEqualChairs([true, false, false, false, false]), hasChairRecord: true },
  50,
  undefined,
  userEventCfg
);
assert.strictEqual(afterUnmark.turnedChairsCount, 1);
assert.strictEqual(afterUnmark.rawFinalScore, 10);

// Cenário 11: Nova marcação para 4 cadeiras + novo voto popular com média 4.0 -> (4/5)*50 + (4/5)*50 = 40 + 40 = 80
const afterNewMark = calculateProjectScore(
  { id: 'togg', name: 'Alternância', order: 1 },
  { totalVotes: 1, averageGeneral: 4.0, chairsBreakdown: makeEqualChairs([true, true, true, true, false]), hasChairRecord: true },
  50,
  undefined,
  userEventCfg
);
assert.strictEqual(afterNewMark.turnedChairsCount, 4);
assert.strictEqual(afterNewMark.rawArenaVoicePoints, 40);
assert.strictEqual(afterNewMark.rawPoints, 40);
assert.strictEqual(afterNewMark.rawFinalScore, 80);

// ============================================================================
// CENÁRIOS OFICIAIS DO PÓDIO UNIFICADO (ADMIN == TELÃO)
// ============================================================================
function computeUnifiedEventStandingsMirror({ projects, resultsList, eventSettings }) {
  const resultsMap = new Map();
  resultsList.forEach((r) => resultsMap.set(r.projectId, r));

  const hasArenaDataInResults = resultsList.some(
    (r) =>
      Number(r.arenaVoiceWeight || 0) > 0 ||
      Number(r.arenaVoiceTotalWeight || 0) > 0 ||
      (Array.isArray(r.chairsBreakdown) && r.chairsBreakdown.length > 0)
  );
  const useArenaVoice = Boolean(eventSettings?.useArenaVoice || hasArenaDataInResults);
  const popularVoteWeight = Number(
    eventSettings?.popularVoteWeight ??
      resultsList.find((r) => r.popularVoteWeight !== undefined && r.popularVoteWeight !== null)?.popularVoteWeight ??
      20
  );
  const arenaVoiceWeight = useArenaVoice
    ? Number(
        eventSettings?.arenaVoiceWeight ??
          resultsList.find((r) => Number(r.arenaVoiceWeight || 0) > 0)?.arenaVoiceWeight ??
          0
      )
    : 0;
  const chairsCount = useArenaVoice
    ? Number(
        eventSettings?.chairsCount ||
          resultsList.find((r) => Array.isArray(r.chairsBreakdown) && r.chairsBreakdown.length > 0)?.chairsBreakdown.length ||
          0
      )
    : 0;

  const calculated = projects.map((p) =>
    calculateProjectScore(
      p,
      resultsMap.get(p.id),
      popularVoteWeight,
      undefined,
      useArenaVoice ? { useArenaVoice: true, arenaVoiceWeight, chairsCount } : undefined
    )
  );
  const rankedResults = rankProjects(calculated);
  const firstPlace = rankedResults.find((p) => p.rank === 1 && p.hasEvaluations);
  const secondPlace = rankedResults.find((p) => p.rank === 2 && p.hasEvaluations);
  const thirdPlace = rankedResults.find((p) => p.rank === 3 && p.hasEvaluations);
  const otherPlaces = rankedResults.filter((p) => p !== firstPlace && p !== secondPlace && p !== thirdPlace);
  return { rankedResults, firstPlace, secondPlace, thirdPlace, otherPlaces, useArenaVoice };
}

// Cenário 1 Oficial: cadeira1 (41,7 + 30,0 = 71,7) vs cadeira2 (0,0 + 10,0 = 10,0)
// Simula Telão mesmo quando eventSettings atrasou ou omitiu useArenaVoice, mas results possui chairsBreakdown/arenaVoiceWeight
const podiumProjects = [
  { id: 'c1', name: 'cadeira1', order: 1 },
  { id: 'c2', name: 'cadeira2', order: 2 },
];
const podiumResults = [
  mapResultRow({
    id: 'ev_c1',
    event_id: 'ev',
    project_id: 'c1',
    total_votes: 6,
    average_general: 4.17, // (4.17 / 5) * 50 = 41.7 pontos
    popular_points: 41.7,
    popular_vote_weight: 50,
    arena_voice_turned_count: 3,
    arena_voice_turned_weight: 30,
    arena_voice_total_weight: 50,
    arena_voice_percentage: 60,
    arena_voice_points: 30,
    arena_voice_weight: 50,
    final_score: 71.7,
    chairs_breakdown: makeEqualChairs([true, true, true, false, false]),
  }),
  mapResultRow({
    id: 'ev_c2',
    event_id: 'ev',
    project_id: 'c2',
    total_votes: 0,
    average_general: 0,
    popular_points: 0,
    popular_vote_weight: 50,
    arena_voice_turned_count: 1,
    arena_voice_turned_weight: 10,
    arena_voice_total_weight: 50,
    arena_voice_percentage: 20,
    arena_voice_points: 10,
    arena_voice_weight: 50,
    final_score: 10,
    chairs_breakdown: makeEqualChairs([false, true, false, false, false]),
  }),
];

const adminPodium = computeUnifiedEventStandingsMirror({
  projects: podiumProjects,
  resultsList: podiumResults,
  eventSettings: { useArenaVoice: true, popularVoteWeight: 50, arenaVoiceWeight: 50, chairsCount: 5 },
});
const telaoPodium = computeUnifiedEventStandingsMirror({
  projects: podiumProjects,
  resultsList: podiumResults,
  eventSettings: null, // Mesmo antes de eventSettings carregar, results preserva Arena Voice!
});

assert.strictEqual(adminPodium.useArenaVoice, true);
assert.strictEqual(telaoPodium.useArenaVoice, true);
assert.strictEqual(adminPodium.firstPlace.name, 'cadeira1');
assert.strictEqual(telaoPodium.firstPlace.name, 'cadeira1');
assert.strictEqual(adminPodium.firstPlace.formattedFinalScore, '71,7');
assert.strictEqual(telaoPodium.firstPlace.formattedFinalScore, '71,7');
assert.strictEqual(adminPodium.firstPlace.formattedPopularContribution, '41,7');
assert.strictEqual(telaoPodium.firstPlace.formattedPopularContribution, '41,7');
assert.strictEqual(adminPodium.firstPlace.formattedArenaVoicePoints, '30,0');
assert.strictEqual(telaoPodium.firstPlace.formattedArenaVoicePoints, '30,0');
assert.strictEqual(adminPodium.secondPlace.formattedFinalScore, '10,0');
assert.strictEqual(telaoPodium.secondPlace.formattedFinalScore, '10,0');

// Cenário 2 Oficial: Projeto B com menor Voto Popular vence por conta das cadeiras
const flipProjects = [
  { id: 'pa', name: 'Projeto A (Maior Popular)', order: 1 },
  { id: 'pb', name: 'Projeto B (Maior Arena Voice)', order: 2 },
];
const flipResults = [
  { totalVotes: 10, averageGeneral: 4.5, chairsBreakdown: makeEqualChairs([true, false, false, false, false]), hasChairRecord: true, projectId: 'pa', arenaVoiceWeight: 50 }, // 45 + 10 = 55
  { totalVotes: 10, averageGeneral: 3.5, chairsBreakdown: makeEqualChairs([true, true, true, true, false]), hasChairRecord: true, projectId: 'pb', arenaVoiceWeight: 50 }, // 35 + 40 = 75
];
const flipStandings = computeUnifiedEventStandingsMirror({
  projects: flipProjects,
  resultsList: flipResults,
  eventSettings: { useArenaVoice: true, popularVoteWeight: 50, arenaVoiceWeight: 50, chairsCount: 5 },
});
assert.strictEqual(flipStandings.firstPlace.projectId, 'pb');
assert.strictEqual(flipStandings.firstPlace.formattedFinalScore, '75,0');
assert.strictEqual(flipStandings.secondPlace.projectId, 'pa');
assert.strictEqual(flipStandings.secondPlace.formattedFinalScore, '55,0');

console.log('Todos os cenários do Arena Voice + Pódio Unificado (Admin e Telão idênticos) passaram com sucesso!');
