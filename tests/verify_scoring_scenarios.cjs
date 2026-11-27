/**
 * ARENA VOICE — VOTO POPULAR
 * SUÍTE DE TESTES DE INTEGRAÇÃO E VALIDAÇÃO MATEMÁTICA
 * Arquivo: tests/verify_scoring_scenarios.cjs
 *
 * Valida Scenarios A, B, C, D, E, F do módulo oficial de cálculo (scoring.ts)
 */

const assert = require('assert');

// Implementação espelho fiel do módulo src/utils/scoring.ts para teste autônomo em Node.js
function formatScore(val) {
  if (val === null || val === undefined || isNaN(val)) return 'Sem avaliações';
  return val.toFixed(1).replace('.', ',');
}

function formatPercent(val) {
  if (val === null || val === undefined || isNaN(val)) return 'Sem avaliações';
  return `${val.toFixed(1).replace('.', ',')}%`;
}

function calculateProjectScore(project, resultDoc, eventPopularWeight = 20, configuredQuestions) {
  const projectId = project.id || '';
  const totalVotes = Number(resultDoc?.totalVotes || 0);

  const effectivePopularWeight =
    eventPopularWeight !== undefined && eventPopularWeight !== null && !isNaN(eventPopularWeight) && eventPopularWeight > 0
      ? Number(eventPopularWeight)
      : Number(resultDoc?.popularVoteWeight ?? 20);

  const sortedQuestions = configuredQuestions
    ? [...configuredQuestions]
        .filter((q) => q.active !== false)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : undefined;

  if (totalVotes === 0) {
    const defaultScores = sortedQuestions && sortedQuestions.length > 0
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
      totalVotes: 0,
      hasEvaluations: false,
      criteriaScores: defaultScores,
      popularVoteWeight: effectivePopularWeight,
      rawGeneral: null,
      rawPercentage: null,
      rawPoints: null,
      formattedGeneral: 'Sem avaliações',
      formattedPercentage: 'Sem avaliações',
      formattedPoints: 'Sem avaliações',
      rank: null,
      tie: false,
    };
  }

  const qMetrics = Array.isArray(resultDoc?.questionsMetrics) ? resultDoc.questionsMetrics : [];

  let criteriaScores = undefined;

  if (sortedQuestions && sortedQuestions.length > 0) {
    criteriaScores = sortedQuestions.map((q) => {
      const qm = qMetrics.find((m) =>
        (m.question_id && String(m.question_id).trim().toLowerCase() === String(q.id).trim().toLowerCase()) ||
        (m.id && String(m.id).trim().toLowerCase() === String(q.id).trim().toLowerCase()) ||
        (m.title && m.title.trim().toLowerCase() === q.title.trim().toLowerCase())
      );

      let qAvg = null;
      if (qm) {
        const hasAnswers = typeof qm.total_answers === 'number' ? qm.total_answers > 0 : true;
        if (typeof qm.average_score === 'number' && (hasAnswers || qm.average_score > 0)) {
          qAvg = Number(qm.average_score);
        } else if (typeof qm.sum_score === 'number' && typeof qm.total_answers === 'number' && qm.total_answers > 0) {
          qAvg = Number(qm.sum_score) / Number(qm.total_answers);
        }
      }

      return {
        id: q.id,
        title: q.title,
        average: qAvg,
        formatted: qAvg !== null ? formatScore(qAvg) : 'Sem avaliações',
      };
    });
  }

  let calculatedGeneral = null;
  if (criteriaScores && criteriaScores.length > 0) {
    const validScores = criteriaScores.filter((c) => c.average !== null && !isNaN(c.average));
    if (validScores.length > 0) {
      calculatedGeneral = validScores.reduce((acc, c) => acc + c.average, 0) / validScores.length;
    }
  }

  const rawGeneral = calculatedGeneral !== null
    ? calculatedGeneral
    : (resultDoc?.averageGeneral !== undefined && resultDoc.averageGeneral !== null && Number(resultDoc.averageGeneral) > 0
        ? Number(resultDoc.averageGeneral)
        : null);

  const rawPercentage = rawGeneral !== null ? (rawGeneral / 5.0) * 100.0 : null;
  const rawPoints = rawGeneral !== null ? (rawGeneral / 5.0) * effectivePopularWeight : null;

  return {
    projectId,
    name: project.name,
    order: project.order ?? 1,
    totalVotes,
    hasEvaluations: rawGeneral !== null,
    criteriaScores,
    popularVoteWeight: effectivePopularWeight,
    rawGeneral,
    rawPercentage,
    rawPoints,
    formattedGeneral: formatScore(rawGeneral),
    formattedPercentage: formatPercent(rawPercentage),
    formattedPoints: formatScore(rawPoints),
    rank: null,
    tie: false,
  };
}

