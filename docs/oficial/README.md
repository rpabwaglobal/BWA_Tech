# BWA Tech

> Plataforma interna de gestão do trabalho da BWA: sprints, projetos e cards num kanban, prioridades da semana e do dia, chamados de suporte vindos de um portal externo, feedback pós-entrega por link público, score de valor, relatórios e rituais internos. A autorização é sempre por **permissão granular**, nunca por nome de cargo; em paralelo há uma segmentação por **setor** que hoje está desligada por flag.

|                                  |                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| **Tipo**                         | Sistema                                                                                  |
| **Status**                       | 🟢 Em produção                                                                            |
| **Responsável**                  | [preencher: dev responsável]                                                             |
| **Gerente**                      | [preencher: gerente de Tecnologia]                                                       |
| **Solicitante**                  | [preencher: quem pediu a solução]                                                        |
| **Setor solicitante**            | Tecnologia                                                                               |
| **Onde roda**                    | `https://tech.bwa.global` (Traefik + TLS)                                                |
| **Código**                       | `github.com/rpabwaglobal/BWA_Tech` — monorepo `backend/` (Django) + `frontend/` (React)  |
| **Banco / mídia**                | Postgres 16.6 (container `db`) + volume Docker `backend_media` (FileSystemStorage)       |
| **Automação**                    | Celery worker + beat (alertas de prazo, fechamento de sprint e de semana, feedbacks)     |
| **Permissão**                    | Catálogo próprio — `view_content` é o piso de leitura; ver *Como acessar*                |
| **Versão desta doc**             | escrita sobre a **v5.6.0**                                            |
| **Última atualização deste doc** | 2026-12-30 (tela Transformação Digital: funil próprio, fora das sprints, com passagem automática para os devs, indicadores e lembretes) |

---

## O que faz (resumo de 30 segundos)

O trabalho da BWA é organizado em **Sprint → Projeto → Card**, e o peso está nas pontas. A **sprint** é o ciclo e a autoridade de setor. O **card** é a unidade real: tem status, prazo, responsável, histórico e métricas de tempo. O **projeto**, no meio, é essencialmente uma pasta — `Project.status` existe no modelo e nada no produto o move.

Quem entra cai no **painel**, com o que está em desenvolvimento e quem está sem card. O quadro da sprint mostra **os projetos como colunas**; o quadro do projeto mostra **as etapas do kanban como colunas**, com cards arrastáveis. Quando uma sprint é finalizada, o trabalho pendente **segue para a sprint seguinte** no mesmo card e no mesmo projeto, e a sprint encerrada continua mostrando como terminou *(dez/2026, ainda não lançado)*.

Em volta desse núcleo há sete frentes com regras próprias: **Transformação Digital** (o funil contínuo da TD, da demanda ao ganho medido, fora das sprints), **Prioridades** (da semana e do dia, esta com um *Daily Mode* que conduz a reunião uma pessoa por vez), **Feedbacks** pós-entrega (link público anônimo, promovido automaticamente aos 30 dias), **Suporte** (os chamados nascem num portal externo; o BWA Tech só os recebe por proxy), **Geek Day**, **Score** e **Demandas/Sugestões**.

**Princípio central:** autorização é sempre `has_perm('accounts.<codename>')` — nunca `role == 'admin'`. Cargos são criados por supervisores e podem se chamar qualquer coisa; quem decide o acesso são as permissões que o cargo carrega.

**Público:** colaboradores da BWA, com o que cada um vê definido por permissão.

## O que NÃO faz (escopo negativo)

- **Não manda e-mail.** Nenhum. Verificado por varredura em todo o backend: não há `EMAIL_BACKEND`, `send_mail`, `smtplib` nem biblioteca de e-mail nas dependências. O motor de feedback é explícito sobre isso — *"sem e-mail, os 30 dias viraram o gatilho da etapa"* — e o link de feedback é montado para ser colado à mão no WhatsApp. O único e-mail que sai é o do `cron` da VPS, com a saída do backup.
- **Não cria chamado de suporte.** O proxy bloqueia a criação com HTTP 405 **antes de tocar a rede**: chamado nasce no portal externo, e o BWA Tech acompanha.
- Não guarda a situação de um card como coluna calculada — atraso e pendência são derivados na hora.
- Não é multi-empresa nem tem portal externo de cliente: é ferramenta interna, atrás de login.
- Não substitui o portal de chamados; depende dele para a tela de Suporte funcionar.
- No **frontend** há `vitest` cobrindo lógica pura (prazo em horas úteis, feriados, percentual no prazo, visibilidade de abas). **Nenhum componente ou tela é testado** (ver *Pontos de atenção*).

