/**
 * ARENA VOICE — TESTES DE CÁLCULO UNIFICADO (VOTO POPULAR + CADEIRAS ARENA VOICE)
 * Arquivo: tests/verify_arena_voice_chairs.cjs
 *
 * Cobre os cenários da Etapa 11 (itens 17 a 25 e 31):
 * - Cálculo individual por cadeira com pesos diferentes sem redistribuição
 * - Contribuição do Arena Voice + Contribuição do Voto Popular
 * - Nota Final Unificada e classificação do Pódio
 * - Projetos sem votos, sem cadeiras viradas, com apenas 1 componente e sem nenhuma avaliação
 * - Preservação estrita de empates reais
 * - Retrocompatibilidade para eventos sem Arena Voice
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
      rawArenaVoicePoints = (turnedChairsWeight / totalChairsWeight) * effectiveArenaWeight;
    }
  }

  const hasChairEvaluations =
    useArenaVoice &&
    (Boolean(resultDoc?.hasChairRecord) ||
      turnedChairsCount > 0 ||
      rawArenaVoicePoints > 0);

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
    formattedGeneral: formatScore(rawGeneral),
    formattedPopularContribution: useArenaVoice
      ? hasEvaluations
        ? formatScore(rawPoints !== null ? rawPoints : 0)
        : 'Sem avaliações'
      : formatScore(rawPoints),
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

// Exemplo Oficial das Etapas 3, 4 e 5 do Prompt
const arenaCfg = { useArenaVoice: true, arenaVoiceWeight: 40, chairsCount: 5 };
const makeChairs = (turns) => [
  { chair_number: 1, label: 'Cadeira 1', weight: 10, turned: turns[0] },
  { chair_number: 2, label: 'Cadeira 2', weight: 15, turned: turns[1] },
  { chair_number: 3, label: 'Cadeira 3', weight: 20, turned: turns[2] },
  { chair_number: 4, label: 'Cadeira 4', weight: 25, turned: turns[3] },
  { chair_number: 5, label: 'Cadeira 5', weight: 30, turned: turns[4] },
];

// Projeto A: Popular 4.0 (48 pts) + Cadeira 3 (peso 20 -> 20% -> 8 pts) = 56 pts
const projA = calculateProjectScore(
  { id: 'a', name: 'Projeto A', order: 1 },
  { totalVotes: 10, averageGeneral: 4.0, chairsBreakdown: makeChairs([false, false, true, false, false]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
);
assert.strictEqual(projA.rawPoints, 48);
assert.strictEqual(projA.rawArenaVoicePercentage, 20);
assert.strictEqual(projA.rawArenaVoicePoints, 8);
assert.strictEqual(projA.rawFinalScore, 56);

// Projeto B: Popular 3.0 (36 pts) + Todas 5 cadeiras (40 pts) = 76 pts
const projB = calculateProjectScore(
  { id: 'b', name: 'Projeto B', order: 2 },
  { totalVotes: 8, averageGeneral: 3.0, chairsBreakdown: makeChairs([true, true, true, true, true]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
);
assert.strictEqual(projB.rawPoints, 36);
assert.strictEqual(projB.rawArenaVoicePoints, 40);
assert.strictEqual(projB.rawFinalScore, 76);

// Projeto C: Popular 4.5 (54 pts) + 0 cadeiras (0 pts) = 54 pts
const projC = calculateProjectScore(
  { id: 'c', name: 'Projeto C', order: 3 },
  { totalVotes: 5, averageGeneral: 4.5, chairsBreakdown: makeChairs([false, false, false, false, false]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
);
assert.strictEqual(projC.rawPoints, 54);
assert.strictEqual(projC.rawArenaVoicePoints, 0);
assert.strictEqual(projC.rawFinalScore, 54);

// Projeto D: Sem votos no público, mas 2 cadeiras (C1=10 + C2=15 = 25% -> 10 pts) = 10 pts
const projD = calculateProjectScore(
  { id: 'd', name: 'Projeto D (Só Cadeiras)', order: 4 },
  { totalVotes: 0, chairsBreakdown: makeChairs([true, true, false, false, false]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
);
assert.strictEqual(projD.hasEvaluations, true);
assert.strictEqual(projD.formattedGeneral, 'Sem avaliações');
assert.strictEqual(projD.rawArenaVoicePoints, 10);
assert.strictEqual(projD.rawFinalScore, 10);

// Projeto E: Sem votos e sem registro de cadeiras = Sem avaliações (rank: null)
const projE = calculateProjectScore(
  { id: 'e', name: 'Projeto E (Sem Nada)', order: 5 },
  { totalVotes: 0, chairsBreakdown: makeChairs([false, false, false, false, false]), hasChairRecord: false },
  60,
  undefined,
  arenaCfg
);
assert.strictEqual(projE.hasEvaluations, false);
assert.strictEqual(projE.rawFinalScore, null);
assert.strictEqual(projE.formattedFinalScore, 'Sem avaliações');

const ranked = rankProjects([projA, projB, projC, projD, projE]);
assert.strictEqual(ranked[0].projectId, 'b');
assert.strictEqual(ranked[0].rank, 1);
assert.strictEqual(ranked[1].projectId, 'a');
assert.strictEqual(ranked[1].rank, 2);
assert.strictEqual(ranked[2].projectId, 'c');
assert.strictEqual(ranked[2].rank, 3);
assert.strictEqual(ranked[3].projectId, 'd');
assert.strictEqual(ranked[3].rank, 4);
assert.strictEqual(ranked[4].projectId, 'e');
assert.strictEqual(ranked[4].rank, null);

// Empate real na Nota Final (ex: dois projetos com 60,0 pontos -> ambos 1º Lugar Empate, próximo 3º)
const tie1 = calculateProjectScore(
  { id: 't1', name: 'Empate 1', order: 1 },
  { totalVotes: 2, averageGeneral: 5.0, chairsBreakdown: makeChairs([false, false, false, false, false]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
); // 60 + 0 = 60
const tie2 = calculateProjectScore(
  { id: 't2', name: 'Empate 2', order: 2 },
  { totalVotes: 2, averageGeneral: 3.0, chairsBreakdown: makeChairs([false, true, false, true, true]), hasChairRecord: true },
  60,
  undefined,
  arenaCfg
); // 36 + (60/100)*40 = 36 + 24 = 60
const rankedTie = rankProjects([tie1, tie2, projC]);
assert.strictEqual(rankedTie[0].rank, 1);
assert.strictEqual(rankedTie[0].tie, true);
assert.strictEqual(rankedTie[1].rank, 1);
assert.strictEqual(rankedTie[1].tie, true);
assert.strictEqual(rankedTie[2].rank, 3);

// Evento legado (sem Arena Voice): comportamento idêntico ao clássico
const legacy = calculateProjectScore(
  { id: 'leg', name: 'Legado', order: 1 },
  { totalVotes: 4, averageGeneral: 4.0 },
  50,
  undefined,
  { useArenaVoice: false }
);
assert.strictEqual(legacy.useArenaVoice, false);
assert.strictEqual(legacy.rawPoints, 40);
assert.strictEqual(legacy.rawFinalScore, 40);

console.log('Todos os cenários matemáticos do Arena Voice + Voto Popular validados com sucesso!');
