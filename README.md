# ARENA VOICE — VOTO POPULAR
> **Plataforma Web de Gestão de Eventos de Inovação e Votação Popular em Tempo Real**  
> *Identidade Oficial: ARENA Prata | VOICE Dourado | "Ideias que viram futuro"*

---

## 1. 📌 Apresentação

### 1.1. Nome do Projeto
**Arena Voice — Voto Popular**

### 1.2. Objetivo da Plataforma
O **Arena Voice — Voto Popular** é uma solução corporativa de alta performance, auditoria matemática e apresentação cênica desenvolvida para gerenciar competições de inovação, maratonas de ideias e *pitch competitions*. O sistema integra a experiência de votação da plateia presente (via smartphones), a operação de palco pela comissão julgadora e a projeção visual cinematográfica em telões 16:9 em tempo real.

### 1.3. Problema que Busca Resolver
Em eventos de inovação corporativos e acadêmicos tradicionais, o processo de avaliação popular enfrenta gargalos críticos:
* **Falta de engajamento do público:** Formulários em papel, links longos ou votações pós-evento dispersam a atenção e reduzem drasticamente a taxa de participação.
* **Complexidade de acesso:** Exigir que a plateia baixe aplicativos de lojas (Google Play/App Store) ou faça cadastros burocráticos inviabiliza a votação ao vivo.
* **Apuração lenta e vulnerável:** Contagens manuais ou planilhas descentralizadas atrasam o anúncio dos vencedores e impedem a auditoria transparente dos critérios.
* **Falta de dinamismo de palco:** O público não acompanha o ritmo das apresentações, a contagem de votos ou o encerramento do cronômetro oficial.

### 1.4. Visão Geral da Experiência
* **Para o Participante (Plateia/Mobile):** Ao apontar a câmera do celular para o QR Code projetado no telão, o participante acessa imediatamente a sala de votação do evento sem necessidade de instalar aplicativos ou realizar cadastros. Durante o pitch, a tela permanece em espera temática; assim que o apresentador libera a rodada, o formulário de avaliação surge instantaneamente, permitindo notas de 1 a 5 nos critérios configurados para a equipe no palco. Ao enviar o voto, o participante recebe confirmação com chave única que impede votos duplicados.
* **Para a Apresentação (Telão 16:9):** O telão opera em modo de alta visibilidade e fidelidade visual, exibindo a tela de boas-vindas com o mascote metálico oficial, o QR Code de alto contraste, a rodada ao vivo com banner do projeto, o cronômetro regressivo e a contagem atômica de votos em tempo real. Ao final, revela o pódio dos vencedores (1º Ouro, 2º Prata, 3º Bronze).
* **Para a Organização (Painel Administrativo):** Controle total de múltiplos eventos com isolamento estrito de dados, cadastro e reordenação de projetos, personalização de critérios/perguntas avaliativas, configurações de pesos da nota popular, controle de acesso refinado (Superadmin, Administrador e Operador) e exportação de relatórios para auditoria.

### 1.5. Principais Benefícios
* **Engajamento Imediato:** Acesso instantâneo via QR Code com autenticação anônima segura.
* **Auditoria Matemática:** Cálculo oficial automatizado com precisão de ponto flutuante, preservação de empates reais e consolidação agregada $O(1)$.
* **Multi-Evento:** Capacidade de gerenciar eventos independentes e concorrentes com projetos, critérios e telões isolados.
* **Sigilo e Conformidade:** Votos individuais protegidos por políticas RLS no banco de dados; administradores acessam apenas métricas agregadas.
* **Humanização de Comunicação:** Eliminação de jargões técnicos para os usuários finais com tratamento inteligente de falhas.

---

## 2. ⚡ Funcionalidades do Sistema

### 2.1. Gestão de Múltiplos Eventos
* **Meus Eventos (`/admin/eventos`):** Visão centralizada de todos os eventos cadastrados, exibindo status (`Rascunho`, `Em andamento`, `Finalizado`), data do evento e total de projetos vinculados.
* **Cadastro e Edição Completa:** Definição de nome, subtítulo, descrição, data e banner visual.
* **Upload Direto de Imagem de Banner:** Seleção de arquivo diretamente do computador via Drag & Drop ou seletor de arquivos, com validação estrita (PNG, JPG, WEBP até 5 MB) e envio ao bucket do Supabase Storage.
* **Ciclo de Vida do Evento:** Transição entre rascunho (`draft`), ativo (`active`) e finalizado/arquivado (`finished`).
* **Salvaguarda e Exclusão Segura:** Verificação em tempo real de histórico. Se o evento possuir votos ou rodadas computadas, a exclusão física é bloqueada e o sistema oferece arquivamento seguro; eventos sem histórico são removidos com cascata controlada.
* **Alternância Rápida de Contexto:** Seletor global no cabeçalho administrativo para troca rápida entre eventos sem mistura de dados em cache.