## Como acessar

- **Interface:** `https://tech.bwa.global`, login por e-mail e senha.
- **Piso de leitura:** `view_content`. Quem não a tem não enxerga sprint, projeto nem card — e, por decisão de produto, também não aparece em listas de "quem está sem card".
- **Cargos são dinâmicos.** São criados por admin ou supervisor e podem ter qualquer nome; as permissões vêm do cargo (`Cargo.permissoes_padrao`, resolvidas a cada `has_perm`) **somadas** às permissões individuais do usuário. Uma nunca sobrescreve a outra.
- **Setor é ortogonal à permissão:** *o cargo diz o QUE, o setor diz ONDE*. Hoje a segmentação está **desligada** (`SETOR_SCOPING_ENABLED` e `SETOR_WRITE_ENFORCEMENT_ENABLED` com padrão `false`), então todo o escopo por setor é *fail-open*.
- **Recuperação de conta:** por código de recuperação entregue no cadastro (formato `XXXX-XXXX-XXXX`), não por e-mail — coerente com a ausência de e-mail no sistema.

> ⚠️ **A flag de setor desligada esconde a gravidade de vários recortes.** Enquanto `SETOR_SCOPING_ENABLED` for `false`, as ~15 funções de escopo, as tabelas de compartilhamento e as travas de escrita são no-op. Ligá-la muda o comportamento de muitas telas de uma vez — e desperta um problema conhecido descrito em *Pontos de atenção*.

## Arquitetura resumida

```
Navegador (SPA React 19 + TypeScript + Vite + Tailwind v4)
   │   servido como estático pelo próprio backend
   ▼
Traefik (TLS, Host: tech.bwa.global)
   ▼
Daphne / ASGI ──► Django 5.2 + DRF + Channels          imagem única no GHCR
   ├── /api/…                REST (token com expiração)
   ├── /ws/…                 tempo real (kanban, notificações, suporte)
   ├── /media/…              arquivos, servidos por view própria com cache longo
   └── /api/portal-formularios/…  proxy para o portal externo de chamados
         │
         ├── Postgres 16.6        sprints, projetos, cards, tudo
         ├── Redis 7.4            broker do Celery + camada de canais
         ├── Celery worker+beat   alertas de prazo, fechamentos, feedbacks
         └── volume backend_media anexos, fotos e relatórios gerados
                                  (compartilhado com o worker — crítico)

Externos:
   Portal de chamados  https://api.bwa.global   ← disjuntor + timeouts curtos
                                                  (a ÚNICA integração externa)
```

Detalhe completo em [`02. Desenvolvimento/Arquitetura e Decisoes Tecnicas.md`](02.%20Desenvolvimento/Arquitetura%20e%20Decisoes%20Tecnicas.md).

## Integrações e dependências externas

| Serviço | Para quê | Se cair |
| --- | --- | --- |
| **Portal BWA (demandas de processos)** | A aba "Demandas de processos" lê e responde no Portal, com o usuário de serviço do Suporte | A aba não carrega e não se aceita nem recusa; o resto de Aprovações segue |
| **Portal de chamados** (`PORTAL_BASE_URL`) | Toda a tela de Suporte: lista, movimentação, anexos | Só o Suporte cai. O **disjuntor** abre depois de 3 falhas de rede seguidas e responde 503 na hora, sem segurar o servidor; passados 30 s manda uma sonda e **religa sozinho** quando o portal volta |
| **Postgres** | Persistência de tudo | O backend responde erro em tudo; `depends_on: service_healthy` impede subir sem ele |
| **Redis** | Broker do Celery e camada de canais | As tarefas agendadas param (alertas, fechamentos, feedbacks) e o tempo real silencia. O agendamento de fechamento de sprint vira só um aviso no log — há redes de segurança, ver o Runbook |
| **Volume `backend_media`** | Anexos, fotos de perfil, relatórios gerados | Se não estiver montado **no worker**, o download de relatório responde erro de arquivo inexistente |

**Feriados deixaram de ser integração.** Até a v2.8.0 havia uma segunda
dependência externa (feriadosapi.com) para os feriados municipais de Natal/RN.
Ela **nunca funcionou em produção**: a tabela de cache tinha zero linhas, a
chave nunca foi configurada e a sincronização só rodava por comando manual que
ninguém chamava — e o cálculo caía num fallback de oito datas fixas, sem erro
visível. Hoje os feriados nacionais são **calculados** (sem rede, sem chave) e
os estaduais, municipais e recessos são **cadastrados** na tela de
Configurações. Não há mais o que cair.

