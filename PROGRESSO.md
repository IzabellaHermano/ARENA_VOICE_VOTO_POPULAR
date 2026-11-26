# DIÁRIO DE BORDO — PROGRESSO DO PROJETO
## ARENA VOICE — VOTO POPULAR
> **Documento Oficial de Rastreabilidade, Homologação e Estágio de Desenvolvimento**  
> *Data da Última Atualização: 26 de Novembro de 2026*

---

## 1. 📌 Visão Geral do Estágio Atual

O projeto **Arena Voice — Voto Popular** atingiu sua maturidade de arquitetura, tendo sua estrutura principal de funcionalidades completamente desenvolvida e integrada ao fluxo de ponta a ponta.

### Principais Marcos Concluídos:
* **Transição Arquitetural Consolidada:** Toda a camada de persistência e regras de negócio foi portada do Firebase (Firestore/Cloud Functions) para o **Supabase (PostgreSQL 15, Supabase Auth, Row Level Security e Procedures PL/pgSQL com `SECURITY DEFINER`)**, eliminando gargalos de cotas e limitações de concorrência.
* **Arquitetura Multi-Evento Operacional:** O sistema opera com múltiplos eventos isolados, permitindo que cada evento possua seus próprios projetos, critérios avaliativos, configurações, rodadas de votação e telões, sem mistura de dados em cache.
* **Matriz de Permissões RBAC (3 Níveis):** Implementado controle de acesso em três níveis hierárquicos: **Superadmin** (global), **Administrador** (por evento) e **Operador** (por evento).
* **Perguntas e Critérios Dinâmicos:** A votação e a apuração deixaram de depender de colunas fixas e adaptam-se dinamicamente às perguntas cadastradas no evento ativo.
* **Upload Direto de Mídia:** Banners de eventos e projetos podem ser enviados diretamente do computador com validação estrita (PNG, JPG, WEBP até 5 MB).
* **Humanização e Salvaguarda de Erros:** O sistema conta com utilitário centralizado ([`src/utils/errorHandler.ts`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/utils/errorHandler.ts)) que impede a exibição de jargões técnicos para os usuários e assegura logs técnicos estruturados para desenvolvedores.
* **Build e Tipagem:** O projeto compila com **0 erros de tipagem TypeScript** (`tsc --noEmit`) e gera builds de produção otimizados via Vite.

---

## 2. 🚀 Etapas do Desenvolvimento

---

### Etapa 1 — Gestão de Múltiplos Eventos
* **Objetivo:** Permitir que a plataforma administre diversos eventos independentes (ex: edições anuais, maratonas temáticas, divisões regionais), superando a limitação de evento único.
* **Funcionalidades Desenvolvidas:**
  * Tela "Meus Eventos" ([`src/pages/admin/AdminEventsPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/admin/AdminEventsPage.tsx)) com listagem de eventos em cards informativos.
  * Modal de cadastro e edição de eventos (nome, subtítulo, descrição, data e banner).
  * Seletor global de evento ativo no cabeçalho do painel administrativo ([`AdminEventContext.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/contexts/AdminEventContext.tsx)).
  * Isolamento lógico em todas as tabelas do banco de dados através da chave `event_id`.
* **Módulos Envolvidos:** `AdminEventsPage.tsx`, `AdminEventContext.tsx`, `eventService.ts`, `schema.sql`.
* **Testes Realizados:** Criação de múltiplos eventos em paralelo, alternância de contexto administrativo e validação de isolamento via script [`scripts/auditAll12Modules.mjs`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/scripts/auditAll12Modules.mjs).
* **Resultado Comprovado:** Eventos criados com persistência no PostgreSQL; alternância de evento no painel limpa o estado anterior e carrega os projetos e rodadas correspondentes sem vazamento.
* **Pendências:** Nenhuma no código frontend/serviço.

---

