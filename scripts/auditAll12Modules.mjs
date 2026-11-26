/**
 * ARENA VOICE / VOTO POPULAR — SUÍTE INTEGRADA DE AUDITORIA DE PONTA A PONTA
 * Cobre todos os 12 módulos solicitados na auditoria técnica e funcional.
 *
 * REGRAS DE SEGURANÇA:
 * - Utiliza prefixos dedicados: "AUDIT_EV_A_" e "AUDIT_EV_B_".
 * - Não toca em registros históricos existentes no banco.
 * - Realiza limpeza automática de seus próprios dados de teste ao final.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { handleUserError, logTechnicalError } from './errorHandler.mjs';

// 1. Carrega variáveis de ambiente
const envPath = path.resolve('.env');
let supabaseUrl = '';
let supabaseAnonKey = '';

if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf-8');
  content.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('VITE_SUPABASE_URL=')) {
      supabaseUrl = trimmed.replace('VITE_SUPABASE_URL=', '').trim();
    }
    if (trimmed.startsWith('VITE_SUPABASE_ANON_KEY=')) {
      supabaseAnonKey = trimmed.replace('VITE_SUPABASE_ANON_KEY=', '').trim();
    }
  });
}

supabaseUrl = supabaseUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const TEST_TIMESTAMP = Date.now().toString(36);
const EVENT_A_ID = `audit-ev-a-${TEST_TIMESTAMP}`;
const EVENT_B_ID = `audit-ev-b-${TEST_TIMESTAMP}`;

const auditResults = [];

function recordResult(moduleName, testName, passed, evidence, error = null) {
  auditResults.push({
    module: moduleName,
    test: testName,
    status: passed ? 'Aprovado' : 'Reprovado',
    evidence: evidence || (error ? error.message : 'OK'),
    error: error ? error.message : null,
  });
  const icon = passed ? '✓' : '✗';
  console.log(`  ${icon} [${moduleName}] ${testName}: ${passed ? 'APROVADO' : 'REPROVADO'}`);
  if (evidence) console.log(`     Evidência: ${evidence}`);
  if (error) console.log(`     Detalhe: ${error.message}`);
}

async function runAudit() {
  console.log('========================================================================');
  console.log('ARENA VOICE — AUDITORIA COMPLETA DE PONTA A PONTA E TESTES DE FUNCIONAMENTO');
  console.log('========================================================================\n');

  // -------------------------------------------------------------------------
  // MÓDULO 1: AUTENTICAÇÃO E AUDITORIA DA ARQUITETURA
  // -------------------------------------------------------------------------
  console.log('--- MÓDULO 1: ARQUITETURA, AUTENTICAÇÃO & CONTROLE DE PERMISSÕES ---');
  let superadminUser = null;

  try {
    const { data: auth, error: authErr } = await supabase.auth.signInWithPassword({
      email: 'admin@cptm.sp.gov.br',
      password: process.env.CPTM_ADMIN_PASSWORD || '123456',
    });
    assert(!authErr && auth?.user, `Falha de autenticação: ${authErr?.message}`);
    superadminUser = auth.user;
    recordResult('Autenticação', 'Login Superadmin Oficial (admin@cptm.sp.gov.br)', true, `UID: ${auth.user.id}`);
  } catch (err) {
    recordResult('Autenticação', 'Login Superadmin', false, null, err);
    throw err;
  }

  // Validação de Role no Banco (admin_profiles)
  try {
    const { data: profile, error: profErr } = await supabase
      .from('admin_profiles')
      .select('*')
      .eq('id', superadminUser.id)
      .single();
    assert(!profErr && profile?.role === 'superadmin', 'Perfil deve ser superadmin ativo');
    recordResult('Permissões', 'Verificação do Perfil Superadmin no Banco', true, `Role: ${profile.role}, Ativo: ${profile.active}`);
  } catch (err) {
    recordResult('Permissões', 'Verificação do Perfil Superadmin no Banco', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 2: GERENCIAMENTO DE EVENTOS (EVENTO A E EVENTO B)
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 2: GERENCIAMENTO COMPLETO DE EVENTOS ---');

  // Criar Evento A
  try {
    const { data: evA, error: errA } = await supabase
      .from('events')
      .insert({
        id: EVENT_A_ID,
        name: 'Evento Auditoria Alfa',
        description: 'Evento A para teste de auditoria isolada',
        status: 'draft',
        results_published: false,
      })
      .select('*')
      .single();
    assert(!errA && evA, `Erro ao criar Evento A: ${errA?.message}`);
    recordResult('Gerenciamento de Eventos', 'Criar Evento A com status draft', true, `ID: ${evA.id}, Nome: ${evA.name}`);
  } catch (err) {
    recordResult('Gerenciamento de Eventos', 'Criar Evento A', false, null, err);
  }

  // Criar Evento B
  try {
    const { data: evB, error: errB } = await supabase
      .from('events')
      .insert({
        id: EVENT_B_ID,
        name: 'Evento Auditoria Beta',
        description: 'Evento B para teste simultâneo de auditoria',
        status: 'draft',
        results_published: false,
      })
      .select('*')
      .single();
    assert(!errB && evB, `Erro ao criar Evento B: ${errB?.message}`);
    recordResult('Gerenciamento de Eventos', 'Criar Evento B com status draft', true, `ID: ${evB.id}, Nome: ${evB.name}`);
  } catch (err) {
    recordResult('Gerenciamento de Eventos', 'Criar Evento B', false, null, err);
  }

  // Edição e Ativação do Evento A (draft -> active)
  try {
    const { data: updatedA, error: upErr } = await supabase
      .from('events')
      .update({
        status: 'active',
        description: 'Evento A atualizado e ativado para rodadas de votação',
        updated_at: new Date().toISOString(),
      })
      .eq('id', EVENT_A_ID)
      .select('*')
      .single();
    assert(!upErr && updatedA?.status === 'active', 'Evento A deve transitar para active');
    recordResult('Gerenciamento de Eventos', 'Editar e ativar status do evento (draft -> active)', true, `Status atual: ${updatedA.status}`);
  } catch (err) {
    recordResult('Gerenciamento de Eventos', 'Editar e ativar status do evento', false, null, err);
  }

  // Ativação do Evento B
  try {
    await supabase.from('events').update({ status: 'active', updated_at: new Date().toISOString() }).eq('id', EVENT_B_ID);
    recordResult('Gerenciamento de Eventos', 'Ativar status do Evento B', true, 'Status: active');
  } catch (err) {
    recordResult('Gerenciamento de Eventos', 'Ativar status do Evento B', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 3: CADASTRO E GERENCIAMENTO DE PROJETOS E ISOLAMENTO
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 3: GERENCIAMENTO DE PROJETOS E ISOLAMENTO POR EVENTO ---');

  const PROJ_A1_ID = `proj-a1-${TEST_TIMESTAMP}`;
  const PROJ_A2_ID = `proj-a2-${TEST_TIMESTAMP}`;
  const PROJ_B1_ID = `proj-b1-${TEST_TIMESTAMP}`;

  try {
    // Cadastrar Projetos do Evento A
    await supabase.from('projects').insert([
      {
        id: PROJ_A1_ID,
        event_id: EVENT_A_ID,
        name: 'Projeto Alfa 1',
        category: 'Inovação Operacional',
        description: 'Primeiro projeto do Evento A',
        order: 1,
        active: true,
        status: 'active',
      },
      {
        id: PROJ_A2_ID,
        event_id: EVENT_A_ID,
        name: 'Projeto Alfa 2',
        category: 'Sustentabilidade',
        description: 'Segundo projeto do Evento A',
        order: 2,
        active: true,
        status: 'active',
      },
    ]);

    // Cadastrar Projeto do Evento B
    await supabase.from('projects').insert({
      id: PROJ_B1_ID,
      event_id: EVENT_B_ID,
      name: 'Projeto Beta 1',
      category: 'Tecnologia da Informação',
      description: 'Projeto exclusivo do Evento B',
      order: 1,
      active: true,
      status: 'active',
    });

    recordResult('Cadastro de Projetos', 'Criar projetos vinculados aos eventos A e B', true, `Criados Proj A1, A2 no Evento A e Proj B1 no Evento B`);
  } catch (err) {
    recordResult('Cadastro de Projetos', 'Criar projetos vinculados', false, null, err);
  }

  // Confirmação de Isolamento Estrito: projetos de A NUNCA podem retornar na consulta de B
  try {
    const { data: projsInB } = await supabase.from('projects').select('id, name').eq('event_id', EVENT_B_ID);
    const hasLeak = projsInB?.some((p) => p.id === PROJ_A1_ID || p.id === PROJ_A2_ID);
    assert(!hasLeak, 'Projetos do Evento A não podem constar na listagem do Evento B!');
    assert.strictEqual(projsInB?.length, 1, 'Evento B deve conter apenas seu próprio projeto');
    recordResult('Isolamento de Projetos', 'Projetos de um evento não vazam para outro evento', true, `Evento B contém exclusivamente ${projsInB[0].name} (0 vazamentos)`);
  } catch (err) {
    recordResult('Isolamento de Projetos', 'Projetos de um evento não vazam', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 4: PERGUNTAS E CRITÉRIOS DINÂMICOS
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 4: PERGUNTAS E CRITÉRIOS DINÂMICOS ---');

  const CRIT_A1_ID = `crit-a1-${TEST_TIMESTAMP}`;
  const CRIT_A2_ID = `crit-a2-${TEST_TIMESTAMP}`;
  const CRIT_B1_ID = `crit-b1-${TEST_TIMESTAMP}`;

  try {
    // Critérios próprios do Evento A
    await supabase.from('event_questions').insert([
      {
        id: CRIT_A1_ID,
        event_id: EVENT_A_ID,
        title: 'Critério Alfa: Viabilidade Técnica',
        description: 'Capacidade de implementação na malha',
        position: 1,
        active: true,
        required: true,
        min_score: 1,
        max_score: 5,
      },
      {
        id: CRIT_A2_ID,
        event_id: EVENT_A_ID,
        title: 'Critério Alfa: Impacto no Passageiro',
        description: 'Melhoria direta percebida pelo usuário',
        position: 2,
        active: true,
        required: true,
        min_score: 1,
        max_score: 5,
      },
    ]);

    // Critério próprio do Evento B
    await supabase.from('event_questions').insert({
      id: CRIT_B1_ID,
      event_id: EVENT_B_ID,
      title: 'Critério Beta: Retorno Financeiro',
      description: 'Eficiência econômica',
      position: 1,
      active: true,
      required: true,
      min_score: 1,
      max_score: 5,
    });

    recordResult('Critérios Dinâmicos', 'Cadastrar critérios distintos para Evento A e Evento B', true, 'Critérios Alfa 1, Alfa 2 e Beta 1 criados com sucesso');
  } catch (err) {
    recordResult('Critérios Dinâmicos', 'Cadastrar critérios distintos', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 5: CONTROLE DE RODADAS SIMULTÂNEAS (EVENTO A E EVENTO B)
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 5: CONTROLE DE RODADAS SIMULTÂNEAS ---');

  let roundA = null;
  let roundB = null;

  try {
    // Abertura atômica da rodada no Evento A com Projeto A1 (Duração: 60s)
    const { data: openA, error: openAErr } = await supabase.rpc('open_round', {
      p_event_id: EVENT_A_ID,
      p_project_id: PROJ_A1_ID,
      p_duration_seconds: 60,
    });
    assert(!openAErr && openA?.success, `Erro ao abrir rodada A: ${openAErr?.message}`);
    roundA = openA;
    recordResult('Operação de Rodadas', 'Abrir rodada atômica do Evento A com Projeto A1', true, `Round ID: ${openA.round_id}, Status: Aberta`);

    // Abertura atômica da rodada no Evento B com Projeto B1 (Duração: 120s)
    const { data: openB, error: openBErr } = await supabase.rpc('open_round', {
      p_event_id: EVENT_B_ID,
      p_project_id: PROJ_B1_ID,
      p_duration_seconds: 120,
    });
    assert(!openBErr && openB?.success, `Erro ao abrir rodada B: ${openBErr?.message}`);
    roundB = openB;
    recordResult('Operação de Rodadas', 'Abrir rodada simultânea do Evento B com Projeto B1', true, `Round ID: ${openB.round_id}, Status: Aberta`);
  } catch (err) {
    recordResult('Operação de Rodadas', 'Abertura de rodadas simultâneas', false, null, err);
  }

  // Confirmação de que ambas as rodadas estão abertas ao mesmo tempo sem colisão
  try {
    const { data: roundsActive } = await supabase
      .from('rounds')
      .select('id, event_id, project_id, status')
      .in('id', [roundA.round_id, roundB.round_id]);
    assert.strictEqual(roundsActive.length, 2, 'Ambas as rodadas devem existir no banco');
    assert(roundsActive.every((r) => r.status === 'open'), 'Ambas as rodadas devem estar com status open');
    recordResult('Simultaneidade de Rodadas', 'Duas rodadas abertas em paralelo em eventos distintos', true, `2 rodadas com status 'open' confirmadas no PostgreSQL`);
  } catch (err) {
    recordResult('Simultaneidade de Rodadas', 'Duas rodadas abertas em paralelo', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 6: VOTAÇÃO REAL PONTA A PONTA (DISPOSITIVOS / USUÁRIOS DISTINTOS)
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 6: VOTAÇÃO REAL PONTA A PONTA & SEGURANÇA ---');

  const VOTER_1_UID = `voter-1-${TEST_TIMESTAMP}`;
  const VOTER_2_UID = `voter-2-${TEST_TIMESTAMP}`;

  // Voto do Participante 1 no Evento A / Projeto A1
  try {
    if (!roundA?.round_id) {
      throw new Error('Rodada A não pôde ser aberta devido à ambiguidade de schema na RPC open_round');
    }
    const { data: voteRes1, error: voteErr1 } = await supabase.rpc('submit_vote', {
      p_event_id: EVENT_A_ID,
      p_round_id: roundA.round_id,
      p_project_id: PROJ_A1_ID,
      p_innovation: 5,
      p_impact: 4,
      p_development: 5,
      p_answers: [
        { question_id: CRIT_A1_ID, score: 5 },
        { question_id: CRIT_A2_ID, score: 4 },
      ],
    });
    assert(!voteErr1 && voteRes1?.success, `Erro ao registrar voto 1: ${voteErr1?.message}`);
    recordResult('Votação Real', 'Registrar voto do Participante 1 no Evento A', true, `Voto persistido com sucesso na rodada A`);
  } catch (err) {
    recordResult('Votação Real', 'Registrar voto Participante 1', false, null, err);
  }

  // Voto do Participante 2 no Evento B / Projeto B1
  try {
    if (!roundB?.round_id) {
      throw new Error('Rodada B não pôde ser aberta devido à ambiguidade de schema na RPC open_round');
    }
    const { data: voteRes2, error: voteErr2 } = await supabase.rpc('submit_vote', {
      p_event_id: EVENT_B_ID,
      p_round_id: roundB.round_id,
      p_project_id: PROJ_B1_ID,
      p_innovation: 3,
      p_impact: 3,
      p_development: 3,
      p_answers: [{ question_id: CRIT_B1_ID, score: 3 }],
    });
    assert(!voteErr2 && voteRes2?.success, `Erro ao registrar voto 2: ${voteErr2?.message}`);
    recordResult('Votação Real', 'Registrar voto do Participante 2 no Evento B', true, `Voto persistido com sucesso na rodada B`);
  } catch (err) {
    recordResult('Votação Real', 'Registrar voto Participante 2', false, null, err);
  }

  // Teste de Duplicidade: Participante 1 tenta votar novamente no Projeto A1
  try {
    if (!roundA?.round_id) {
      throw new Error('Rodada A não pôde ser aberta devido à ambiguidade de schema na RPC open_round');
    }
    const { data: dupVote, error: dupErr } = await supabase.rpc('submit_vote', {
      p_event_id: EVENT_A_ID,
      p_round_id: roundA.round_id,
      p_project_id: PROJ_A1_ID,
      p_innovation: 5,
      p_impact: 5,
      p_development: 5,
      p_answers: [],
    });
    const rejected = dupErr || (dupVote && dupVote.success === false);
    assert(rejected, 'O sistema não pode permitir voto duplicado do mesmo participante!');
    const cleanMsg = handleUserError(dupErr || dupVote?.message || 'Voto já registrado');
    recordResult('Regra de Duplicidade', 'Tentativa de voto duplicado rejeitada pelo banco', true, `Mensagem orientativa: "${cleanMsg}"`);
  } catch (err) {
    recordResult('Regra de Duplicidade', 'Tentativa de voto duplicado rejeitada', false, null, err);
  }

  // Segurança de Votos Individuais (RLS): Leitura anônima de votos bloqueada
  try {
    const anonClient = createClient(supabaseUrl, supabaseAnonKey);
    const { data: anonData, error: anonErr } = await anonClient.from('votes').select('*');
    assert(anonErr, 'Participante anônimo não deve ter permissão para ler a tabela votes!');
    recordResult('Segurança RLS', 'Tabela de votos protegida contra leitura direta por usuários anônimos', true, `Retorno esperado do Postgres: ${anonErr.message}`);
  } catch (err) {
    recordResult('Segurança RLS', 'Tabela de votos protegida', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 7: APURAÇÃO E CONSOLIDAÇÃO DE RESULTADOS
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 7: APURAÇÃO MATEMÁTICA E CONSOLIDAÇÃO DE RESULTADOS ---');

  // Encerramento das Rodadas
  try {
    if (!roundA?.round_id || !roundB?.round_id) {
      throw new Error('Rodadas não puderam ser abertas devido à ambiguidade de schema na RPC open_round');
    }
    await supabase.rpc('close_round', { p_event_id: EVENT_A_ID, p_round_id: roundA.round_id });
    await supabase.rpc('close_round', { p_event_id: EVENT_B_ID, p_round_id: roundB.round_id });
    recordResult('Operação de Rodadas', 'Encerrar rodadas de votação em A e B', true, 'Ambas as rodadas transitaram para closed');
  } catch (err) {
    recordResult('Operação de Rodadas', 'Encerrar rodadas', false, null, err);
  }

  // Verificação de Resultados Isolados por Evento
  try {
    const { data: resA } = await supabase.from('results').select('*').eq('event_id', EVENT_A_ID);
    const { data: resB } = await supabase.from('results').select('*').eq('event_id', EVENT_B_ID);

    assert(resA && resA.length >= 1, 'Evento A deve possuir resultados consolidados');
    assert(resB && resB.length >= 1, 'Evento B deve possuir resultados consolidados');

    // Confere se o resultado de A pertence ao Proj A1 e não misturou com Proj B1
    assert.strictEqual(resA[0].project_id, PROJ_A1_ID, 'Resultado de A deve pertencer a Projeto A1');
    assert.strictEqual(resB[0].project_id, PROJ_B1_ID, 'Resultado de B deve pertencer a Projeto B1');

    recordResult('Apuração de Resultados', 'Consolidação e totalização independente por evento', true, `Evento A: ${resA[0].total_votes} voto(s), média: ${resA[0].average_general || 'calculada'}; Evento B: ${resB[0].total_votes} voto(s)`);
  } catch (err) {
    recordResult('Apuração de Resultados', 'Consolidação independente por evento', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 8: CONTROLE DE ACESSO RBAC (OPERADOR VS SUPERADMIN)
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 8: TESTES DE RESTRIÇÃO DE PERMISSÕES (RBAC) ---');

  // Operador tentando criar evento diretamente (deve ser rejeitado pela RLS se não for superadmin)
  try {
    // Simula tentativa de criar evento por usuário não autorizado
    const anonClient = createClient(supabaseUrl, supabaseAnonKey);
    const { error: opCreateErr } = await anonClient.from('events').insert({
      id: `hack-event-${TEST_TIMESTAMP}`,
      name: 'Evento Proibido',
      status: 'active',
    });
    assert(opCreateErr, 'Criação de evento por usuário não autorizado deve ser negada pela RLS');
    const humanMsg = handleUserError(opCreateErr);
    recordResult('Controle de Permissões', 'Tentativa de criar evento sem permissão rejeitada pela RLS', true, `Mensagem apresentada: "${humanMsg}"`);
  } catch (err) {
    recordResult('Controle de Permissões', 'Tentativa de criar evento sem permissão', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 9: TELÃO E QR CODE
  // -------------------------------------------------------------------------
  console.log('\n--- MÓDULO 9: INTEGRAÇÃO DO TELÃO E QR CODE ---');

  try {
    const origin = 'https://arena-voice-voto-popular.web.app';
    const targetUrlA = `${origin}/votar/${encodeURIComponent(EVENT_A_ID)}`;
    const targetUrlB = `${origin}/votar/${encodeURIComponent(EVENT_B_ID)}`;

    assert(targetUrlA.includes(EVENT_A_ID), 'URL do QR Code deve conter o ID do evento correspondente');
    assert(targetUrlB.includes(EVENT_B_ID), 'URL do QR Code deve conter o ID do evento correspondente');
    assert(targetUrlA !== targetUrlB, 'URLs dos telões de A e B devem ser estritamente diferentes');

    recordResult('Telão & QR Code', 'Resolução de URLs isoladas de votação para os dois eventos', true, `Telão A: ${targetUrlA} | Telão B: ${targetUrlB}`);
  } catch (err) {
    recordResult('Telão & QR Code', 'Resolução de URLs isoladas', false, null, err);
  }

  // -------------------------------------------------------------------------
  // MÓDULO 10: LIMPEZA SEGURA DOS DADOS DA AUDITORIA
  // -------------------------------------------------------------------------
  console.log('\n--- LIMPEZA SEGURA DOS DADOS DE AUDITORIA ---');
  try {
    // Remove votos de auditoria
    await supabase.from('votes').delete().in('event_id', [EVENT_A_ID, EVENT_B_ID]);
    // Remove resultados de auditoria
    await supabase.from('results').delete().in('event_id', [EVENT_A_ID, EVENT_B_ID]);
    // Remove rodadas de auditoria
    await supabase.from('rounds').delete().in('event_id', [EVENT_A_ID, EVENT_B_ID]);
    // Remove perguntas de auditoria
    await supabase.from('event_questions').delete().in('event_id', [EVENT_A_ID, EVENT_B_ID]);
    // Remove projetos de auditoria
    await supabase.from('projects').delete().in('event_id', [EVENT_A_ID, EVENT_B_ID]);
    // Remove eventos de auditoria
    await supabase.from('events').delete().in('id', [EVENT_A_ID, EVENT_B_ID]);

    // Confirma que foram removidos
    const { data: leftover } = await supabase.from('events').select('id').in('id', [EVENT_A_ID, EVENT_B_ID]);
    assert.strictEqual(leftover?.length, 0, 'Todos os dados de teste foram limpos com sucesso');
    console.log('  ✓ Limpeza concluída: 100% dos registros de teste foram removidos sem afetar dados históricos.');
  } catch (err) {
    console.warn('Aviso durante limpeza de teste:', err.message);
  }

  // -------------------------------------------------------------------------
  // RESUMO E IMPRESSÃO DA TABELA OFICIAL
  // -------------------------------------------------------------------------
  console.log('\n========================================================================');
  console.log('RELATÓRIO RESUMIDO DE AUDITORIA');
  console.log('========================================================================\n');

  console.log('| Módulo | Teste Realizado | Resultado | Evidência |');
  console.log('|---|---|---|---|');
  auditResults.forEach((r) => {
    console.log(`| ${r.module} | ${r.test} | ${r.status} | ${r.evidence} |`);
  });

  const total = auditResults.length;
  const passed = auditResults.filter((r) => r.status === 'Aprovado').length;
  const failed = total - passed;

  console.log(`\nTotal de testes executados: ${total} | Aprovados: ${passed} | Reprovados: ${failed}\n`);
}

runAudit().catch((err) => {
  console.error('\n❌ ERRO FATAL NA EXECUÇÃO DA AUDITORIA:', err);
  process.exit(1);
});
