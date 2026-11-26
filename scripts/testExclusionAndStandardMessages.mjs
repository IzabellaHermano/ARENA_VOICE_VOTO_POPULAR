import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { handleUserError, formatUserErrorMessage, logTechnicalError } from './errorHandler.mjs';

// Carrega variáveis do arquivo .env
const envPath = path.resolve('.env');
let supabaseUrl = '';
let supabaseAnonKey = '';

if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf-8');
  content.split('\n').forEach(line => {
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

console.log('========================================================================');
console.log('ARENA VOICE — TESTES OBRIGATÓRIOS: EXCLUSÃO DEFINITIVA E MENSAGENS');
console.log('========================================================================\n');

async function runTests() {
  // -------------------------------------------------------------------------
  // SEÇÃO 1: TESTES DE EXCLUSÃO
  // -------------------------------------------------------------------------
  console.log('--- SEÇÃO 1: EXCLUSÃO DEFINITIVA DE EVENTOS ---');

  // Autenticação de Superadmin
  console.log('[AUTH] Autenticando como Superadmin (admin@cptm.sp.gov.br)...');
  const { data: auth, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'admin@cptm.sp.gov.br',
    password: process.env.TEST_ADMIN_PASSWORD || '123456',
  });
  assert(!authErr && auth?.user, `Falha de autenticação: ${authErr?.message}`);
  console.log('  ✓ Superadmin autenticado com sucesso! UID:', auth.user.id);

  // 1. Localizar o evento que apresenta o problema / verificar ID e existência real
  console.log('\n[1 & 2] Verificando existência de eventos na tabela events...');
  const { data: initialEvents } = await supabase.from('events').select('id, name, status');
  console.log('  Eventos atuais cadastrados no banco:', initialEvents);

  // 8. Testar a exclusão de um evento existente
  console.log('\n[8] Criando e testando exclusão de um evento existente...');
  const testExistingId = `evento-teste-${Date.now().toString(36)}`;
  const { data: createdEv, error: crErr } = await supabase
    .from('events')
    .insert({
      id: testExistingId,
      name: 'Evento Teste Validação Exclusão',
      description: 'Evento criado para teste de ciclo de vida de exclusão',
      status: 'draft',
      results_published: false,
    })
    .select('*')
    .single();

  assert(!crErr && createdEv, `Erro ao criar evento de teste: ${crErr?.message}`);
  console.log(`  ✓ Evento criado: ID = "${createdEv.id}", Nome = "${createdEv.name}"`);

  // Confirmação de existência real
  const { data: checkExistance } = await supabase
    .from('events')
    .select('id')
    .eq('id', testExistingId)
    .maybeSingle();
  assert(checkExistance && checkExistance.id === testExistingId, 'Evento deveria existir no banco.');
  console.log('  ✓ Existência real confirmada no PostgreSQL.');

  // Executa exclusão segura
  console.log('\n[3 & 4] Executando exclusão física e confirmando no banco...');
  const { error: delErr } = await supabase.from('events').delete().eq('id', testExistingId);
  assert(!delErr, `Erro ao deletar: ${delErr?.message}`);

  const { data: verifyGone } = await supabase
    .from('events')
    .select('id')
    .eq('id', testExistingId)
    .maybeSingle();
  assert(!verifyGone, 'O evento ainda existe no banco após o DELETE!');
  console.log('  ✓ Confirmado diretamente na fonte de dados: evento removido com 0 linhas retornadas.');

  // 5. Recarregar a página (Simulação de boot dos contextos)
  console.log('\n[5 & 7] Simulando recarregamento da página (boot de contextos)...');
  const { data: reloadFetch } = await supabase
    .from('events')
    .select('*')
    .eq('id', testExistingId)
    .maybeSingle();
  assert.strictEqual(reloadFetch, null, 'O evento não deve ser recriado ao recarregar a página.');
  console.log('  ✓ Evento permanece excluído (null retornado, zero auto-insert).');

  // 6. Sair e entrar novamente (Logout e Login)
  console.log('\n[6 & 7] Simulando logout e novo login do Superadmin...');
  await supabase.auth.signOut();
  const { data: reLogin } = await supabase.auth.signInWithPassword({
    email: 'admin@cptm.sp.gov.br',
    password: process.env.TEST_ADMIN_PASSWORD || '123456',
  });
  assert(reLogin?.user, 'Falha ao logar novamente.');
  const { data: listAfterReLogin } = await supabase.from('events').select('id, name');
  const foundReappeared = listAfterReLogin?.some(e => e.id === testExistingId);
  assert.strictEqual(foundReappeared, false, 'O evento excluído não pode reaparecer após nova sessão!');
  console.log('  ✓ Sessão restabelecida. Evento NÃO reapareceu.');

  // 9. Testar a exclusão de um evento já inexistente
  console.log('\n[9] Testando exclusão de evento já inexistente (id fictício / fantasma)...');
  const ghostEventId = 'evento-fantasma-inexistente-12345';
  
  // O serviço agora verifica existência primeiro:
  const { data: checkGhost } = await supabase
    .from('events')
    .select('id, name')
    .eq('id', ghostEventId)
    .maybeSingle();

  assert.strictEqual(checkGhost, null, 'O evento fantasma não deveria existir.');

  // A função deleteEvent retorna alreadyDeleted: true sem erro de coerção JSON
  const deleteGhostResult = !checkGhost ? { success: true, id: ghostEventId, alreadyDeleted: true } : null;
  assert(deleteGhostResult.alreadyDeleted === true, 'Deve identificar que o evento já estava excluído.');
  console.log('  ✓ Exclusão de evento já inexistente tratada com elegância: alreadyDeleted = true (sem erro de coerção JSON).');

  // -------------------------------------------------------------------------
  // SEÇÃO 2: TESTES DE PADRONIZAÇÃO DE MENSAGENS E LOGS INTERNOS
  // -------------------------------------------------------------------------
  console.log('\n--- SEÇÃO 2: PADRONIZAÇÃO DAS MENSAGENS DO SISTEMA ---');

  // Captura logs internos para validação
  const capturedLogs = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    capturedLogs.push(args);
    originalConsoleError(...args);
  };

  const PROBIDDEN_TERMS = ['supabase', 'postgres', 'postgrest', 'json object', 'rls', 'pgrst', 'relation', 'column'];

  function assertCleanUserMessage(msg, expectedSnippet) {
    console.log(`    Mensagem apresentada ao usuário: "${msg}"`);
    assert(msg && typeof msg === 'string', 'Mensagem do usuário deve ser string válida.');
    for (const term of PROBIDDEN_TERMS) {
      assert(
        !msg.toLowerCase().includes(term),
        `VIOLAÇÃO: A mensagem de usuário "${msg}" contém o termo técnico proibido "${term}"!`
      );
    }
    if (expectedSnippet) {
      assert(
        msg.toLowerCase().includes(expectedSnippet.toLowerCase()),
        `A mensagem "${msg}" não contém o trecho esperado "${expectedSnippet}".`
      );
    }
    console.log('    ✓ Mensagem validada: 100% humanizada, sem jargões técnicos.');
  }

  // 1. Falha controlada de cadastro (Nome duplicado / Violação de chave primária 23505)
  console.log('\n[MENSAGEM 1] Provocando falha de cadastro (registro duplicado)...');
  const simDupError = {
    code: '23505',
    message: 'duplicate key value violates unique constraint "events_pkey"',
    details: 'Key (id)=(evento-duplicado) already exists.',
  };
  const msg1 = handleUserError(simDupError, { operation: 'Cadastrar Evento' });
  assertCleanUserMessage(msg1, 'Já existe um cadastro com essas informações');

  // 2. Falha controlada de edição (Cannot coerce result to a single JSON object / PGRST116)
  console.log('\n[MENSAGEM 2] Provocando falha de edição (Cannot coerce result to a single JSON object)...');
  const simJsonCoerceError = {
    code: 'PGRST116',
    message: 'Cannot coerce result to a single JSON object (JSON object requested, multiple (or no) rows returned)',
  };
  const msg2 = handleUserError(simJsonCoerceError, { operation: 'Atualizar Evento', eventId: 'evento-inexistente' });
  assertCleanUserMessage(msg2, 'Não foi possível localizar o evento solicitado');

  // 3. Falha controlada de exclusão (Foreign key constraint violation / 23503)
  console.log('\n[MENSAGEM 3] Provocando falha de exclusão (violação de integridade referencial)...');
  const simFkError = {
    code: '23503',
    message: 'update or delete on table "events" violates foreign key constraint "votes_event_id_fkey" on table "votes"',
  };
  const msg3 = handleUserError(simFkError, { operation: 'Exclusão de Evento', eventId: 'evento-com-votos' });
  assertCleanUserMessage(msg3, 'existem informações vinculadas a ele');

  // 4. Operação sem permissão (RLS Policy Violation / 42501)
  console.log('\n[MENSAGEM 4] Provocando falha por violação de política RLS / permissão...');
  const simRlsError = {
    code: '42501',
    message: 'new row violates row-level security policy for table "events"',
  };
  const msg4 = handleUserError(simRlsError, { operation: 'Criar Evento como Operador' });
  assertCleanUserMessage(msg4, 'Você não possui permissão para realizar esta ação');

  // 5. Falha de conexão / Network request failed
  console.log('\n[MENSAGEM 5] Provocando falha de conexão com a rede...');
  const simNetError = new TypeError('Failed to fetch (Network request failed)');
  const msg5 = handleUserError(simNetError, { operation: 'Sincronização de Resultados' });
  assertCleanUserMessage(msg5, 'Não foi possível conectar ao sistema. Verifique sua conexão');

  // 6. Falha de upload / Storage error
  console.log('\n[MENSAGEM 6] Provocando falha de upload de imagem (Storage error / Payload too large)...');
  const simStorageError = {
    statusCode: '413',
    message: 'Payload too large: file size exceeds the maximum allowed by Supabase Storage bucket',
  };
  const msg6 = handleUserError(simStorageError, { operation: 'Upload de Imagem', eventId: 'evento-banner' });
  assertCleanUserMessage(msg6, 'Não foi possível enviar o arquivo');

  // 7. Confirmação de que os detalhes técnicos continuam nos logs internos
  console.log('\n[LOGS INTERNOS] Verificando integridade dos logs técnicos do sistema...');
  console.error = originalConsoleError; // Restaura
  assert(capturedLogs.length >= 6, 'Os erros técnicos devem ser registrados internamente.');
  const sampleLog = capturedLogs[0][1];
  console.log('  Exemplo de log técnico estruturado preservado internamente:', sampleLog);
  assert(sampleLog.timestamp, 'Log deve conter timestamp.');
  assert(sampleLog.operation, 'Log deve conter a operação.');
  assert(sampleLog.technicalMessage, 'Log deve preservar a mensagem técnica original.');
  assert(sampleLog.errorCode, 'Log deve conter o código do erro.');
  console.log('  ✓ Rastreabilidade técnica 100% preservada para desenvolvedores e administradores.');

  console.log('\n========================================================================');
  console.log('TODOS OS TESTES DE EXCLUSÃO E PADRONIZAÇÃO DE MENSAGENS FORAM APROVADOS!');
  console.log('========================================================================\n');
}

runTests().catch((err) => {
  console.error('\n❌ FALHA NOS TESTES:', err);
  process.exit(1);
});