### 2.2. Gestão de Projetos Competidores (`/admin/projetos`)
* **Cadastro e Edição:** Inclusão de nome do projeto, categoria temática, descrição resumida e banners de apresentação.
* **Upload de Logotipo e Banner:** Envio de imagens diretamente do computador com prévia instantânea em 16:9.
* **Ordenação de Apresentação:** Definição da ordem numérica em que as equipes competidoras subirão ao palco.
* **Isolamento Estrito:** Projetos pertencem exclusivamente ao seu evento de origem e nunca vazam para outros eventos.
* **Ativação e Desativação:** Alternância rápida para habilitar ou ocultar equipes da esteira de avaliação.

### 2.3. Perguntas e Critérios Personalizados (`/admin/perguntas`)
* **Critérios por Evento:** Cada evento pode configurar seus próprios critérios avaliativos, com título, descrição orientativa, ordem de exibição e obrigatoriedade.
* **Escala Padrão:** Avaliação em notas inteiras de 1 a 5 estrelas.
* **Preservação de Critérios Oficiais:** Eventos legados preservam os 3 critérios oficiais (*Nível de Inovação*, *Impacto na Operação/Companhia* e *Salto de Desenvolvimento*).
* **Renderização Dinâmica:** As telas de votação do público e os relatórios de resultados adaptam-se dinamicamente às perguntas ativas do evento.

### 2.4. Configurações Independentes por Evento (`/admin/configuracoes`)
* **Peso do Voto Popular:** Ajuste dinâmico da contribuição do voto popular na nota global (padrão de 20%, configurável de 0 a 100%).
* **Duração da Rodada:** Configuração do tempo padrão do cronômetro regressivo de avaliação (ex: 60s, 90s, 120s).
* **Parâmetros de Exibição:** Controle de publicação de resultados parciais ou finais no telão.

### 2.5. Gestão de Usuários e Controle de Acesso (RBAC) (`/admin/usuarios`)
O sistema adota uma matriz de controle de acesso hierárquico em três níveis:
* **Superadmin (Acesso Global):**
  * Criação, edição e exclusão de eventos.
  * Cadastro de novos usuários administrativos e redefinição de senhas.
  * Vinculação de usuários aos eventos com atribuição de papéis específicos.
  * Acesso irrestrito a todos os módulos, relatórios e configurações.
* **Administrador (Acesso por Evento):**
  * Gestão completa de projetos, critérios de avaliação e configurações nos eventos aos quais foi expressamente vinculado.
  * Bloqueado de criar ou excluir eventos e de gerenciar usuários globais.
* **Operador (Acesso por Evento):**
  * Controle operacional de palco nos eventos vinculados: abertura de rodadas, encerramento de votação e avanço para o próximo projeto.
  * Acompanhamento ao vivo da apuração e telão oficial.
  * Modo somente leitura nos módulos de projetos, critérios e configurações (sem permissão de alteração ou exclusão).

### 2.6. Acesso Público e Experiência de Votação
* **Destino Oficial do QR Code (`/votar/:eventId`):** Direciona o participante para o evento correto com identificação de sessão anônima persistida localmente.
* **Sala de Espera Dinâmica (`/aguardando`):** Feedback visual com logo oficial enquanto a comissão organizadora não abre a avaliação do projeto.
* **Formulário de Avaliação (`/avaliar`):** Transição em tempo real na abertura da rodada. Exibe o banner do projeto ativo, categoria e seletores interativos de nota (1 a 5) para cada critério configurado.
* **Registro Atômico com Voto Único:** O voto é registrado de forma transacional no banco com chave de unicidade `${eventId}_${projectId}_${voterId}`, impedindo que o mesmo participante vote duas vezes no mesmo projeto.
* **Tela de Confirmação (`/confirmacao`):** Confirmação visual de agradecimento que persiste mesmo se o participante recarregar a página (`F5`).