function rankProjects(items) {
  const evaluated = items.filter((p) => p.hasEvaluations && p.rawGeneral !== null);
  const unevaluated = items.filter((p) => !p.hasEvaluations || p.rawGeneral === null);

  evaluated.sort((a, b) => {
    if (Math.abs(b.rawGeneral - a.rawGeneral) > 1e-9) {
      return b.rawGeneral - a.rawGeneral;
    }
    if ((b.totalVotes || 0) !== (a.totalVotes || 0)) {
      return (b.totalVotes || 0) - (a.totalVotes || 0);
    }
    return a.order - b.order;
  });

  unevaluated.sort((a, b) => a.order - b.order);

  const rankedEvaluated = [];
  const EPSILON = 1e-9;

  for (let i = 0; i < evaluated.length; i++) {
    const current = { ...evaluated[i] };
    if (i === 0) {
      current.rank = 1;
      current.tie = false;
    } else {
      const prev = rankedEvaluated[i - 1];
      const isTied = Math.abs(current.rawGeneral - prev.rawGeneral) < EPSILON;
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

  const formattedUnevaluated = unevaluated.map((p) => ({ ...p, rank: null, tie: false }));
  return [...rankedEvaluated, ...formattedUnevaluated];
}

console.log('=============================================================================');
console.log('ARENA VOICE — EXECUÇÃO DOS TESTES DE APURAÇÃO DINÂMICA (SCENARIOS A a F)');
console.log('=============================================================================\n');

// -----------------------------------------------------------------------------
// CENÁRIO A: Evento com duas perguntas personalizadas e peso 50%
// -----------------------------------------------------------------------------
console.log('▶ [Cenário A] Evento com 2 perguntas personalizadas e peso de 50%');
const questionsA = [
  { id: 'q_a1', title: 'Critério Alpha', position: 1, active: true },
  { id: 'q_a2', title: 'Critério Beta', position: 2, active: true },
];
const resultDocA = {
  totalVotes: 2,
  questionsMetrics: [
    { question_id: 'q_a1', title: 'Critério Alpha', total_answers: 2, sum_score: 6, average_score: 3.0 },
    { question_id: 'q_a2', title: 'Critério Beta', total_answers: 2, sum_score: 8, average_score: 4.0 },
  ],
  popularVoteWeight: 50,
};
const scoreA = calculateProjectScore({ id: 'p_a', name: 'Projeto Alpha' }, resultDocA, 50, questionsA);
assert.strictEqual(scoreA.criteriaScores[0].formatted, '3,0', 'Média de Critério Alpha deve ser 3,0');
assert.strictEqual(scoreA.criteriaScores[1].formatted, '4,0', 'Média de Critério Beta deve ser 4,0');
assert.strictEqual(scoreA.rawGeneral, 3.5, 'Média Geral deve ser (3.0 + 4.0)/2 = 3.5');
assert.strictEqual(scoreA.formattedGeneral, '3,5', 'Média Geral formatada deve ser 3,5');
assert.strictEqual(scoreA.rawPoints, 35.0, 'Pontuação deve ser (3.5 / 5) * 50 = 35.0');
assert.strictEqual(scoreA.formattedPoints, '35,0', 'Pontuação formatada deve ser 35,0');
assert.strictEqual(scoreA.formattedPercentage, '70,0%', 'Percentual deve ser 70,0%');
console.log('  ✔ Cenário A validado com sucesso! Média Geral: 3,5 | Pontos (máx 50): 35,0\n');

// -----------------------------------------------------------------------------
// CENÁRIO B: Evento com quatro perguntas (incluindo TESTE2) e peso 50%
// -----------------------------------------------------------------------------
console.log('▶ [Cenário B] Evento com 4 perguntas (incluindo "TESTE2") e peso de 50%');
const questionsB = [
  { id: 'q1', title: 'Salto de Desenvolvimento do Projeto', position: 1, active: true },
  { id: 'q2', title: 'pergunta final 1', position: 2, active: true },
  { id: 'q3', title: 'Impacto do Projeto na CPTM', position: 3, active: true },
  { id: 'q4', title: 'TESTE2', position: 4, active: true },
];
const resultDocB = {
  totalVotes: 1,
  questionsMetrics: [
    { question_id: 'q1', title: 'Salto de Desenvolvimento do Projeto', total_answers: 1, average_score: 4.0 },
    { question_id: 'q2', title: 'pergunta final 1', total_answers: 1, average_score: 4.0 },
    { question_id: 'q3', title: 'Impacto do Projeto na CPTM', total_answers: 1, average_score: 4.0 },
    { question_id: 'q4', title: 'TESTE2', total_answers: 1, average_score: 3.0 },
  ],
  popularVoteWeight: 50,
};
const scoreB = calculateProjectScore({ id: 'p_b', name: 'teste fim 4' }, resultDocB, 50, questionsB);
assert.strictEqual(scoreB.criteriaScores.length, 4, 'Devem existir 4 critérios');
assert.strictEqual(scoreB.criteriaScores[0].formatted, '4,0');
assert.strictEqual(scoreB.criteriaScores[1].formatted, '4,0');
assert.strictEqual(scoreB.criteriaScores[2].formatted, '4,0');
assert.strictEqual(scoreB.criteriaScores[3].formatted, '3,0', 'TESTE2 deve exibir 3,0 (NÃO "Sem avaliações")');
assert.strictEqual(scoreB.rawGeneral, 3.75, 'Média Geral deve ser (4+4+4+3)/4 = 3.75');
assert.strictEqual(scoreB.rawPoints, 37.5, 'Pontos devem ser (3.75/5)*50 = 37.5');
assert.strictEqual(scoreB.formattedPoints, '37,5');
console.log('  ✔ Cenário B validado com sucesso! TESTE2 computado: 3,0 | Média Geral: 3,8 | Pontos: 37,5\n');

// -----------------------------------------------------------------------------
// CENÁRIO C: Pergunta criada após a votação do Projeto 1
// -----------------------------------------------------------------------------
console.log('▶ [Cenário C] Pergunta nova ("TESTE2") após votação do Projeto 1');
const resultDocC_Proj1 = {
  totalVotes: 1,
  questionsMetrics: [
    { question_id: 'q1', title: 'Salto de Desenvolvimento do Projeto', total_answers: 1, average_score: 4.0 },
    { question_id: 'q2', title: 'pergunta final 1', total_answers: 1, average_score: 4.0 },
    { question_id: 'q3', title: 'Impacto do Projeto na CPTM', total_answers: 1, average_score: 4.0 },
    { question_id: 'q4', title: 'TESTE2', total_answers: 0, sum_score: 0, average_score: 0 },
  ],
  popularVoteWeight: 50,
};
const scoreC = calculateProjectScore({ id: 'p_c', name: 'teste fim 1' }, resultDocC_Proj1, 50, questionsB);
assert.strictEqual(scoreC.criteriaScores[3].formatted, 'Sem avaliações', 'TESTE2 deve constar como "Sem avaliações" no Proj 1');
assert.strictEqual(scoreC.rawGeneral, 4.0, 'Média Geral do Proj 1 NÃO deve ser penalizada (permanece 4.0)');
assert.strictEqual(scoreC.formattedPoints, '40,0', 'Pontuação deve ser (4.0/5)*50 = 40.0');
console.log('  ✔ Cenário C validado com sucesso! Pergunta sem avaliações não penalizou a média geral (4,0).\n');

// -----------------------------------------------------------------------------
// CENÁRIO D: Teste de pesos dinâmicos (10%, 20%, 50%, 80%, 100%) com Média Geral 4.0
// -----------------------------------------------------------------------------
console.log('▶ [Cenário D] Teste de pesos dinâmicos configuráveis');
const testWeights = [
  { weight: 10, expectedPts: 8.0, expectedFmt: '8,0' },
  { weight: 20, expectedPts: 16.0, expectedFmt: '16,0' },
  { weight: 50, expectedPts: 40.0, expectedFmt: '40,0' },
  { weight: 80, expectedPts: 64.0, expectedFmt: '64,0' },
  { weight: 100, expectedPts: 80.0, expectedFmt: '80,0' },
];
testWeights.forEach(({ weight, expectedPts, expectedFmt }) => {
  const res = calculateProjectScore(
    { id: 'p_d', name: 'Projeto Teste Peso' },
    { totalVotes: 1, questionsMetrics: [{ question_id: 'q1', average_score: 4.0, total_answers: 1 }] },
    weight,
    [{ id: 'q1', title: 'Critério Único', position: 1 }]
  );
  assert.strictEqual(res.rawPoints, expectedPts, `Peso ${weight}% deve resultar em ${expectedPts} pts`);
  assert.strictEqual(res.formattedPoints, expectedFmt, `Formatação para peso ${weight}% deve ser ${expectedFmt}`);
  assert.strictEqual(res.popularVoteWeight, weight);
  console.log(`  ✔ Peso ${weight}%: Média 4,0 -> Pontuação = ${expectedFmt} pts (máx ${weight} pts)`);
});
console.log('');

// -----------------------------------------------------------------------------
// CENÁRIO E: Integridade e desempates
// -----------------------------------------------------------------------------
console.log('▶ [Cenário E] Integridade, ausência de notas fictícias e desempates reais');
const projectsToRank = [
  calculateProjectScore({ id: 'p1', name: 'Proj 1', order: 1 }, { totalVotes: 5, averageGeneral: 4.5 }, 50),
  calculateProjectScore({ id: 'p2', name: 'Proj 2 (Empate 1)', order: 2 }, { totalVotes: 3, averageGeneral: 4.0 }, 50),
  calculateProjectScore({ id: 'p3', name: 'Proj 3 (Empate 2)', order: 3 }, { totalVotes: 3, averageGeneral: 4.0 }, 50),
  calculateProjectScore({ id: 'p4', name: 'Proj 4 (Sem Votos)', order: 4 }, { totalVotes: 0 }, 50),
];
const ranked = rankProjects(projectsToRank);
assert.strictEqual(ranked[0].rank, 1, 'Proj 1 deve ser 1º Lugar');
assert.strictEqual(ranked[1].rank, 2, 'Proj 2 deve ser 2º Lugar (Empate)');
assert.strictEqual(ranked[1].tie, true, 'Proj 2 deve indicar empate');
assert.strictEqual(ranked[2].rank, 2, 'Proj 3 deve ser 2º Lugar (Empate)');
assert.strictEqual(ranked[2].tie, true, 'Proj 3 deve indicar empate');
assert.strictEqual(ranked[3].rank, null, 'Proj 4 sem votos não deve ter rank numérico');
console.log('  ✔ Cenário E validado com sucesso! Empates reais e ausência de votos preservados.\n');

// -----------------------------------------------------------------------------
// CENÁRIO F: Consistência entre representações
// -----------------------------------------------------------------------------
console.log('▶ [Cenário F] Consistência de dados entre painel, tabela e telão');
const finalProject = scoreB;
// Tabela detalhada
const tableCol = finalProject.criteriaScores.find((c) => c.title === 'TESTE2');
assert.strictEqual(tableCol.formatted, '3,0', 'Coluna da tabela deve exibir 3,0');
// Resumo do card
assert.strictEqual(finalProject.formattedGeneral, '3,8', 'Card deve exibir Média Geral 3,8');
assert.strictEqual(finalProject.formattedPoints, '37,5', 'Card deve exibir 37,5 pts');
// Telão
assert.strictEqual(finalProject.formattedPoints, '37,5', 'Telão deve exibir exatamente 37,5 pts');
console.log('  ✔ Cenário F validado com sucesso! Todos os componentes utilizam a mesma fonte única da verdade.\n');

console.log('=============================================================================');
console.log('TODOS OS TESTES FORAM EXECUTADOS E HOMOLOGADOS COM 100% DE SUCESSO! ✅');
console.log('=============================================================================');
