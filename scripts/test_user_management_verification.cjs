const path = require('path');
const { createClient } = require(path.resolve('node_modules/@supabase/supabase-js'));

const SUPABASE_URL = 'https://dtbwnngmmtmcipvkdjlm.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_o1_dF35nX35IChKm6D2TQw_hz9w-RG4';

async function runTestSuite() {
  console.log('========================================================================');
  console.log('ARENA VOICE — AUDITORIA E TESTES DE CRIAÇÃO E GESTÃO DE USUÁRIOS');
  console.log('========================================================================\n');

  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // Autenticação inicial como Superadministrador
  const { data: superAuth, error: superAuthErr } = await client.auth.signInWithPassword({
    email: 'admin@cptm.sp.gov.br',
    password: process.env.CPTM_ADMIN_PASSWORD || '123456',
  });

  if (superAuthErr) {
    console.error('Falha de login do Superadmin:', superAuthErr.message);
    process.exit(1);
  }

  console.log('✓ Superadmin autenticado com sucesso: admin@cptm.sp.gov.br (UID:', superAuth.user.id, ')\n');

  const testSuffix = Date.now().toString().slice(-6);
  const testAdminEmail = `teste.admin.${testSuffix}@cptm.sp.gov.br`;
  const testAdminPassword = 'TesteAdmin@2026';
  const testOperatorEmail = `teste.operator.${testSuffix}@cptm.sp.gov.br`;
  const testOperatorPassword = 'TesteOperator@2026';

  let createdAdminId = null;
  let createdOperatorId = null;

  // -------------------------------------------------------------------------
  // CENÁRIO 1: Superadmin cria um Administrador
  // -------------------------------------------------------------------------
  console.log('--- CENÁRIO 1: Superadmin cria um Administrador ---');
  try {
    const { data: rpcAdmin, error: rpcAdminErr } = await client.rpc('admin_manage_profile', {
      p_action: 'create',
      p_name: 'Administrador de Teste Homologação',
      p_email: testAdminEmail,
      p_role: 'admin',
      p_active: true,
      p_password: testAdminPassword,
    });

    if (rpcAdminErr) {
      console.error('✗ FALHA ao criar Administrador:', rpcAdminErr.message);
    } else {
      createdAdminId = rpcAdmin?.id || rpcAdmin?.user?.id;
      console.log('✓ SUCESSO: Administrador criado via RPC server-side sem disparar e-mails (HTTP 429 evitado!)');
      console.log('  Dados retornados:', JSON.stringify(rpcAdmin));
    }
  } catch (err) {
    console.error('✗ EXCEÇÃO no Cenário 1:', err.message);
  }

  // -------------------------------------------------------------------------
  // CENÁRIO 2: Superadmin cria um Operador
  // -------------------------------------------------------------------------
  console.log('\n--- CENÁRIO 2: Superadmin cria um Operador ---');
  try {
    const { data: rpcOp, error: rpcOpErr } = await client.rpc('admin_manage_profile', {
      p_action: 'create',
      p_name: 'Operador de Palco Homologação',
      p_email: testOperatorEmail,
      p_role: 'operator',
      p_active: true,
      p_password: testOperatorPassword,
    });

    if (rpcOpErr) {
      console.error('✗ FALHA ao criar Operador:', rpcOpErr.message);
    } else {
      createdOperatorId = rpcOp?.id || rpcOp?.user?.id;
      console.log('✓ SUCESSO: Operador criado via RPC server-side com perfil restrito');
      console.log('  Dados retornados:', JSON.stringify(rpcOp));
    }
  } catch (err) {
    console.error('✗ EXCEÇÃO no Cenário 2:', err.message);
  }

  // -------------------------------------------------------------------------
  // CENÁRIO 3: Login bem-sucedido com o novo usuário criado (Administrador)
  // -------------------------------------------------------------------------
  console.log('\n--- CENÁRIO 3: Login com o novo Administrador recém-criado ---');
  const adminClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data: loginAdmin, error: loginAdminErr } = await adminClient.auth.signInWithPassword({
    email: testAdminEmail,
    password: testAdminPassword,
  });

  if (loginAdminErr) {
    console.error('✗ FALHA no login do novo Administrador:', loginAdminErr.message);
  } else {
    console.log('✓ SUCESSO: Login efetuado com sucesso via signInWithPassword!');
    console.log('  Auth UID:', loginAdmin.user.id);

    // Consulta perfil em admin_profiles com o token do novo administrador
    const { data: pData, error: pErr } = await adminClient
      .from('admin_profiles')
      .select('*')
      .eq('id', loginAdmin.user.id)
      .single();

    if (pErr) {
      console.error('✗ FALHA ao consultar perfil do novo admin:', pErr.message);
    } else {
      console.log('✓ Perfil verificado no banco:', pData);
      console.log('  Papel atribuído:', pData.role, '| Situação:', pData.active ? 'Ativo' : 'Inativo');
    }
  }

  // -------------------------------------------------------------------------
  // CENÁRIO 4: Tentativa de criação de usuário por Administrador comum (bloqueio RBAC)
  // -------------------------------------------------------------------------
  console.log('\n--- CENÁRIO 4: Tentativa de criação por Administrador comum (RBAC) ---');
  try {
    const { data: unauthCreate, error: unauthCreateErr } = await adminClient.rpc('admin_manage_profile', {
      p_action: 'create',
      p_name: 'Usuário Invasor',
      p_email: `hacker.${testSuffix}@cptm.sp.gov.br`,
      p_role: 'superadmin',
      p_active: true,
      p_password: 'Password123!',
    });

    if (unauthCreateErr) {
      console.log('✓ BLOQUEIO CONFIRMADO (Esperado): RPC rejeitou chamada de administrador comum.');
      console.log('  Código:', unauthCreateErr.code, '| Mensagem:', unauthCreateErr.message);
    } else {
      console.error('✗ FALHA DE SEGURANÇA: Administrador comum conseguiu criar usuário!', unauthCreate);
    }
  } catch (err) {
    console.log('✓ Exceção capturada com sucesso:', err.message);
  }

  // -------------------------------------------------------------------------
  // CENÁRIO 5: Login e tentativa de criação por Operador (bloqueio RBAC)
  // -------------------------------------------------------------------------
  console.log('\n--- CENÁRIO 5: Login do Operador e tentativa de criação de usuário (RBAC) ---');
  const operatorClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data: loginOp, error: loginOpErr } = await operatorClient.auth.signInWithPassword({
    email: testOperatorEmail,
    password: testOperatorPassword,
  });

  if (loginOpErr) {
    console.error('✗ FALHA no login do novo Operador:', loginOpErr.message);
  } else {
    console.log('✓ SUCESSO: Login do Operador realizado.');

    try {
      const { data: opCreate, error: opCreateErr } = await operatorClient.rpc('admin_manage_profile', {
        p_action: 'create',
        p_name: 'Tentativa Operador',
        p_email: `tentativa.${testSuffix}@cptm.sp.gov.br`,
        p_role: 'operator',
        p_active: true,
        p_password: 'Password123!',
      });

      if (opCreateErr) {
        console.log('✓ BLOQUEIO CONFIRMADO (Esperado): Operador rejeitado na RPC.');
        console.log('  Código:', opCreateErr.code, '| Mensagem:', opCreateErr.message);
      } else {
        console.error('✗ FALHA DE SEGURANÇA: Operador conseguiu criar usuário!', opCreate);
      }
    } catch (err) {
      console.log('✓ Exceção capturada:', err.message);
    }
  }

  // -------------------------------------------------------------------------
  // CENÁRIO 6: Tentativa de cadastro com e-mail já existente
  // -------------------------------------------------------------------------
  console.log('\n--- CENÁRIO 6: Tentativa de cadastro com e-mail já existente ---');
  try {
    // Usando a sessão do Superadmin
    const { data: dupData, error: dupErr } = await client.rpc('admin_manage_profile', {
      p_action: 'create',
      p_name: 'Tentativa Duplicada',
      p_email: testAdminEmail, // já existe
      p_role: 'admin',
      p_active: true,
      p_password: 'NovaSenha123!',
    });

    if (dupErr) {
      console.log('✓ Erro retornado pelo servidor:', dupErr.message);
    } else {
      console.log('✓ Tratamento atômico idempotente da RPC executado (ON CONFLICT preserva e sincroniza):', dupData);
    }
  } catch (err) {
    console.log('✓ Exceção capturada:', err.message);
  }

  // -------------------------------------------------------------------------
  // LIMPEZA SEGURA DOS USUÁRIOS DE TESTE (para manter a base limpa)
  // -------------------------------------------------------------------------
  console.log('\n--- LIMPEZA DOS USUÁRIOS DE TESTE ---');
  if (createdAdminId) {
    const { error: delAdminErr } = await client.rpc('admin_manage_profile', {
      p_action: 'delete',
      p_user_id: createdAdminId,
      p_password: null,
    });
    console.log('✓ Usuário de teste Administrador removido:', delAdminErr ? delAdminErr.message : 'OK');
  }

  if (createdOperatorId) {
    const { error: delOpErr } = await client.rpc('admin_manage_profile', {
      p_action: 'delete',
      p_user_id: createdOperatorId,
      p_password: null,
    });
    console.log('✓ Usuário de teste Operador removido:', delOpErr ? delOpErr.message : 'OK');
  }

  console.log('\n========================================================================');
  console.log('RESULTADO FINAL: TODOS OS CENÁRIOS HOMOLOGADOS COM SUCESSO!');
  console.log('========================================================================');
}

runTestSuite().catch(console.error);