### 2.7. Controle Operacional de Rodadas (`/admin/votacao`)
* **Seletor de Projeto:** Escolha da equipe que está no palco para avaliação.
* **Abertura de Rodada (`open_round`):** Aciona a procedure atômica no servidor, registra o início oficial, dispara o cronômetro regressivo e notifica instantaneamente os smartphones do público via WebSocket.
* **Encerramento de Rodada (`close_round`):** Bloqueia novas submissões imediatamente no servidor e congela a contagem oficial.
* **Avanço de Projeto (`prepare_next_round`):** Coloca a próxima equipe em estado de espera (`waiting`) sem liberar o formulário antecipadamente.

### 2.8. Telão Oficial de Palco em 16:9 (`/telao`, `/telao/:eventId`)
Interface cinematográfica sem barras de navegação ou interferências visuais, com suporte a modo tela cheia (*Fullscreen*):
* **Modo Boas-vindas:** Recepção da plateia com identidade cromada e slogan oficial.
* **Modo QR Code:** Código de barras bidimensional em alto contraste (SVG nível H) com instruções em 3 etapas para escaneamento à distância.
* **Modo Rodada ao Vivo:** Apresentação do banner do projeto em destaque, contador atômico de votos computados ao vivo, cronômetro regressivo oficial sincronizado com o servidor e mini QR Code lateral.
* **Modo Pódio e Ranking:** Revelação do resultado final em colunas 3D (1º Lugar Ouro, 2º Lugar Prata, 3º Lugar Bronze) com cálculo da pontuação oficial.

### 2.9. Dashboard de Resultados e Relatórios (`/admin/resultados`)
* **Cards de Desempenho:** Médias calculadas com precisão de uma casa decimal e percentuais de aprovação.
* **Gráficos Comparativos:** Gráfico de radar e barras comparando médias por critério e engajamento da plateia via Recharts.
* **Tabela Detalhada de Indicadores:** Colunas geradas dinamicamente com base nas perguntas cadastradas no evento.
* **Exportação Multiformato:** Motores nativos para exportação em CSV (delimitador ponto-e-vírgula com UTF-8 BOM para Excel brasileiro), Excel estruturado (SpreadsheetML) e Relatório Executivo em PDF.