_Credenciais nunca ficam nesta documentação. Ver o alerta sobre o `.env` em Pontos de atenção._

## ⚠️ Pontos de atenção / pendências conhecidas

Em ordem de gravidade. O detalhamento de cada item está em [`01. Planejamento/PRD.md`](01.%20Planejamento/PRD.md) e no documento de arquitetura.

**Exigem decisão**

- 🔴 **O `.env` está versionado no git.** Ele aparece no `.gitignore`, mas a regra não vale para arquivo já rastreado. `SECRET_KEY`, senha do Postgres, senha do Redis e senha do portal vivem no histórico do repositório. Agrava: o deploy faz `git reset --hard origin/main` na VPS, então o `.env` de produção é **sobrescrito pelo do repositório a cada deploy**. Trocar as senhas não basta — os valores antigos permanecem no histórico.
- 🔴 **Balde `sem_setor` com vazamento dormente.** A premissa de que "`sem_setor` não é setor de ninguém" é falsa: a migração vinculou todo usuário existente a ele e todo cadastro novo entra nele. Hoje é inofensivo porque o escopo está desligado; **ao ligar `SETOR_SCOPING_ENABLED`, cada um desses usuários passaria a enxergar todo card de feedback da empresa** — e com ele a URL pública, que é a credencial inteira da rota anônima.
- 🟠 **Token do WebSocket vai na query string** (`?token=`), em todos os consumers, e **nenhum consumer valida a expiração** — um socket aberto continua válido com token vencido. Ambos estão registrados no próprio código.
- 🟠 **Arquivos de mídia são servidos sem autenticação** (`/media/profiles/`, `/media/card_anexos/`, `/media/suporte_resolucao/`). A proteção é o nome não-adivinhável, não controle de acesso.

**Autorização**

- **`permission_classes` numa `@action` substitui a lista da classe — não soma.** Cinco endpoints declaram só `view_metrics` e, com isso, deixam de aplicar o piso de leitura: `view_metrics` sozinha basta para eles.
- **`/api/suggestions/` é CRUD completo com apenas `IsAuthenticated`** — sem piso de leitura, sem escopo. Qualquer autenticado, inclusive um cadastro novo, lê e escreve sugestões de todo mundo.
- **Trocar a própria senha não revoga os tokens**, ao contrário do reset e da recuperação.
- **Sete permissões do catálogo não têm referência nenhuma no frontend** — são aplicadas só no backend, e a interface não esconde nada por elas.

**Dívidas técnicas**

- **Acoplamento por nome literal.** Há comparações `projeto.nome == 'Sugestões'` em signals e viewsets, apesar de existir `Project.is_system` criado justamente para eliminar isso. **Renomear o projeto no admin cala notificações em silêncio.**
- **Três regras de força de senha diferentes** no mesmo produto: o backend exige 8 caracteres, o cadastro do frontend exige 12, e a troca de senha valida só o comprimento mínimo.
- **O frontend só testa lógica pura** (`vitest`, 74 testes em `src/lib/`). Nenhum componente ou tela é testado: regressão de interface é verificada à mão.
- **`scripts/sincronizar-banco-dev.ps1` não está versionado** (está no `.gitignore`), mas o `.bat` que o chama afirma o contrário. Num clone novo, o atalho quebra na hora.
- **O mapeamento de arquitetura (`docs/01-…` a `docs/12-…`, fora desta pasta) está defasado** em vários pontos — ver as divergências listadas no PRD.

## Onde encontrar o resto

| Preciso de... | Vá para |
| --- | --- |
| Por que existe, escopo, regras de negócio, riscos | [`01. Planejamento/PRD.md`](01.%20Planejamento/PRD.md) |
| Checklist de aceite e roteiro de teste ponta a ponta | [`01. Planejamento/Criterios de Aceite.md`](01.%20Planejamento/Criterios%20de%20Aceite.md) |
| Arquitetura, modelo de dados, endpoints, decisões e por quês | [`02. Desenvolvimento/Arquitetura e Decisoes Tecnicas.md`](02.%20Desenvolvimento/Arquitetura%20e%20Decisoes%20Tecnicas.md) |
| Como operar, diagnosticar e consertar | [`03. Entrega e Operacao/Runbook.md`](03.%20Entrega%20e%20Operacao/Runbook.md) |
| Visão de negócio, para quem usa | [`03. Entrega e Operacao/Documento de Entrega.md`](03.%20Entrega%20e%20Operacao/Documento%20de%20Entrega.md) |
| O histórico de versões, uma por commit | `CHANGELOG.md` no próprio repositório |