### Etapa 2 — Controle de Acesso, Usuários e Permissões (RBAC Multi-Evento)
* **Objetivo:** Estabelecer controle de acesso seguro e granular para gerenciar equipes organizadoras com diferentes níveis de responsabilidade.
* **Funcionalidades Desenvolvidas:**
  * Gestão de usuários administrativos ([`src/pages/admin/AdminUsersPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/admin/AdminUsersPage.tsx)).
  * Perfis de acesso:
    * `Superadmin`: Controle total, criação e exclusão de eventos, gestão de usuários.
    * `Administrador`: Gestão de projetos, critérios e configurações nos eventos vinculados.
    * `Operador`: Controle de palco (abrir/fechar votação, avançar projeto), acompanhamento ao vivo, sem permissão de edição estrutural.
  * Tabela de vínculos `public.event_admins` permitindo que um usuário possua papéis diferentes em eventos distintos.
  * Proteção de rotas com [`ProtectedRoute.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/components/auth/ProtectedRoute.tsx) e ocultação condicional no menu lateral ([`AdminSidebar.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/components/layout/AdminSidebar.tsx)).
* **Módulos Envolvidos:** `AdminUsersPage.tsx`, `adminUsersService.ts`, `AdminAuthContext.tsx`, `ProtectedRoute.tsx`, `etapa2_rbac_patch.sql`.
* **Testes Realizados:** Suíte [`scripts/testEtapa2RBACFull.mjs`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/scripts/testEtapa2RBACFull.mjs) com 16 testes homologados.
* **Resultado Comprovado:** Superadmin autenticado; bloqueio de operadores em páginas de gestão; permissão RLS impedindo inserção direta por usuários não autorizados.
* **Pendências:** Resolução da sobrecarga da procedure `admin_manage_profile` no PostgreSQL (detalhada na Seção 4).

---

### Etapa 3 — Perguntas e Critérios Personalizados por Evento
* **Objetivo:** Permitir que cada evento defina seus próprios critérios de avaliação (ex: Viabilidade Técnica, Inovação, Pitch, Impacto), superando a restrição de critérios fixos.
* **Funcionalidades Desenvolvidas:**
  * Tela de gerenciamento de perguntas ([`src/pages/admin/AdminQuestionsPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/admin/AdminQuestionsPage.tsx)).
  * Tabela `public.event_questions` com título, descrição, posição e pontuação mínima/máxima (1 a 5).
  * Formulário dinâmico de avaliação móvel ([`src/pages/public/EvaluationPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/public/EvaluationPage.tsx)) adaptando os campos aos critérios ativos.
  * Tabela de indicadores ([`src/components/results/ResultsTable.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/components/results/ResultsTable.tsx)) gerando colunas dinamicamente por critério.
* **Módulos Envolvidos:** `AdminQuestionsPage.tsx`, `questionService.ts`, `EvaluationPage.tsx`, `ResultsTable.tsx`, `etapa3_custom_questions.sql`.
* **Testes Realizados:** Inclusão de critérios distintos para eventos A e B, verificação de renderização dinâmica no frontend e isolamento no banco.
* **Resultado Comprovado:** Critérios persistidos e isolados por evento; preservação dos 3 critérios oficiais para o evento legado.
* **Pendências:** Homologação completa da persistência de respostas em `vote_answers` durante rodadas ativas.

---

### Etapa 4 — Configurações Independentes por Evento
* **Objetivo:** Prover parâmetros customizáveis por evento para duração de rodadas, peso da nota popular e visibilidade no telão.
* **Funcionalidades Desenvolvidas:**
  * Tela de configurações ([`src/pages/admin/AdminSettingsPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/admin/AdminSettingsPage.tsx)).
  * Tabela `public.event_settings` armazenando `popular_vote_weight`, `round_duration_seconds` e flags de exibição.
  * Serviço [`src/services/settingsService.ts`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/services/settingsService.ts).
  * Recálculo automático de resultados ao alterar o peso do voto popular.
* **Módulos Envolvidos:** `AdminSettingsPage.tsx`, `settingsService.ts`, `scoring.ts`, `etapa4_event_settings.sql`.
* **Testes Realizados:** Salvamento de parâmetros, recálculo matemático de notas e auditoria de colunas.
* **Resultado Comprovado:** Configurações isoladas e salvas com sucesso por evento.
* **Pendências:** Nenhuma.

---

### Etapa 5 — QR Code, Acesso Público e Homologação Integrada
* **Objetivo:** Prover acesso universal sem barreiras para a plateia via escaneamento de QR Code com resolução dinâmica de URL oficial.
* **Funcionalidades Desenvolvidas:**
  * Utilitário de URL ([`src/utils/url.ts`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/utils/url.ts)) gerando rotas canônicas por evento (`https://arena-voice-voto-popular.web.app/votar/:eventId`).
  * Tela e modal de QR Code com SVG de alto contraste (nível H de correção de erro).
  * Telão oficial 16:9 ([`src/pages/public/BigScreenPresentationPage.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/pages/public/BigScreenPresentationPage.tsx)) com suporte a Fullscreen e transições automáticas.
  * Sessões anônimas persistidas em `localStorage`, garantindo continuidade em caso de recarga (`F5`).
* **Módulos Envolvidos:** `BigScreenPresentationPage.tsx`, `BigScreenQRCodeView.tsx`, `PublicVotingPage.tsx`, `url.ts`.
* **Testes Realizados:** Resolução dinâmica de URLs, simulação de queda e recuperação de conexão, renderização em dispositivos móveis.
* **Resultado Comprovado:** URLs e QR Codes gerados corretamente por evento; layout responsivo aprovado em smartphones.
* **Pendências:** Refinamento estético das transições de tela no telão de palco.

---

### Etapas Posteriores — Exclusão Segura, Upload de Mídia e Humanização de Erros
* **Objetivo:** Eliminar falhas operacionais críticas, permitir upload de arquivos locais e remover jargões técnicos expostos aos usuários.
* **Funcionalidades Desenvolvidas:**
  * **Exclusão Segura de Eventos:** Checagem de histórico (`checkEventHistory`). Eventos com votos reais são protegidos contra exclusão física com opção de arquivamento; eventos sem histórico são excluídos com segurança e idempotência (`alreadyDeleted: true`).
  * **Upload Direto de Banners:** Componentes [`EventBannerUpload.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/components/admin/EventBannerUpload.tsx) e [`ProjectBannerUpload.tsx`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/components/admin/ProjectBannerUpload.tsx) enviando arquivos locais (Drag & Drop até 5 MB) para o Supabase Storage.
  * **Padronização Global de Mensagens ([`errorHandler.ts`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/utils/errorHandler.ts)):** Tradução de erros PostgREST/PostgreSQL (códigos 23505, 23503, 42501, PGRST116, falhas de rede e storage) para mensagens amigáveis em português, registrando detalhes técnicos sanitizados em `console.error`.
* **Módulos Envolvidos:** `AdminEventsPage.tsx`, `EventBannerUpload.tsx`, `ProjectBannerUpload.tsx`, `eventService.ts`, `errorHandler.ts`.
* **Testes Realizados:** Suítes [`testExclusionAndStandardMessages.mjs`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/scripts/testExclusionAndStandardMessages.mjs) e [`testEtapa3EventManagement.mjs`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/scripts/testEtapa3EventManagement.mjs).
* **Resultado Comprovado:** 100% de aprovação em todos os testes de exclusão, upload de mídia e humanização de mensagens.

---

## 3. 📊 Status das Funcionalidades

| Módulo / Funcionalidade | Status | Detalhamento Técnico |
| :--- | :--- | :--- |
| **Login Administrativo (`/`)** | **Concluído** | Rota raiz protegida com autenticação oficial Supabase e recuperação de senha. |
| **Gestão de Múltiplos Eventos** | **Concluído** | Criação, edição, listagem e alternância de contexto multi-evento homologadas. |
| **Exclusão Segura de Eventos** | **Concluído** | Bloqueio de exclusão em eventos com histórico e limpeza atômica em eventos rascunho. |
| **Upload de Banner de Eventos** | **Concluído** | Upload direto do computador (Drag & Drop até 5 MB) para o Supabase Storage. |
| **Cadastro e Gestão de Projetos** | **Concluído** | CRUD completo, reordenação e isolamento estrito por `event_id`. |
| **Upload de Banner de Projetos** | **Concluído** | Envio de arquivos de imagem diretamente pelo formulário de projeto. |
| **Gestão de Usuários (RBAC)** | **Concluído** | Superadmin, Admin e Operador com permissões validadas no frontend e na RLS. |
| **Critérios e Perguntas Personalizados** | **Concluído** | Cadastro por evento com renderização dinâmica nas telas de votação e resultados. |
| **Configurações por Evento** | **Concluído** | Peso do voto popular (0-100%) e tempo de rodada configuráveis com recálculo. |
| **Telão Oficial 16:9** | **Concluído** | Vistas de Boas-vindas, QR Code, Rodada ao Vivo e Pódio com Fullscreen. |
| **Resolução de QR Code por Evento** | **Concluído** | URL dinâmica gerada por evento sem domínios fictícios (`/votar/:eventId`). |
| **Humanização de Mensagens de Erro** | **Concluído** | Eliminação total de termos técnicos (RLS, PostgREST, SQL) em avisos ao usuário. |
| **Proteção de Votos Individuais (RLS)** | **Concluído** | Leitura direta de votos negada a usuários anônimos e operadores. |
| **Abertura de Rodadas (`open_round`)** | **Em ajuste** | Implementado no frontend e backend; requer remoção de sobrecarga ambígua no SQL. |
| **Encerramento de Rodadas (`close_round`)** | **Em ajuste** | Implementado no frontend e backend; requer remoção de sobrecarga ambígua no SQL. |
| **Avanço de Projetos (`prepare_next_round`)** | **Em ajuste** | Implementado no frontend e backend; requer remoção de sobrecarga ambígua no SQL. |
| **Votação Simultânea Multi-Evento** | **Implementado, aguardando validação** | Lógica de isolamento pronta; aguarda homologação com rodadas ativas. |
| **Consolidação em Tempo Real (`results`)** | **Implementado, aguardando validação** | Motor matemático pronto e testado em simulação; aguarda validação com votos ao vivo. |
| **Exportação de Relatórios (CSV/Excel/PDF)**| **Concluído** | Motores de exportação com UTF-8 BOM e formatação estruturada auditados. |

---

## 4. 🔍 Pendências e Melhorias Identificadas

### 4.1. Ambiguidade de Sobrecarga de Funções no PostgreSQL (CRÍTICA)
* **Situação Atual:** A auditoria técnica identificou a existência de assinaturas concorrentes obsoletas no catálogo do banco:
  * `public.has_event_access`: Assinatura antiga com 1 parâmetro (`text`) conflita com a nova de 2 parâmetros (`text, text DEFAULT 'operator'`), gerando o erro PostgreSQL `42725: function is not unique` quando chamada internamente por `open_round` e `close_round`.
  * `public.admin_manage_profile`: Assinatura de 6 parâmetros conflita com a de 7 parâmetros (`PGRST203`).
  * `public.submit_vote`: Assinatura de 6 parâmetros conflita com a de 7 parâmetros (`PGRST203`).
* **Solução Preparada:** Criado o script transacional [`supabase/fix_ambiguous_rpc_overloads.sql`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/supabase/fix_ambiguous_rpc_overloads.sql) que remove com precisão as três sobrecargas concorrentes antigas, mantendo intactas as funções canônicas completas e todos os dados.
* **Ação Necessária:** Executar o script no Supabase SQL Editor.

### 4.2. Refinamento de Transições no Telão
* **Situação Atual:** A alternância entre os modos automático, espera e pódio é funcional, mas pode receber animações mais suaves com Framer Motion para evitar trocas bruscas de tela sob iluminação de palco.
* **Status:** Em planejamento para o próximo ciclo de melhorias visuais.

### 4.3. Desacoplamento de Dependências Legadas
* **Situação Atual:** O arquivo `package.json` ainda lista `"firebase": "^11.0.2"`, embora a persistência e autenticação já operem 100% no Supabase (o Firebase é utilizado apenas como Hosting estático).
* **Status:** Desacoplamento seguro programado após a homologação completa da esteira de votação.

---

## 5. 🎯 Próximos Passos Priorizados

1. **Aplicação do Script SQL de Desambiguação:** Executar [`supabase/fix_ambiguous_rpc_overloads.sql`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/supabase/fix_ambiguous_rpc_overloads.sql) no Supabase Dashboard para liberar imediatamente a execução das procedures `open_round`, `close_round` e `submit_vote`.
2. **Re-execução da Suíte de Testes Ponta a Ponta:** Rodar novamente `node scripts/auditAll12Modules.mjs` para comprovar 100% de aprovação (19 de 19 testes) com rodadas e votos reais.
3. **Homologação Simultânea de Votação:** Validar o fluxo de votação ao vivo em dois eventos simultâneos utilizando celulares reais em redes 4G/5G distintas.
4. **Validação do Telão com Projetor Real:** Testar a projeção em proporção 16:9 em tela cheia, verificando legibilidade do QR Code e fluidez do contador atômico de votos.
5. **Limpeza de Pacotes Legados:** Remover a biblioteca `firebase` do `package.json` mantendo apenas a publicação estática via `firebase-tools`.