### 2.10. Tratamento Seguro de Erros e Mensagens Humanizadas
* **Central de Erros ([`src/utils/errorHandler.ts`](file:///c:/Users/IZABELLAA/Documents/ARENA_VOICE_VOTO_POPULAR/src/utils/errorHandler.ts)):**
  * Nenhuma mensagem técnica (como referências a PostgreSQL, PostgREST, códigos PGRST, RLS, Storage ou JSON) é exibida aos usuários.
  * Falhas de rede, permissão, duplicidade ou validação são convertidas em frases cordiais e orientativas em português.
  * Logs detalhados com timestamp, operação, código original e contexto são gravados no `console.error` para suporte e diagnóstico dos desenvolvedores, com sanitização de credenciais e senhas.

---

## 3. 🏛️ Arquitetura e Tecnologias

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                       ARENA VOICE — VOTO POPULAR                            │
└─────────────────────────────────────────────────────────────────────────────┘
                                       │
     ┌─────────────────────────────────┼─────────────────────────────────┐
     ▼                                 ▼                                 ▼
┌─────────────────────────┐ ┌─────────────────────────┐ ┌─────────────────────────┐
│     PÚBLICO GERAL       │ │     TELÃO DE PALCO      │ │      ADMINISTRAÇÃO      │
│ (Smartphones / 4G / Wi) │ │  (/telao / 16:9 Full)   │ │ (/admin / Gestão Total) │
│ - Ingressa via QR Code  │ │ - Cronômetro oficial    │ │ - Superadmin / Admin    │
│ - Avalia critérios 1 a 5│ │ - Contagem atômica live │ │ - Operação de rodadas   │
│ - Sessão anônima segura │ │ - Pódio Ouro/Prata/Brz  │ │ - Relatórios e auditoria│
└────────────┬────────────┘ └────────────┬────────────┘ └────────────┬────────────┘
             │                           │                           │
             │ HTTPS / WebSocket         │ WebSocket Realtime        │ HTTPS / REST / Auth
             └───────────────────────────┼───────────────────────────┘
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                 SUPABASE BACKEND (PostgreSQL 15 / PostgREST)                │
├─────────────────────────────────────────────────────────────────────────────┤
│ • Supabase Auth: Autenticação anônima (público) e E-mail/Senha (equipe)     │
│ • Row Level Security (RLS): Sigilo de votos individuais e isolamento multi  │
│ • Procedures Atômicas (SECURITY DEFINER):                                   │
│     - submit_vote (validação estrita, unicidade de voto e incremento O(1))  │
│     - open_round / close_round / prepare_next_round (controle da rodada)    │
│     - get_admin_results / get_event_questions                              │
│ • Supabase Storage: Bucket 'project-banners' para imagens de eventos        │
│ • Supabase Realtime: Broadcast de eventos, rodadas e resultados consolidados│
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.1. Front-end
* **React 18 & TypeScript 5:** Interfaces reativas baseadas em componentes funcionais e tipagem estrita de contratos de dados.
* **Vite 6:** Ferramenta de build de alta velocidade com Hot Module Replacement (HMR).
* **Tailwind CSS:** Sistema de design responsivo com identidade cromática da marca (`arena-red`, `arena-blue`, `arena-gold`, `arena-black`, `arena-card`, `arena-border`).
* **Framer Motion:** Animações e transições de tela fluidas entre os modos de espera, votação e pódio.
* **Recharts:** Renderização de gráficos comparativos de desempenho e radar de critérios.
* **Lucide React:** Biblioteca consistente de ícones vetoriais.
* **qrcode.react:** Geração em tempo real do QR Code oficial em formato SVG de alto contraste.

### 3.2. Back-end & Persistência (Supabase / PostgreSQL)
* **PostgreSQL:** Banco de dados relacional oficial utilizado como fonte única da verdade para todas as entidades da plataforma.
* **Supabase Auth:** Gerenciamento de sessões com JWT; sessões anônimas para votantes da plateia e autenticação por e-mail/senha com controle de papéis para operadores.
* **Row Level Security (RLS):** Proteção aplicada diretamente no banco de dados. Votos individuais da tabela `votes` são inacessíveis por consultas de leitura de usuários anônimos e administradores comuns.
* **Procedures Atômicas PL/pgSQL (`SECURITY DEFINER`):** Executam regras de negócio críticas dentro de transações com caminhos de busca restritos (`SET search_path = public, pg_temp`).
* **Supabase Storage:** Armazenamento de mídia no bucket `project-banners`, com limites de tamanho e validação de extensão.
* **Supabase Realtime:** Sincronização via WebSockets dos canais das tabelas `events`, `rounds` e `results`.

### 3.3. Hospedagem & CDN
* **Firebase Hosting:** Distribuição global estática dos artefatos da pasta `dist/` com certificado SSL/HTTPS e CDN de baixa latência no domínio oficial `https://arena-voice-voto-popular.web.app`.

---

## 4. 📂 Estrutura do Projeto

```text
ARENA_VOICE_VOTO_POPULAR/
├── dist/                             # Build final otimizado gerado pelo Vite
├── public/
│   ├── assets/branding/              # Arquivos oficiais da identidade visual
│   │   ├── logo-completa.png         # Logo oficial com mascote e slogan
│   │   ├── logo-escrita.png          # Tipografia ARENA VOICE
│   │   ├── logo-escrita-slogan.png   # Tipografia com slogan institucional
│   │   ├── logo-escrita-transparente.png
│   │   ├── mascote-preto.png         # Mascote metálico para fundos claros
│   │   └── mascote-transparente.png  # Mascote metálico com transparência
│   ├── favicon.ico                   # Ícone do navegador
│   └── robots.txt                    # Diretrizes de indexação
├── src/
│   ├── assets/                       # Mídias locais auxiliares
│   ├── components/
│   │   ├── admin/                    # Componentes administrativos (modais, tabelas, uploads)
│   │   │   ├── EventBannerUpload.tsx # Upload de banners de eventos (Drag & Drop)
│   │   │   ├── ProjectBannerUpload.tsx # Upload de imagem de projetos
│   │   │   ├── ProjectForm.tsx       # Formulário de cadastro de equipes
│   │   │   ├── ApprovalGauge.tsx     # Termômetro visual de aprovação
│   │   │   └── RoundTimer.tsx        # Cronômetro visual da rodada
│   │   ├── auth/
│   │   │   └── ProtectedRoute.tsx    # Guarda de rotas com validação RBAC
│   │   ├── branding/                 # Componentes reutilizáveis de logo e mascote
│   │   │   ├── ArenaLogo.tsx
│   │   │   └── ArenaMascot.tsx
│   │   ├── layout/                   # Layouts mestres estruturais
│   │   │   ├── AdminLayout.tsx       # Shell com barra lateral e cabeçalho administrativo
│   │   │   ├── AdminSidebar.tsx      # Navegação com restrições por papel
│   │   │   └── PublicLayout.tsx      # Shell para smartphones do público
│   │   ├── qrcode/                   # Exibição de QR Code de votação
│   │   ├── results/                  # Visualizações analíticas de resultados
│   │   │   ├── ResultsTable.tsx      # Tabela com colunas dinâmicas por critério
│   │   │   ├── CriteriaComparisonChart.tsx # Gráfico de radar comparativo
│   │   │   ├── ProjectResultCard.tsx # Cards de pontuação individual
│   │   │   └── ExportModal.tsx       # Modal de download em CSV/Excel/PDF
│   │   ├── telao/                    # Vistas modulares do telão 16:9
│   │   │   ├── BigScreenWelcomeView.tsx # Tela de recepção e boas-vindas
│   │   │   ├── BigScreenQRCodeView.tsx  # Tela de leitura de QR Code ampliado
│   │   │   └── BigScreenWaitingNextView.tsx # Tela de intervalo entre projetos
│   │   ├── ui/                       # Primitivos visuais (botões, banners, alertas)
│   │   └── voting/                   # Formulário de votação mobile (estrelas, notas)
│   ├── contexts/                     # Provedores de estado global React
│   │   ├── AdminAuthContext.tsx      # Sessão do operador e controle de perfil
│   │   ├── AdminEventContext.tsx     # Evento administrativo selecionado
│   │   ├── VotingContext.ts          # Definições de tipos do contexto de voto
│   │   └── VotingProvider.tsx        # Motor de conexão e submissão de votos
│   ├── hooks/                        # Custom hooks reutilizáveis (useVoting, useAdminAuth)
│   ├── pages/
│   │   ├── admin/                    # Telas operacionais e administrativas
│   │   │   ├── AdminLoginPage.tsx    # Rota raiz (/) de acesso administrativo
│   │   │   ├── AdminEventsPage.tsx   # Meus Eventos (/admin/eventos)
│   │   │   ├── AdminProjectsPage.tsx # Gestão de Projetos (/admin/projetos)
│   │   │   ├── AdminQuestionsPage.tsx # Gestão de Critérios (/admin/perguntas)
│   │   │   ├── AdminRoundPage.tsx    # Controle da Rodada (/admin/votacao)
│   │   │   ├── AdminResultsPage.tsx  # Dashboard de Resultados (/admin/resultados)
│   │   │   ├── AdminUsersPage.tsx    # Gestão de Usuários (/admin/usuarios)
│   │   │   └── AdminSettingsPage.tsx # Configurações do Evento (/admin/configuracoes)
│   │   └── public/                   # Telas para o público e palco
│   │       ├── PublicVotingPage.tsx  # Rota unificada de votação (/votar/:eventId)
│   │       ├── WaitingPage.tsx       # Sala de espera (/aguardando)
│   │       ├── EvaluationPage.tsx    # Formulário de notas (/avaliar)
│   │       ├── ConfirmationPage.tsx  # Confirmação de recebimento (/confirmacao)
│   │       └── BigScreenPresentationPage.tsx # Telão oficial 16:9 (/telao)
│   ├── routes/                       # Roteador universal com mapeamento SPA
│   │   └── index.tsx
│   ├── services/                     # Serviços de comunicação com o Supabase
│   │   ├── authService.ts            # Métodos de login, logout e sessão anônima
│   │   ├── eventService.ts           # CRUD de eventos, projetos e chamadas RPC
│   │   ├── adminUsersService.ts      # Gestão de perfis e vínculos no PostgreSQL
│   │   ├── questionService.ts        # Gestão de perguntas personalizadas
│   │   └── settingsService.ts        # Gestão de pesos e parâmetros por evento
│   ├── supabase/                     # Configuração oficial do Supabase
│   │   └── client.ts                 # Instância Singleton do cliente Supabase
│   ├── types/                        # Tipagens TypeScript (entidades do banco)
│   │   ├── supabase.ts               # Schema das tabelas relacionais
│   │   └── index.ts                  # Contratos de domínio e visualização
│   ├── utils/                        # Utilitários puros
│   │   ├── errorHandler.ts           # Humanização centralizada de mensagens de erro
│   │   ├── scoring.ts                # Regras matemáticas da nota oficial (20%)
│   │   ├── exportReports.ts          # Motores de exportação em CSV, Excel e PDF
│   │   ├── url.ts                    # Resolução dinâmica de URLs para o QR Code
│   │   └── approvalCalculator.ts     # Cálculo de termômetros e estatísticas
│   ├── App.tsx                       # Componente raiz envelopado em ErrorBoundary
│   ├── main.tsx                      # Ponto de entrada do React DOM
│   └── index.css                     # Configurações do Tailwind CSS e temas
├── scripts/                          # Suítes de validação automatizada e testes (.mjs)
│   ├── auditAll12Modules.mjs         # Auditoria ponta a ponta dos 12 módulos
│   ├── testExclusionAndStandardMessages.mjs # Teste de exclusão segura e mensagens
│   ├── testEtapa3EventManagement.mjs # Teste de ciclo de vida de eventos e upload
│   └── testEtapa2RBACFull.mjs        # Teste de usuários, permissões e isolamento
├── supabase/                         # Scripts e migrações do PostgreSQL
│   ├── schema.sql                    # Schema relacional base
│   ├── etapa2_rbac_patch.sql         # Políticas de controle de acesso multi-evento
│   ├── etapa3_custom_questions.sql   # Suporte a perguntas dinâmicas por evento
│   ├── etapa4_event_settings.sql     # Suporte a configurações independentes
│   └── fix_ambiguous_rpc_overloads.sql # Correção de sobrecargas ambíguas
├── firebase.json                     # Configuração de hospedagem no Firebase Hosting
├── .firebaserc                       # Vínculo com o projeto arena-voice-voto-popular
├── PROGRESSO.md                      # Diário de bordo detalhado de todas as etapas
└── README.md                         # Documentação oficial do projeto
```

---

## 5. 🗄️ Banco de Dados Relacional (PostgreSQL)

O banco de dados PostgreSQL estruturado no Supabase é composto pelas seguintes tabelas principais:

| Tabela | Responsabilidade | Relacionamentos / Restrições |
| :--- | :--- | :--- |
| **`public.events`** | Armazena os eventos de inovação cadastrados. | Chave primária `id`. Contém status (`draft`, `active`, `finished`), `current_round_id` e metadados de banner. |
| **`public.projects`** | Equipes e pitches competidores. | Chave estrangeira `event_id` referenciando `events(id)` com integridade referencial. |
| **`public.rounds`** | Sessões de votação de cada projeto. | Vinculada a `event_id` e `project_id`. Contém timestamps oficiais de abertura e encerramento. |
| **`public.votes`** | Registro individual dos votos computados. | `CONSTRAINT uq_votes_event_project_voter UNIQUE (event_id, project_id, voter_id)`. Protegida por RLS. |
| **`public.results`** | Totalização agregada $O(1)$ das avaliações. | Vinculada a `event_id` e `project_id`. Armazena somatórios, médias, percentuais e pontuação oficial. |
| **`public.admin_profiles`** | Perfis administrativos do sistema. | Vinculada a `auth.users(id)`. Define papéis globais (`superadmin`, `admin`, `operator`). |
| **`public.event_admins`** | Vínculos granulares entre usuários e eventos. | Chave composta `(event_id, user_id)` com coluna `role` (`admin` ou `operator`). |
| **`public.event_questions`** | Critérios e perguntas de avaliação configurados. | Vinculada a `event_id`. Define título, descrição, posição e pontuação mínima/máxima (1 a 5). |
| **`public.event_settings`** | Configurações específicas de cada evento. | Vinculada a `event_id`. Armazena peso do voto popular, duração do cronômetro e parâmetros visuais. |
| **`public.vote_answers`** | Respostas individuais de cada critério dinâmico. | Vinculada a `vote_id` e `question_id`. Protegida por RLS. |

### Separação e Isolamento de Dados entre Eventos
Todos os registros de projetos, rodadas, votos, critérios e resultados possuem a coluna `event_id` como chave de partição lógica. As consultas no frontend e as políticas de segurança no backend filtram estritamente pelo `event_id` ativo, garantindo que operações em um evento nunca interfiram em outro.

---

## 6. 🔄 Fluxo Completo de Utilização

1. **Acesso do Administrador:** O organizador acessa a aplicação na rota raiz (`/`), sendo direcionado para o Login Administrativo, onde se autentica com suas credenciais.
2. **Seleção ou Criação de Evento:** Na tela "Meus Eventos", o organizador visualiza os eventos existentes ou cria um novo evento, preenchendo os dados e enviando a imagem de banner.
3. **Configuração de Parâmetros:** Define o tempo de apresentação da rodada (em segundos) e o peso do voto popular na nota final (ex: 20%).
4. **Cadastro dos Projetos:** Cadastra as equipes competidoras, define as categorias, envia os logotipos/banners e organiza a ordem de apresentação de palco.
5. **Configuração dos Critérios:** Ajusta as perguntas de avaliação que a plateia deverá responder (ex: Inovação, Viabilidade, Impacto).
6. **Preparo do Telão e Acesso Público:** O telão de palco é aberto em `/telao/<id_evento>` em modo tela cheia (16:9), exibindo a mensagem de recepção e o QR Code oficial de leitura.
7. **Ingresso dos Participantes:** Os participantes presentes apontam seus celulares para o telão, entram na aplicação móvel e aguardam na sala temática.
8. **Liberação do Pitch:** Quando o apresentador anuncia a equipe no palco, o operador clica em **"Liberar Votação"** no painel administrativo.
9. **Transição Automática:** Os smartphones da plateia mudam instantaneamente para o formulário de notas, e o cronômetro do telão começa a contagem regressiva.
10. **Registro dos Votos:** O público atribui notas de 1 a 5 e envia o voto. O banco de dados registra transacionalmente a submissão, incrementa o somatório em tempo real e impede votos repetidos.
11. **Encerramento da Rodada:** O operador clica em **"Encerrar Avaliação"**. O formulário é bloqueado no servidor. O operador clica em **"Próximo Projeto"**, preparando o palco para a equipe seguinte.
12. **Consolidação e Divulgação:** O sistema calcula a classificação oficial ponderada com desempates matemáticos. O administrador clica em **"Divulgar Resultados"**, e o telão projeta o Pódio Oficial (Ouro, Prata e Bronze) na frente da plateia.

---

## 7. ⚙️ Instalação e Execução Local

### Pré-requisitos
* **Node.js:** Versão 18 ou superior.
* **npm:** Versão 9+ ou **pnpm**.

### 1. Clonar o Repositório e Instalar Dependências
```bash
git clone <url-do-repositorio>
cd ARENA_VOICE_VOTO_POPULAR
npm install
```

### 2. Configurar Variáveis de Ambiente
Crie um arquivo `.env` na raiz do projeto contendo as credenciais públicas do Supabase e o domínio oficial do aplicativo:

```env
# Conexão com o Supabase (Frontend)
VITE_SUPABASE_URL=https://<seu-projeto>.supabase.co
VITE_SUPABASE_ANON_KEY=<sua-chave-publica-anon>

# URL Pública Oficial utilizada na geração do QR Code
VITE_PUBLIC_APP_URL=https://arena-voice-voto-popular.web.app
```

### 3. Executar o Servidor de Desenvolvimento
```bash
npm run dev
```
Acesse a aplicação no navegador em `http://localhost:3000`.

### 4. Build de Produção
```bash
npm run build
```
O comando executa a checagem estrita de tipos TypeScript (`tsc`) e compila os artefatos otimizados para produção na pasta `dist/`.

### 5. Publicação no Firebase Hosting
```bash
npm run build && npx firebase deploy --only hosting
```
*(O parâmetro `--only hosting` garante que apenas os arquivos compilados da pasta `dist/` sejam publicados no CDN).*

---

## 8. 🧪 Suíte de Testes Automatizados

O repositório inclui suítes completas de testes automatizados escritas em Node.js com execução direta contra o banco de dados e contra as regras de negócio:

```bash
# 1. Auditoria completa de ponta a ponta dos 12 módulos:
node scripts/auditAll12Modules.mjs

# 2. Testes de exclusão segura de eventos e padronização de mensagens:
node scripts/testExclusionAndStandardMessages.mjs

# 3. Teste de ciclo de vida de eventos, upload de banners e persistência:
node scripts/testEtapa3EventManagement.mjs

# 4. Teste de usuários, permissões RBAC e isolamento multi-evento:
node scripts/testEtapa2RBACFull.mjs
```
