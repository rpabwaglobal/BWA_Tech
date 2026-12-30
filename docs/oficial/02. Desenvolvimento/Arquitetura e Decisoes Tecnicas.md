# Arquitetura e Decisões Técnicas — BWA Tech

> Escrito sobre a **v2.7.1**, lendo o código. Onde há
> decisão registrada em comentário no próprio repositório, ela é citada — este
> projeto documenta o porquê junto do código, e boa parte do que está aqui vem
> de lá.

---

## 1. Stack

| Camada | Escolha | Por que |
| --- | --- | --- |
| Backend | Django 5.2 + DRF | Admin pronto, ORM e o ecossistema de permissões que o produto usa a fundo |
| Servidor | **Daphne (ASGI)**, não WSGI | O produto tem WebSocket. `daphne` vem **antes** de `staticfiles` em `INSTALLED_APPS` justamente para que o `runserver` use o handler ASGI em desenvolvimento |
| Tempo real | Django Channels + Redis | Quadro, notificações e suporte atualizam sem recarregar |
| Tarefas | Celery worker + beat | Alertas de prazo, fechamentos por data, promoção de feedbacks, limpeza |
| Frontend | React 19 + TypeScript + Vite + Tailwind v4 | SPA servida como estático **pelo próprio backend** — mesma origem, sem CORS em produção |
| Banco | Postgres 16.6 | |
| Entrega | Imagem Docker única no GHCR, atrás do Traefik com TLS | |

## 2. Organização

```
BWA_Tech/
├── backend/
│   ├── config/            settings, urls, asgi, celery, views de raiz e mídia
│   └── apps/
│       ├── accounts/      identidade, cargos, setores, permissões, compartilhamento
│       ├── projects/      o núcleo: sprint, projeto, card, kanban, prioridades, score
│       ├── feedbacks/     motor de feedback pós-entrega
│       ├── formularios/   proxy do portal de chamados + disjuntor
│       ├── reports/       geração de relatórios
│       ├── geekday/       sorteio interno
│       ├── transformacao/ o funil da Transformação Digital
│       ├── suggestions/   sugestões
│       ├── teams/         times
│       └── timeline/      linha do tempo
├── frontend/src/
│   ├── pages/             uma por tela
│   ├── components/        compartilhados, incluindo ui/ (design system)
│   ├── context/           Auth, Theme, Sidebar, Notification
│   ├── hooks/             WebSocket do kanban, timeline recolhível, etc.
│   ├── services/          uma camada por recurso da API
│   └── index.css          tokens de cor e TODAS as animações
├── scripts/               PowerShell de operação e desenvolvimento
├── .bat/                  atalhos individuais (backend, frontend, worker, beat, banco)
└── docs/                  documentação técnica interna (ver "defasagem" no PRD)
```

**Só dois apps têm signals**: `projects` e `feedbacks`. Isso é intencional — efeito colateral implícito é caro de rastrear, e ficou concentrado onde o domínio realmente exige.

## 3. Roteamento do frontend

A árvore de rotas vive **inteiramente dentro de `App.tsx`**; não há arquivo declarativo. `routes.ts` só exporta os caminhos (em português) e um helper para marcar o item ativo do menu.

São três camadas, e a primeira é a que importa entender:

1. **Anônima, fora de tudo** — só o formulário público de feedback. Fora do `PublicRoute`, fora do `Layout`, sem sidebar e sem WebSocket. Quem responde não tem conta e não deve enxergar nada da plataforma.
2. **Pública** — entrar, cadastro, recuperar conta. Redireciona para o painel se já houver sessão.
3. **Privada** — tudo o mais, sob `PrivateRoute` + provedores de notificação e sidebar + `Layout`.

## 4. Modelo de dados

### A hierarquia, e onde está o peso

**Sprint → Projeto → Card.** O peso está nas pontas: a sprint é o ciclo e a autoridade de setor; o card é a unidade real de trabalho. O projeto, no meio, é praticamente uma pasta — `Project.status` existe no modelo e **nada no produto o move**; a medição registrada no próprio código mostra 106 de 106 projetos no estado inicial.

### Cargos e setores são dados, não código

`Role` tem **apenas dois valores**: `admin` e `visitante`. Todo o resto do organograma — supervisor, gerente, o que for — é **linha na tabela `Cargo`**, criada pela interface. Não existe `is_supervisor` nem `is_gerente` no model, e há comentário explícito dizendo que não devem existir.

A consequência é a regra que governa o produto inteiro: **autorização é sempre `has_perm('accounts.<codename>')`**, nunca comparação de nome de cargo. As permissões do cargo (`Cargo.permissoes_padrao`) são **fonte de autoridade**, resolvidas a cada verificação — editar a lista muda o acesso de todos os portadores na hora, sem copiar nada.

Duas exceções deliberadas, documentadas no código: a regra que impede visitante de escrever (compara com `'visitante'`) e o backend que concede tudo a `role='admin'`.

### `is_system` atravessa a virada de sprint

A replicação de projeto não copiava a flag, então cada virada criava uma cópia de "Sugestões", "Suporte" e "Descartados" como **projeto de trabalho comum**. Medido: marcado até a Sprint 6.26 e desmarcado da 7.26 em diante, **11 projetos** nessa situação com 5 cards.

Isso não era um detalhe do Score: **toda regra que depende de `is_system` falhava em silêncio** a partir da sprint 7. A action de recusar demanda já tinha um remendo local re-marcando a flag, com um comentário explicando que a replicação a perdia — o remendo era o sintoma.

Consertado nos dois caminhos de replicação de projeto, mais o comando `remarcar_projetos_de_sistema` para o que já estava gravado errado. Ele decide por **linhagem**, não por lista de nomes: só remarca quando existe, em outra sprint, um projeto de mesmo nome já marcado — ou seja, quando o próprio banco atesta. Uma lista de nomes cravada mentiria no dia em que alguém criasse um projeto de trabalho chamado "Suporte", e a documentação já pede para não renomear os sistêmicos por causa de regras assim.

### Etapas do kanban: global e por projeto, na mesma tabela

`KanbanStage` tem `projeto` nulo para etapas globais e preenchido para etapas de um projeto. A chave **não é unique** na coluna; em vez disso há **duas restrições parciais** — uma para as globais, outra para as do projeto. O motivo é específico do Postgres: `NULL ≠ NULL`, então uma unique comum sobre `(key, projeto)` não impediria duas globais com a mesma chave.

### Campos derivados: quando vira coluna e quando não

A regra do projeto é consistente: **o que muda com o tempo não é coluna.**

- **Atraso** é calculado a cada leitura. Guardado, estaria errado no dia seguinte. Auditado em 17/09/2026 sobre os 1.455 cards da base: nenhuma coluna guarda atraso, e não existe tabela de métricas agregadas — por isso trocar a regra corrige o passado inteiro sozinho, sem recálculo.
- **Situação de prioridade semanal** (concluída, atrasada) são métodos, não colunas — e por isso não dá para filtrar nem ordenar por elas no banco.
- **Já é coluna**, porque o instante importa e não se recalcula: `finalizado_em`, gravado por signal na conclusão, preenchido em 100% dos cards finalizados. É a referência para "o que foi entregue quando" — `updated_at` não serve, porque sobe a cada edição posterior.

### A regra de prazo: um módulo, dois lados, duas linguagens

**O prazo é escolhido em minutos; os instantes são gravados em segundos.** O
seletor da tela grava `YYYY-MM-DDTHH:mm` e completa os segundos com zero —
medido na base: **1.074 de 1.074** prazos terminam em segundo zero, e **0 de
902** conclusões terminam. Comparar os dois com `>` cru marcava como atrasado
quem entregou dentro do minuto combinado.

A regra vive em `backend/apps/projects/prazo.py`, espelhada em
`frontend/src/lib/prazoDoCard.ts`, e responde **duas perguntas diferentes sobre
o mesmo prazo**:

| Pergunta | Para | Backend |
| --- | --- | --- |
| Foi entregue atrasado? | card concluído | `entregue_atrasado`, `entregue_no_prazo`, `dias_de_atraso`, `q_entregue_atrasado` |
| O prazo já venceu? | card ainda aberto | `prazo_vencido`, `dias_vencidos`, `q_prazo_vencido` |

Os dois lados usam a mesma tolerância de um minuto. **Não usavam**: por uma
versão, a entrega teve tolerância e o card aberto não, e o resultado era
observável — às 18:30:30 a tela marcava "Fora do prazo" e a conclusão às
18:30:40 era gravada como no prazo. O mesmo card, no mesmo minuto, com dois
veredictos.

Cada lado tem versão em Python e versão em `Q` para o ORM, porque as telas
contam pelo banco e os relatórios filtram em memória. **É a duplicação mais
perigosa do módulo**, e é o que o teste `test_o_orm_concorda_com_o_python`
existe para travar: ele monta os casos de borda, pergunta aos dois e exige
conjuntos idênticos. A auditoria da base confirmou: diferença simétrica zero nos
1.455 cards, nos dois lados.

**O módulo não basta; alguém tem de chamá-lo.** A correção do lado aberto
trocou o filtro de `bottlenecks.py` e esqueceu a coluna de dias do mesmo
arquivo — a regra estava certa, os testes da regra passavam, e o relatório
mostrava um número apurado por subtração crua, divergindo do relatório irmão
corrigido no mesmo commit. Daí `apps/reports/tests_prazo_nos_geradores.py`, que
testa os geradores e não a regra. É a única cobertura que havia nessas linhas.

**Duas comparações respondiam a pergunta errada, não só sem tolerância.** O selo
do quadro da sprint, para card entregue, comparava o prazo com o fechamento da
sprint; medido na base, marcava 28 cards que não atrasaram e deixava sem selo os
100 que atrasaram — zero interseção com o número das Métricas. Vale como aviso:
ao unificar uma regra espalhada, conferir *qual pergunta* cada ponto respondia
importa mais que conferir o operador.

### Campos novos do card: lista atual × lista legada *(dez/2026, não lançado)*

Prioridade, Área e Tipo ganharam listas novas, mas **os cards antigos guardam valores que a lista nova não tem** (o PRD proíbe reclassificar sozinho). Por isso `models.py` mantém, para cada campo, os conjuntos `*_ATUAIS` (o que a API aceita escolher) e os legados (o que ainda pode estar gravado): a escolha só vale com valor atual, mas a leitura, os filtros e as cores seguem conhecendo os dois. `Solicitante` e `Contato` são 2 e 3 colunas no `Card` (`solicitante_id/nome`, `contato_id/nome/setor`): id **e nome** ficam no card porque o Portal é externo e o card tem de continuar legível se ele mudar. A regra de "quando exigir" mora em `projects/campos_novos.py` (card novo exige sempre; existente só em etapa de trabalho; projeto `is_system` é isento) e é chamada pelo `CardSerializer`.

### O log de mudanças do card é imutável *no banco* *(dez/2026, não lançado)*

`CardMudanca` (tabela `projects_cardmudanca`) recebe uma linha por campo alterado. Decisões, e o porquê:

- **Sem `ForeignKey` para card nem usuário.** Guarda `card_pk`/`card_nome` e `usuario_pk`/`usuario_nome`. Com FK, apagar o card apagaria o log (CASCADE) e apagar o usuário o alteraria (SET_NULL é um UPDATE), e as duas coisas contradizem "não pode ser apagado".
- **Imutável em três camadas**: a instância e o queryset levantam `LogImutavelError`; o `/admin` não tem permissão de escrita; e um **gatilho do Postgres** (`projects_cardmudanca_imutavel`, migração 0071) barra `UPDATE` e `DELETE` mesmo em SQL cru. `TRUNCATE` não é barrado, de propósito: é o que o teardown dos testes usa.
- **Captura dentro do `Card.save()`, que passou a ser atômico** (`transaction.atomic`). O `pre_save` tira a foto do estado anterior e o `post_save` grava as linhas; se a linha falhar, o card não é gravado — requisito do PRD ("mudança e linha de log gravadas juntas"). O receiver não tem `try/except` de propósito.
- **O que não passa pelo `save()` não gera linha.** `queryset.update()` não dispara signal. Foram cobertos `kanban_move_cards` e a desatribuição por conta desativada (`registrar_em_massa`); **não** foram: o fluxo de feedback, `consolidar_projetos_sprint_atual`, `sprint_merge_recover` e a mudança de setor em massa.
- **Cada coluna do `Card` está decidida** em `log_mudancas.CAMPOS` (auditado) ou `IGNORADOS` (com o motivo). Um teste de introspecção falha quando alguém acrescenta um campo ao modelo sem decidir.
- **Histórico**: a migração 0072 importou o `CardLog` antigo como "Histórico importado" (repetível: `origem_cardlog` é único). A Timeline **continua lendo o `CardLog`**, que continua sendo escrito.

### Datas travadas: a trava mora na API, e fica de fora o que não é gente editando *(dez/2026, não lançado)*

`CardSerializer._validar_datas_travadas` (regra em `mudanca_de_data.py`) recusa mudar uma das quatro datas já salvas. Decisões: a comparação é **por minuto**, porque o formulário só tem hora e minuto e reenviaria um valor "diferente" de um que o servidor gravou com segundos; `data_inicio` ao voltar para A Desenvolver é limpa pelo fluxo e não conta; projeto `is_system` é isento. **Não passam pelo serializer, e por isso não esbarram na trava:** a virada de sprint, a reabertura aprovada e a aprovação do pedido (gravam pelo ORM). A solicitação (`CardDueDateChangeRequest`, nome herdado de quando só cobria `data_fim`) ganhou `campo` (padrão `data_fim`, para as linhas antigas) e `review_reason`; as previstas são `DateField`, então o pedido guarda um instante e `valor_para_o_campo` o converte em dia ao aplicar. O pedido de quem tem `approve_due_date_requests` é aprovado dentro do próprio `perform_create` (log "Automático"); o selo "Mudança pendente" vem de `datas_pendentes` no card, com **uma consulta por serializer** (o quadro serializa mais de mil cards). Pedido e recusa gravam linha no log de mudanças por `mudanca_de_data.registrar_evento`, porque o card não muda nesses momentos e o `save()` não escreveria nada.

### Capacidade: calendário e abas, só leitura *(dez/2026, não lançado)*

`GET /api/capacidade/` (calendário) e `/backlog/`, `/cards-dos-devs/`, `/terceira-sprint/`, `/suporte/` (`views_capacidade.py`; a conta de dias, intervalos e linhas está em `capacidade.py`, sem banco). Decisões: os filtros recortam o que o calendário **desenha**, mas o "Livre em" olha todos os cards abertos do dev, porque é quando ele termina de fato; devs vêm de `ids_que_executam_o_trabalho()` (permissão, nunca nome de cargo); "3ª sprint" usa o histórico de sprints do card (`>= 2` passagens + a atual); o chamado de Suporte guarda o responsável como **texto**, então o filtro por dev compara o nome. As listas das abas cortam em 500 itens.

### Encaixe de card: simular e gravar com a mesma conta *(dez/2026, não lançado)*

`POST /api/capacidade/encaixe/` simula (não grava) e `POST /api/cards/encaixar/` grava; as duas chamam `views_capacidade.calcular_encaixe`, que usa `encaixe.py` (conta pura). O servidor **refaz a conta ao confirmar** e ignora datas e status do corpo: o navegador mostra, o servidor decide. A gravação é uma transação (`atomic`): cria o card pelo `CardSerializer` (mesmas regras do Criar Card) e só então empurra os outros. Os empurrados são salvos pelo `save()` com `_log_acao=ENCAIXE` e `aprovado_por='Automático'`, sem passar pelo serializer, porque a trava de datas (RF2) vale para quem edita, não para o encaixe. Cada participante ganha uma linha-marca (`campo='encaixe'`, `valor_novo='criado'|'empurrado'`) que o indicador de Encaixes conta. A duração vem de `data_fim` (dias úteis, com feriados do banco) ou de `duracao` quando o painel já a conhece (arrastar). O empurrão só mexe nos campos de data de onde o calendário tirou o intervalo (`capacidade.campos_do_intervalo`), para o card continuar ocupando o mesmo tipo de data.

### Indicadores das Métricas no servidor *(dez/2026, não lançado)*

`GET /api/cards/indicadores/` (`indicadores.py`, permissão `view_metrics`) reaproveita `tabela_de_cards.filtrar` para os filtros e calcula tudo sobre o mesmo conjunto de cards. O prazo de 2 dias úteis lê a **primeira linha do log** do campo, não o valor atual do campo: o valor diz quando está preenchido hoje, só o log diz quando foi preenchido. Card anterior ao log não pode ser provado e é contado à parte. A evolução por sprint usa a sprint atual do card (o histórico de sprints não entra).

### Tela de cards: filtrar e ordenar no servidor, com lista fechada *(dez/2026, não lançado)*

`GET /api/cards/tabela/` (regra em `tabela_de_cards.py`) é uma `@action` do `CardViewSet`, então herda o `get_queryset()` e o recorte de setor, e **não esconde** o card de projeto arquivado só quando ele aparece no filtro de projeto (mesma regra da listagem). Valor inválido em filtro é ignorado, e `ordem` só aceita as colunas da lista `ORDENAVEIS`: `ordem` vem do cliente e não pode virar `order_by` livre. Datas vazias vão para o fim nos dois sentidos. A página é de 50 e o teto do servidor é 200 (`config/paginacao.py`), então **a exportação percorre as páginas** no navegador; com 1,7 mil cards são 9 chamadas. Solicitante e Contato filtram pelo **nome gravado no card**, e não pelo id do Portal, para não depender dele. O recorte por setor não é testado em `tests_tabela_de_cards`: as flags de escopo estão desligadas no ambiente de teste.

### O log do projeto *(dez/2026, não lançado)*

`ProjetoLog` (migração 0084), uma linha por fato: criação, edição de um campo do cadastro, arquivamento, desarquivamento, card criado e troca de Dono ou Segundo dono. Como o log do card, guarda número e **nome** do projeto e de quem agiu, sem `ForeignKey`, e a instância recusa `save` de linha existente e `delete`. **Diferenças em relação ao do card, e o limite que isso deixa:** a imutabilidade é só em Python (sem gatilho no Postgres), então `UPDATE` em SQL cru passa; e a captura é **escrita à mão** nos pontos que o usuário percebe (`log_projeto.registrar`, chamado em `ProjectViewSet` e em `CardViewSet.perform_create`), não por signal, porque a virada de sprint e a junção de cadastros mexem no projeto sem serem "edição". Consequência: **card criado por caminho que não passa por `CardViewSet` (virada, fluxo de feedback, suporte) não entra no log**, e `bulk_archive` registra por projeto efetivamente arquivado. Rota: `GET /api/projects/<id>/log/`, com o recorte de setor do `get_object()`; devolve até 500 linhas.

### Transformação Digital: um card comum mais uma ficha *(v5.6.0)*

A iniciativa é um `Card` (timeline, anexos, contato, prioridade e tela Cards vêm de graça) com uma `Iniciativa` 1:1 no app `transformacao`, onde ficam os campos de negócio. Pendências, respostas do checklist e vínculos com cards dos devs são tabelas próprias.

- **`Project.fluxo`** (migração `projects/0086`) marca o projeto da TD. É por ele, e nunca pelo nome, que o resto do sistema o reconhece.
- **As etapas são `Card.status` com prefixo `td_`.** Status é comparado como texto em métricas, relatórios e feedback; uma etapa chamada `em_desenvolvimento` entraria nas contas dos devs. `inviabilizado` é a exceção, por ter o mesmo sentido nos dois lados.
- **O projeto mora numa sprint sistêmica**, porque projeto exige sprint. As leituras por sprint, a virada e o painel não a consideram.
- **`regras.avaliar` é o único lugar que decide** se um card muda de etapa. A tela mostra o que ele responde, e `servicos.mover` pergunta a ele antes de gravar. O movimento trava a linha da configuração antes de contar as vagas da descoberta, senão dois pedidos simultâneos passariam do limite.
- **A API comum de cards recusa escrita em card da TD** (`_recusar_se_for_da_td`), até para admin: por ela o card pularia as exigências. Anexos continuam na rota comum, com a permissão da TD.
- **`passagem.py` é a ponte com os devs.** A demanda é um card comum em "Sugestões", ligado por `Passagem` (uma `aguardando` por iniciativa, garantida por constraint). Aceita, ela mesma vira o primeiro card dos devs. A fila de demandas em si mora em `projects/demandas.py`, e vale para as que não são da TD.
- **O avanço automático é um `post_save` do `Card`** (`transformacao/signals.py`), no mesmo momento da mudança. `sincronizar` relê a condição inteira, em vez de reagir ao evento. Quem usa `.update()` no status de card **tem de chamar `passagem.ao_mudar_status`**, como faz `_move_project_cards_status`.
- **Roda num savepoint e engole a própria falha** (com log): defeito na TD não pode impedir o dev de mover um card.
- **Ordem das travas:** sempre o card da TD antes da demanda, no aceite, na recusa e ao recolher. Trocar a ordem num deles abre um deadlock.
- **`EtapaPercorrida`** guarda cada permanência numa etapa, com no máximo uma aberta por card. É dela que sai o tempo por etapa: a timeline é texto e não serve de conta. Quem mudar a etapa fora de `servicos.mudar_etapa` tem de chamar `entrar_na_etapa`.
- **Os lembretes são uma tarefa do beat** (`apps/transformacao/tasks.py`, todo dia às 8h05). A repetição é barrada por índice único em `Lembrete` (card + chave), e a chave leva o fato que gerou o aviso: rodar duas vezes não duplica. Os prazos ficam em `regras.PRAZOS`, e a tela os recebe pela configuração.
- **Os indicadores são calculados na tela** (`src/lib/visaoGeral.ts`), sobre a mesma lista que o quadro já baixou. Não há rota de resumo, então número e lista não têm como divergir.
- No frontend, cada campo do card grava sozinho e as gravações saem **uma por vez**: cada resposta traz o card inteiro, e duas em paralelo poderiam chegar trocadas.

## 5. API

33 permissões no catálogo (30 até a v2.10.1, mais `edit_prazo_solicitante`, `view_card_log` e, na v5.6.0, `manage_transformacao_digital`), e o piso de leitura é `view_content`. As rotas seguem o padrão DRF (ViewSet + `@action`), com as classes de permissão declaradas por viewset.

**Uma armadilha do DRF que o código tropeça em cinco lugares:** `permission_classes` numa `@action` **substitui** a lista da classe, não soma. Cinco endpoints declaram apenas `view_metrics` e, com isso, deixam de aplicar o piso de leitura — `view_metrics` sozinha basta para eles. Está listado nas dívidas.

### Dois endpoints com o mesmo nome e formatos diferentes

`/cards/priorities_view/` devolve **um array cru**. `/weekly-priorities/priorities_view/` devolve **um objeto** com a semana e os dados dentro. Trocar um pelo outro quebra a tela **sem erro de tipo**, porque o cliente tipa a resposta como `any`. É uma armadilha real, e está registrada.

### Card único entre sprints *(dez/2026, não lançado)*

`Card.sprint` é a resposta para "em que sprint está este card": **nenhuma leitura chega à sprint pelo projeto**, porque o projeto é um só e avança de sprint. `tests_sprint_do_card` varre o código e falha se uma leitura voltar pelo caminho antigo. `Card.save()` e `Project.save()` mantêm a coluna; quem usar `queryset.update()` em projeto ou sprint precisa gravá-la junto.

`CardSprintHistorico` guarda uma linha por card e por sprint fechada (estado, responsável, datas e projeto). A virada grava as linhas **antes** de mover (ligação `virada`). Os cards que seguiram são entregues às telas e relatórios como instâncias **só de leitura** montadas a partir dessas linhas (`apps/projects/historico_sprint.py`): `save()` nelas levanta erro, porque gravaria o card de volta na sprint velha.

**A virada leva o mesmo cadastro de projeto adiante** (`Project.seguir_para`): `Project.sprint` passa a dizer só onde o projeto está agora. `Project.sprint` é onde o trabalho novo nasce: a sprint aberta mais antiga em que o projeto está. Um card pode nascer em outra sprint do projeto (`na_sprint`, usado pela tela da sprint planejada). "Criar" um projeto com o nome de um que já existe no setor traz o mesmo cadastro.

**Os cadastros antigos foram juntados** pela migração `0083` (`apps/projects/juntar_projetos.py`): mesmo setor e mesmo nome viram um, que herda cards, etapas, empréstimos, notificações e registros por sprint. **Não tem volta** senão restaurando o backup. Na cópia da produção de 14/12/2026 eram 231 linhas, que viraram 44, sem diferença nas contagens e listas das 16 sprints.

**Arquivamento no passado é o da sprint**, não o de hoje: toda contagem histórica filtra por `cards_fora_do_arquivo()`; quadro, prioridades e painel olham o estado atual.

**Sprint emprestada a outro setor alcança os cards dela**, e não os que o mesmo projeto tem em outras sprints (`_q_herdados`). "Que projetos são desta sprint" se pergunta a `ProjetoSprint.projetos_de`, nunca a `Project.sprint` (há um teste-guarda), e a sprint encerrada apresenta o projeto com a sprint e a descrição de então (`apresentar_na_sprint`). Na API, o projeto traz `sprints` (todas por onde passou), e o `projeto_detail` de um card mostra a sprint **do card**, que é o que decide se ele está em sprint encerrada.

Apagar uma sprint apaga os cards dela; o projeto volta para a sprint anterior em que existiu, e só é apagado junto se ela era a única.

`ProjetoSprint` registra em quais sprints cada linha de projeto existiu, com a descrição e o arquivamento de cada uma: é o que se perderia ao juntar os cadastros. Enquanto a sprint está aberta vale o próprio projeto; ao ser finalizada, o registro é tirado uma última vez e não muda mais. Na sprint aberta ele pode ficar atrás depois de um `queryset.update()` (arquivamento em massa), o que o encerramento corrige. As migrações `0079` e `0080` criam a tabela e registram o que já existia; a `0082` muda só o comportamento de exclusão.

A lista `GET /api/cards/?projeto=<id>` só inclui esses retratos com `incluir_passagens=1`: quem lista cards para trabalhar neles não pode receber um retrato como se fosse o card. Eles vêm com `seguiu_para` e `projeto_atual`.

Com `incluir_passagens=1` a lista é o quadro de UM projeto, e vale: **sem `?sprint=`**, cada card sai uma vez, na última versão. As cópias da era anterior à virada por movimento (linha própria por sprint, ligada à versão atual só por `CardSprintHistorico.card_origem_pk`) são excluídas, e o card que mudou de projeto sai com o retrato mais recente dele ali. **Com `?sprint=<id>`**, o filtro vale para as linhas vivas e para os retratos, e a cópia antiga fica: naquela sprint ela É a versão final. Sem `incluir_passagens` nada disso se aplica, e a listagem de trabalho (Meus Afazeres, quadros) enxerga todas as linhas. O front busca a primeira página e as demais em paralelo.

### Rotas novas *(dez/2026, não lançadas)*

- `GET /api/portal/solicitantes/` e `GET /api/portal/contatos/?q=&limite=&deslocamento=` — as listas do Portal para os campos Solicitante e Contato (ver §8). Contato é paginado por `deslocamento` (20 por vez), e a busca é feita localmente, sem acento e por todas as palavras digitadas.
- `GET /api/cards/<id>/log-mudancas/` — o log do card, paginado, só leitura, exige `view_card_log`. Como `permission_classes` numa `@action` **substitui** a lista, ela repete `IsAuthenticated` e `PodeVerConteudo`; `get_object()` aplica o recorte de setor.
- `POST /api/projects/<id>/kanban-config/remove/` (com `move_to_key`) e `.../move-cards/` passaram a exigir `motivo_inviabilizacao` quando o destino é Inviabilizado.
- `GET /api/cards/<id>/historico-sprints/` — as sprints por onde o card passou e como terminou em cada uma; o recorte de setor é o do card.
- `GET /api/projects/donos/` e `PATCH /api/projects/<id>/definir-donos/` (exige `manage_donos_projeto`).
- `GET /api/users/` passou a informar `executa_o_trabalho` (participa e não supervisiona as prioridades).
- `PATCH /api/cards/<id>/` aceita `motivo_inviabilizacao` (só escrita; não é coluna do card) e o exige ao mudar o status para Inviabilizado.
- `GET /api/projects/?resumo=true&sprint=<id>` passou a aceitar `page_size=200` pelo cliente: o modal "Criar card" busca só as sprints e, depois, só os projetos da sprint escolhida (antes baixava os 195 projetos, ~10 idas ao servidor).

### Rotas da Transformação Digital *(v5.6.0)*

Sob `/api/td/`. Leitura com `view_content`; escrita com `manage_transformacao_digital`.

- `configuracao/`, `checklist-itens/` e `checklist-itens/<id>/` — limite da descoberta, sistemas e checklist. A configuração também traz etapas, exigências e opções: a tela não tem cópia delas.
- `iniciativas/` e `iniciativas/<id>/` — lista, criação e edição de campos. Não há paginação: o quadro mostra o funil inteiro.
- `iniciativas/<id>/mover/` — **409** com a avaliação quando falta algo; **200 com `confirmar` e `conferencia`** antes de passar para os devs (repita com `confirmado: true`); `direto: true` envia da triagem aos devs; **200 com a iniciativa** quando moveu.
- `iniciativas/<id>/bloqueio/`, `pendencias/`, `checklist/` e `vinculos/`.
- `iniciativas/<id>/correcao/` — abre um Bug vinculado, só em Homologação.
- `GET /api/td/origem/?cards=1,2` — de que card da TD vêm estes cards, com os dados de negócio. Card sem origem fica fora da resposta.
- `POST /api/cards/<id>/aceitar/` — `{sprint, cards: [{nome, projeto, responsavel}]}`, para qualquer demanda; exige `manage_projects`. O antigo aceite por `PATCH` ainda funciona em demanda comum, e responde **403** na da TD.
- `POST /api/cards/<id>/recusar/` — aceita `motivo`, obrigatório na demanda da TD.
- `GET /api/cards/tabela/` aceita filtros `td_*` e devolve `td` em cada linha (`null` fora da TD).

### Cache HTTP no pacote da sprint

O endpoint que monta a tela da sprint responde com `Cache-Control: private, max-age=30`, alinhado de propósito com o cache da aplicação no cliente. **Os dois são caches diferentes**, e confundi-los custou um bug: limpar o cache da aplicação não impede o navegador de servir a resposta antiga. Depois de uma mutação, o cliente manda `Cache-Control: no-cache` no pedido para forçar revalidação.

### Listagens enxutas para o atalho "Criar card" (v2.9.1)

O atalho "Criar card" (Painel e tela da sprint) baixava **todas** as sprints e **todos** os projetos, página a página e com o serializer completo — 10 requisições e cerca de 4 s na base de produção — para filtrar no navegador. Hoje são duas requisições, de cerca de 65 ms no total, por dois parâmetros opcionais:

- `GET /sprints/?abertas=true` devolve só as sprints não finalizadas e com fechamento no futuro — a mesma regra de `_sprint_efetivamente_fechada`. Sem o parâmetro, nada muda.
- `GET /projects/?resumo=true&sprint=<id>` (só na listagem) usa o `ProjectResumoSerializer` (`id`, `nome`, `sprint`), sem as contagens, só com projetos não arquivados e **com o mesmo escopo** (`scope_projects`) da listagem completa — enxugar a resposta não pode abrir projeto que a pessoa não veria.

Coberto por `apps/projects/tests_criar_card_rapido.py` (quatro testes, quebrados de propósito para confirmar que caem).

### Demandas de processos: o mesmo caminho do Suporte

`formularios/portal_demandas.py` chama `/api/demandas-processos/tecnologia/demandas/` no Portal com o JWT do usuário de serviço, o mesmo cache de token e o mesmo disjuntor do Suporte. Não há tabela local nem chave nova. **Não passa pelo proxy genérico** (`/api/portal-formularios/`), que atende qualquer autenticado: as rotas próprias exigem `accounts.manage_projects`.

O aceite não tem rota própria: o `POST` de card aceita `demanda_processos`, cria o card numa transação e grava o aceite no Portal; se o Portal recusar ou não responder, a transação é desfeita. O aviso de demanda nova vem de uma tarefa do Celery Beat (a cada 1 minuto), que avisa uma vez por código.

`Card.demanda_processos` guarda a demanda de origem. Quando o status ou a data final prevista mudam, `formularios/signals.py` envia os dois ao Portal depois do commit; a falha não impede salvar o card. A mesma tarefa do Beat reenvia os cards vinculados abertos (e os alterados no último dia), o que cobre o Portal fora do ar e atualizações em lote, que não disparam sinais.

## 6. Autenticação e autorização

- **Token com expiração** no REST.
- **No WebSocket, o token vai na query string** e **nenhum consumer valida a expiração** — só existência e conta ativa. Um socket aberto sobrevive ao vencimento do token. Ambos os pontos estão registrados no próprio código como achados de auditoria.
- **Setor é ortogonal à permissão**: o cargo diz o QUE, o setor diz ONDE. As duas flags que governam isso (visibilidade e escrita) são **separadas de propósito**: ligá-las juntas transformaria um erro de classificação em "não consigo mais trabalhar" no meio do expediente.
- **`POST` não passa por `get_object()`**, então a trava de escrita por setor nunca roda na criação. Por isso todo ponto que cria algo dentro de um pai chama a verificação explicitamente.

## 7. Mídia: servida por view própria

`/media/<path>` é atendido por uma view do projeto, e não pelo mecanismo de desenvolvimento do Django, porque precisa valer também em produção. Ela faz:

- **Cache longo e imutável** (um ano) com `ETag` e resposta 304 — arquivos têm nome não-adivinhável e não mudam.
- **Uma lista do que é público** e uma do que é bloqueado. Fotos de perfil são públicas **porque `<img src>` não manda cabeçalho de autorização** — sem isso, nenhum avatar carregaria.
- **404 no lugar de 403** para o que existe e não pode ser visto: o nome dos relatórios gerados é previsível, e um 403 já confirmaria que aquele relatório existe.

## 8. Resiliência: o disjuntor do portal

É a decisão de arquitetura mais cara do produto, e nasceu de um incidente real.

**O problema:** cada pedido à tela de Suporte esperava até 90 segundos por um portal que não respondia. Com o portal fora, as instâncias do servidor ficavam todas presas nessa espera, e **o site inteiro parava de responder** — home, kanban e login, tudo. O sintoma na ponta foi um 404 geral.

**A solução, em três partes:**

1. **Timeouts curtos e separados** — conectar e ler têm limites distintos, ambos na casa de segundos.
2. **Disjuntor em memória, por processo**: três falhas **de rede** seguidas abrem o circuito por 30 segundos, e nesse período os pedidos respondem na hora, sem tocar a rede. Passada a janela, **uma** sonda testa o portal.
3. **Erro HTTP não conta como falha.** Um 400 ou 404 prova que há alguém do outro lado; só falha de rede conta. E qualquer resposta HTTP fecha o circuito.

**Religa sozinho** quando o portal volta, sem ninguém reiniciar nada — há teste cobrindo exatamente isso.

**O limite de login do Portal v6 é outra família de falha (v2.10.1).** Desde 19/11/2026 o portal responde 429 a mais de 10 logins por minuto do mesmo e-mail. O BWA Tech entra com uma conta de serviço, e o 429 não é queda (não alimenta o disjuntor) nem senha errada: é esperar. Antes, cada pedido da tela de Suporte tentava logar de novo depois do 429 e cada tentativa contava para o limite, então o bloqueio se realimentava. Agora o 429 abre uma espera (o `Retry-After`, ou 60 s, no máximo 5 min) em que `login_on_portal_cached()` recusa sem ir à rede, e o proxy responde 503 com motivo `portal_login_limitado`. O JWT, que vale 1 dia no portal, fica em cache até 5 min antes do `exp` (teto de 1 h), em vez de 4 min fixos. A espera e o cache são **por processo**, como o disjuntor — com um único daphne em produção, é uma só. Guardado por `test_429_suspende_o_login_sem_ir_a_rede`, que conta as idas à rede.

### As listas do Portal para o formulário do card *(dez/2026, não lançado)*

Solicitante (31 setores, ~3 s) e Contato (632 colaboradores em 4 páginas de 200, ~8 s, medidos em 10/12/2026) vêm do mesmo Portal, e o formulário não pode esperar 8 s nem ficar sem lista quando o Portal cai. A consulta passa por **três camadas**, em `formularios/portal_catalogo.py`: memória por 1 hora → cópia no banco (`PortalSnapshot`) se tiver menos de 90 min → o Portal → e, se o Portal falhar, a **cópia velha**, com o aviso `desatualizado` e a data. Sem nenhuma cópia (instalação nova), o formulário recebe 503. Uma tarefa horária (`formularios.atualizar_catalogo_portal`) mantém a cópia recente, então ninguém espera o Portal na tela. Do colaborador só se guarda `id`, nome e setor — **sem CPF, nascimento ou e-mail** (há um teste para isso). O login usa o mesmo token em cache do Suporte e respeita o disjuntor.

## 9. Frontend: as decisões que se repetem

### O tema escuro é a classe `.dark`, não o Windows

O Tailwind 4 liga `dark:` à preferência do sistema operacional por padrão, e o app troca de tema por classe. Sem o `@custom-variant dark` do `src/index.css`, os arquivos que usam `dark:` (33 em dez/2026) seguiam o Windows, e o app claro numa máquina escura misturava as duas paletas. **Não remova essa linha** *(v5.6.0)*.

### Animações são um sistema, não avulsas

Todas vivem em `index.css`, como classes CSS puras — **não há utilitário `animate-*` próprio do Tailwind**. Escrever `animate-fade-in` não produz nada.

Três armadilhas documentadas no próprio CSS, e todas custaram um bug antes de virarem comentário:

- **Animação vence estilo inline na cascata.** Nunca aplicar classe que anime `transform` no nó que uma biblioteca posiciona por transform — por isso a animação de entrada mora num invólucro, e não no card.
- **`fill-mode: both` é o que faz a cascata existir** — sem ele, o elemento fica visível durante o atraso e todos piscam juntos. E, pelo mesmo motivo, **o estado final continua valendo depois** da animação: declarar `opacity` num nó animado é inútil, porque a animação ganha.
- **Elemento `fixed` dentro de um nó com `transform` não é `fixed`.** A animação de entrada de página cria um containing block, e painéis flutuantes passam a se posicionar contra o invólucro. A saída em uso é portal para o `body`.

### Modal entra e sai animado, e por que isso exigiu mexer no componente

O `Dialog` fazia `if (!open) return null`: aparecia e sumia no mesmo quadro. Animar a entrada seria trivial; a **saída** não, porque nó desmontado não anima, e desmontar no mesmo quadro em que a classe de saída entraria faz a animação nunca rodar.

Então `open` passou a ser *o que quem chama quer* e um estado interno *o que está na tela*: ao fechar, o modal continua montado com a classe de saída e só então desmonta. Vale para **todos** os modais da aplicação, porque o componente é um só.

As quatro armadilhas, todas tratadas (as mesmas que `useTimelineRecolhivel` já documentava):

1. O nó precisa continuar montado durante a saída.
2. `animationend` **borbulha** — qualquer filho animado dispararia o handler e desmontaria o modal no meio da abertura. Daí conferir `target === currentTarget`.
3. A animação de **entrada** dispara o mesmo evento, então o handler só age quando está saindo.
4. **Sem animação não existe `animationend`.** Quem pede menos movimento desmonta direto, em JS. Sem isso o modal ficaria preso aberto para sempre.

Há ainda um limite de 400 ms como rede: se a animação não rodar por qualquer outro motivo (aba em segundo plano, CSS que não carregou), o modal desmonta de todo jeito. Painel travado incomoda; modal travado impede de usar o sistema.

### Altura de uma tela

Telas que rolam por dentro (quadros, colunas) usam o mesmo idioma: `h-[calc(100vh-64px-64px)]` — o desconto é o cabeçalho mais o respiro vertical do conteúdo. O px dentro da classe vira rem no build (ver *Escala*), então o desconto acompanha o cabeçalho em qualquer monitor; num `style` inline, escreva direto em rem. Sete telas usam isso hoje (a última, o quadro da Transformação Digital); foi preferido a uma abstração nova justamente por já existir.

**E não é preferência de estilo: `flex-1 min-h-0` NÃO funciona aqui.** O `Layout` usa `min-h-screen`, que é um *mínimo* — a cadeia cresce com o conteúdo, então `flex-1` nunca ganha um teto e a página rola em vez do quadro. Somando, `TelaComCarregamento` põe a `className` num div interno, atrás de um `pagina-entra relative` sem flex, o que quebra a cadeia de novo. A altura cravada é o que independe dos dois. A tela de Score foi a última a descobrir isso, tentando o caminho do flex primeiro.

### Escala: a tela encolhe junto em monitores menores

A interface foi desenhada num monitor de 2560px de largura. Até a v2.8.2 os tamanhos eram fixos (rem do Tailwind sobre a raiz de 16px, mais cerca de 3.500 classes arbitrárias em px, como `p-[16px]` e `text-[11px]`), então um monitor de 1600px mostrava tudo proporcionalmente maior, "como se estivesse em zoom".

Desde a v2.8.4, o `font-size` do `html` segue uma reta entre dois monitores de referência (bloco "ESCALA GLOBAL" em `frontend/src/index.css`): **16px de 2560px para cima** — o desenho, sem mudança nenhuma — e **13,6px (85%) em 1600px**, com transição gradual entre os dois (1920px dá 14,4px, 90%). Abaixo de 1600 (notebook de 1366px) fica nos 13,6px. O 85% está numa variável só, `--escala-fator-1600`; a reta se recalcula a partir dela.

A v2.8.3 encolhia na proporção pura da largura (1600/2560 = 62,5%, raiz de 10px) e ficou pequeno demais. O 85% saiu de um teste do usuário com o zoom do navegador no monitor de 1600x900 — é ponto de partida ajustável, não medida exata. Conferido na tela em 2560x1440 (raiz de 16px, idêntico ao original) e em 1600x900 (raiz de 13,6px, botões, campos, fonte e espaçamento em 85%). Para o px escrito no código escalar junto, um plugin PostCSS local (`px-para-rem`, em `frontend/postcss.config.js`) converte em rem, no build, o px do CSS de `src/`. Ele roda depois do Tailwind, então pega as classes arbitrárias sem que nenhum componente precise mudar.

- **Por que não `zoom` nem `transform: scale` na raiz.** `zoom` mistura dois sistemas de pixel: o arrastar do kanban moveria o card numa velocidade diferente da do ponteiro, e tooltips e popovers posicionados por `getBoundingClientRect` sairiam do lugar. `transform` na raiz transforma todo `fixed` em `absolute`. Mudar o rem não mexe em coordenada nenhuma.
- **Piso no valor de 1600:** abaixo disso a tela não encolhe mais; continuar a reta deixaria o texto miúdo no notebook.
- **Teto de 16px:** acima de 2560px nada cresce. Num ultrawide, escalar pela largura estouraria a altura.
- **O que o plugin não converte:** valores de até 1px (bordas), CSS de `node_modules` (o JS dessas bibliotecas espera px), breakpoints (`@media` mede a tela real), `@property`, `url()`, `content`, a barra de rolagem e a própria regra da raiz.
- **O que fica em px porque está em JS:** `style={{...}}` e números passados a bibliotecas. O mais visível são os gráficos do Recharts nas Métricas (fonte dos eixos de 11/12px, eixo Y de 248px, linhas de 48px), o heatmap das Métricas e o recuo de subtarefas em Minhas Tarefas. Em 1600 eles ficam cerca de 18% maiores, em proporção, que o resto da tela. Px novo em `style` deve ser escrito em rem.
- **As larguras de referência são em px CSS**, e supõem a escala do Windows em 100% nos dois monitores. Com 125%, um QHD vira 2048px CSS e cai dentro da reta.
- **Sem o plugin, só a fonte encolhe.** Mudança no `postcss.config.js` só vale depois de reiniciar o Vite — foi exatamente o que confundiu o primeiro teste.

Não verificado na tela: arrastar do kanban, popovers e gráficos das Métricas sob a escala reduzida.

### O seletor de cards do Score: paginado, e filtrado no servidor

Era uma resposta única com todos os cards. Funcionou enquanto o seletor recusava card concluído e sprint encerrada; quando esses recortes caíram, a lista foi de **190 para 1515 cards** e a resposta para **~1 MB** — que o navegador engole, mas o modal desenha um preview por card, e 1515 previews travam a abertura.

**Paginar obrigou a filtrar no servidor.** Paginando e filtrando em memória, a busca enxergaria apenas a página carregada: o nome de um card da página 20 não acharia nada, e o resultado pareceria "esse card não existe" — pior que a lentidão que a paginação veio resolver. Por isso `q`, `responsavel` e `sprint` são parâmetros do endpoint.

Três armadilhas, todas encontradas medindo e não lendo:

- **As OPÇÕES dos filtros não podem sair da página.** O dropdown de responsável era montado varrendo os cards em mãos. Paginando, ofereceria só os das páginas buscadas — e um nome que falta num filtro não parece defeito, parece que a pessoa não tem card. Daí um endpoint próprio (`pickable-filters`), com dois `values_list` distintos e nenhum card trazido.
- **`.distinct()` com a ordenação do model não basta.** `Card.Meta.ordering` tem três colunas, o Django as põe no `SELECT`, e o DISTINCT passa a distinguir por elas: o endpoint devolvia 1515 "sprints distintas" e 1351 "responsáveis distintos". O `.order_by()` vazio antes do `values_list` conserta.
- **A ordenação precisa de desempate.** A replicação de sprint **copia o `created_at`** do original, então cards empatam; ordenar só por `-created_at` faria o banco decidir o desempate a cada consulta, e um card apareceria duas vezes ou nenhuma na rolagem. Ordena por `-created_at, -id`.

No cliente, a busca espera 300 ms e um contador de pedido em voo descarta resposta de filtro que já mudou. A rolagem dispara a 240 px do fim — o mesmo limiar da tabela principal daquela tela.

### `VerCardModal`: o card em leitura, compartilhado

Nasceu como 221 linhas dentro de `Priorities.tsx`. Virou componente quando o Score precisou do mesmo modal — duplicar um formulário desse tamanho é o padrão que este projeto já paga caro: painéis que divergem sem ninguém ter decidido isso, porque ninguém abre os dois lado a lado para notar.

Todo campo é `disabled`, e isso é a função dele: mostrar o card no contexto de outra tela, onde editar não faz sentido e salvar sem querer faria estrago. Quem quer editar vai para o quadro do projeto, e o botão do rodapé leva **até o card**, não até a página — a rota `/projeto/:id/card/:cardId` já existia e o `ProjectDetails` já a tratava na entrada; antes o botão só navegava para o projeto e deixava a pessoa procurando.

Ele **não recebe a lista de usuários**: o responsável é mostrado a partir do que o próprio card carrega. Um `UserSelect` desabilitado obrigaria toda tela que use o modal a buscar a lista inteira para exibir um nome que já estava em mãos.

### O SLA do Suporte: uma régua só, e nem fim de semana nem feriado

O SLA é de **24 horas úteis** entre a abertura do chamado e a conclusão. Úteis
significa **sem sábado, sem domingo e sem feriado** — não significa horário
comercial: um chamado aberto às 23h consome a madrugada.

**Existiam duas contas, e elas discordavam.** A tela de Suporte descontava o fim
de semana (`add24BusinessHours`, em `lib/businessHours.ts`); a tabela de
métricas media horas de relógio cru. Um chamado aberto sexta 16h e resolvido
segunda 10h saía **"no prazo"** numa tela e **"66 horas, atrasado"** na outra. O
mesmo chamado, dois veredictos — a mesma doença do prazo dos cards.

O conserto foi **estrutural, não convencional**: o veredicto da tabela passou a
sair da mesma função que o selo da tela usa. Não há duas definições que possam
derivar — há uma, usada em dois lugares.

Sobra uma segunda função, `businessHoursBetween`, só para o NÚMERO exibido;
senão a linha diria "66h — no prazo" e ninguém entenderia. Ela é consistente com
a primeira por construção (uma empurra o prazo em dias inteiros, o que preserva
o horário; a outra desconta os milissegundos de fim de semana), e há teste
fixando que as duas dão sempre o mesmo veredicto.

**Feriado entra desde a v2.8.0**, e o sistema deixou de ter duas noções de tempo
útil. Até ali o tempo de desenvolvimento dos cards contava dias úteis *com*
feriados e o SLA contava horas úteis *sem* — um chamado aberto na véspera de um
feriado prolongado nascia atrasado. Hoje os dois perguntam ao mesmo lugar.

Medido sobre os 300 chamados mais recentes que o portal devolve (ele limita em
300): **2 mudaram de "fora do prazo" para "no prazo"**, ambos abertos na sexta
09/10 e entregues na terça 13/10 — a segunda 12/10 era Nossa Senhora Aparecida.
A taxa de pontualidade subiu de 91,3% para 92,0%.

### Feriados: metade calculada, metade cadastrada

Havia **três** respostas para "este dia é feriado?", e o SLA não usava nenhuma:
uma no frontend (`dateUtils.ts`, privada ao módulo, só os cards alcançavam), uma
no backend lendo uma tabela de cache, e uma API externa.

**A API externa nunca funcionou em produção.** Medido em 19/10/2026: a tabela
`CachedHoliday` tinha **zero linhas**, `FERIADOS_API_KEY` não estava definida e o
sync só rodava por comando manual que ninguém chamava. O cálculo caía num
fallback de oito datas fixas — sem Carnaval, sem Sexta-feira Santa, sem Corpus
Christi — e **nunca deu erro**. As três listas também esqueciam o 20 de
novembro, feriado nacional desde 2024.

Hoje a resposta é uma só, espelhada nos dois lados (`apps/projects/feriados.py` e
`frontend/src/lib/feriados.ts`), com a divisão explicada no PRD: nacionais
**calculados**, o resto **cadastrado** em `Feriado`, exposto por
`GET /api/feriados/` e administrado por `/api/feriados-cadastrados/` com a
permissão `manage_feriados`.

**O frontend não espera a resposta do servidor.** Os nacionais ele calcula
sozinho; a lista cadastrada chega depois. Sem ela o SLA desconta os nacionais,
com ela desconta tudo. A alternativa — bloquear até a requisição voltar — já
produziu neste projeto um card que aparecia vazio sem explicação.

**O que foi removido:** `holiday_sync.py`, o comando `sync_feriados_natal`, a
tabela `CachedHoliday` e a variável `FERIADOS_API_KEY`. Deixar um segundo lugar
de onde feriados "poderiam" vir foi o que produziu o cache vazio sem ninguém
notar.

O projeto aberto **feriados.dev foi avaliado e descartado como fonte**: é
self-hosted (Node e Postgres próprios), a base é inconsistente entre anos — o
feriado municipal de 21/11 aparece no arquivo de 2027 e não no de 2026 — e não
há dados de 2028. Serviu como *referência*: foi dele que saiu a pista do 21/11,
conferida fora dele antes de entrar.

### Chamado conta no mês em que foi RESOLVIDO

O recorte de período das métricas de suporte e do relatório executivo usa a data
de **conclusão**, nunca a de abertura nem a de última atualização.

**Três defeitos** levavam ao mesmo sintoma — o número do mês não fechava com o
que a equipe entregou:

- **Na tela de métricas**, o filtro usava `data_abertura`. Escolher "setembro"
  mostrava chamados ABERTOS em setembro, inclusive os resolvidos em outubro.
- **No relatório Executivo** e **no de Métricas Globais**, o filtro usava
  `ChamadoSuporte.data_atualizacao` — que é `auto_now`, reescrito em QUALQUER
  save.

**Mas nos dois relatórios o efeito disso não era mês errado: era zero.** Medido
contra a base, `support_resolved` devolve 0 em qualquer mês, e devolve 0 até sem
filtro de período nenhum. **Os chamados não moram neste banco**: vivem no portal
externo (`api.bwa.global`) e chegam por proxy — o frontend os busca por
`formulariosApi`, não pela API local, e a tabela `ChamadoSuporte` tem zero linhas.
Só a linha do tempo é gravada aqui.

Ou seja: a consulta dos relatórios ficou **correta** e continua lendo uma tabela
vazia. O KPI segue em zero, e isso virou uma decisão em aberto — contar pela
timeline (que sabe a resposta: 119 chamados concluídos em setembro de 2026, por
exemplo), buscar no portal, ou tirar o campo enquanto não houver fonte confiável.
Um zero silencioso é pior que um campo ausente.

O terceiro só apareceu ao procurar o que mais tinha quebrado: os dois geradores
tinham a consulta escrita separadamente, cada um com um comentário dizendo que
deviam ficar "em sincronia". **Consertar só um teria feito os dois darem números
diferentes para o mesmo mês** — pior que o erro original, porque dois números
divergentes destroem a confiança nos dois.

A regra virou um módulo, `apps/reports/suporte.py`, pelo mesmo motivo de
`periodo.py` e de `prazo.py` existirem: não há duas consultas que possam
divergir, há uma usada em dois lugares.

A fonte confiável é a **timeline local** (`ChamadoSuporteTimeline`, evento
`etapa_alterada`), que só ganha registro quando alguém move o card de verdade no
quadro. A tela de métricas já havia chegado a essa conclusão; os relatórios
ficaram para trás.

**Nem todo card do Suporte quer a data de conclusão**, e é por isso que a função
`ticketDate` recebe a escolha em vez de impor uma: "Abertura de tickets por dia"
e os gráficos de perfil de demanda são legitimamente sobre abertura; "Responsável
pela solução" e a tabela de SLA são sobre resolução. Cada card diz no rótulo qual
data usa — a falta disso foi o que gerou a dúvida.

**Chamado resolvido sem evento de etapa registrado fica fora de todo cálculo**:
sem data de conclusão ele não pertence a mês nenhum, e entrar com a data errada é
pior que não entrar. A tela mostra a contagem desses casos num aviso, para eles
não sumirem em silêncio — a diferença entre omitir e esconder. **Medido: dos 549
chamados com histórico local, 549 têm data de conclusão.** Nenhum fica de fora
hoje; o aviso existe para o dia em que algum ficar.

**O mapa de conclusões chega numa segunda requisição**, depois de a tela já ter
renderizado — e isso virou um problema no momento em que o período passou a
depender dele: os dois cards de resolução ficavam legitimamente vazios até ele
chegar, e "vazio" é indistinguível de "não houve nada no mês". Pior, se a
requisição falhasse, um deles ficava vazio **para sempre, sem explicação**.
Foi uma regressão introduzida pelo próprio conserto e encontrada na análise de
impacto depois. Os dois cards distinguem três estados: carregando, erro e vazio
de verdade.

## 10. Testes

- **Backend**: 33 arquivos, ~13.400 linhas. Cobre bem permissões, escopo por setor, replicação de sprint, feedbacks, o disjuntor do portal e os períodos de relatório.
- **Banco de teste isolado por execução**, senão execuções paralelas se derrubam.
- **`TransactionTestCase` limpa o seed** das migrações com `TRUNCATE`; com `--keepdb`, o banco fica queimado e o erro aparece numa suíte diferente da que o causou.
- **Frontend: só lógica pura é testada** (`vitest`, 74 testes em `src/lib/`, `npm test`). Nenhum componente ou tela tem teste: toda verificação de interface é manual.

Um padrão de teste que vale citar, porque é o que pega a próxima regressão em vez da anterior: o teste da virada de sprint **compara o modelo inteiro e todas as relações do card, por introspecção, antes e depois**, e falha se a virada mudar qualquer coisa além do projeto e da sprint. Foi a lição da época em que a virada copiava o card e os links se perderam.

### O frontend passou a ter teste

Era zero. Ganhou `vitest` e a primeira suíte, em `src/lib/businessHours.test.ts`,
rodando com `npm test`.

**É só para lógica pura**, e o motivo é específico: foi exatamente onde duas
definições de SLA derivaram sem ninguém notar. Componente e interface continuam
sem cobertura — isso segue na lista de dívidas, e não se deve ler a existência do
runner como se o frontend estivesse testado.

## 11. Decisões e por quês (resumo)

| Decisão | Por quê |
| --- | --- |
| Daphne em vez de Gunicorn | WebSocket |
| Frontend servido pelo backend | Mesma origem, sem CORS em produção |
| Cargo é dado, não código | O organograma muda sem deploy |
| Autorização por permissão, nunca por nome de cargo | Cargo novo não quebra regra |
| Duas flags separadas para o escopo de setor | Ligar visibilidade e escrita juntas trava o expediente |
| Atraso derivado, conclusão gravada | Um muda com o tempo, o outro é um instante |
| A regra de prazo mora num módulo só, espelhado no frontend | A comparação estava escrita em onze lugares; consertar um faria as telas discordarem entre si, que é pior que o erro |
| Disjuntor no portal | Uma tela externa não pode derrubar o produto |
| Mídia por view própria | Cache, 304, e 404 em vez de 403 |
| A virada move o card em vez de copiar | Um número por trabalho; nada para copiar, então nada para esquecer |
| Animações em CSS puro, num arquivo só | Um lugar para mudar, e as armadilhas documentadas junto |
| Escala pela raiz em rem, px convertido no build, nunca `zoom` | Encolhe a tela inteira sem desalinhar arrastar, popover e gráfico |

## 12. Dívidas técnicas conhecidas

1. **Segredos versionados.** O `.env` está rastreado no git, com senhas de banco, Redis e portal no histórico. O deploy sobrescreve o `.env` da VPS com o do repositório.
2. **Acoplamento por nome literal**: comparações com o nome do projeto em signals e viewsets, apesar de existir uma flag criada justamente para isso. Renomear no admin cala notificações em silêncio.
3. **`permission_classes` em `@action`** derrubando o piso de leitura em cinco endpoints.
4. **`/api/suggestions/`** com CRUD completo e apenas autenticação.
5. **Três regras de força de senha** diferentes no mesmo produto.
6. **O mesmo layout de card escrito cinco vezes** no frontend — o card real do quadro não é exportável, porque depende do contexto de arrastar. Só a versão leve é reutilizável, e ela diverge em detalhes (não mostra links, formata data diferente, ignora a preferência de cores).
7. **Sete permissões do catálogo sem uso no frontend** — valem só no backend.
8. **Frontend quase sem teste.** Ganhou `vitest` e cobertura de lógica pura (`lib/businessHours`, `lib/feriados`, `lib/pontualidade`, `lib/configuracoesAbas`), depois de duas definições de SLA divergirem sem ninguém notar. **Componente e interface seguem sem cobertura** — nenhuma tela é testada, inclusive as adicionadas na v2.8.0.
9. **Trocar a senha não revoga tokens.**
10. **Celery sem alerta.** O teste de saúde dos containers do worker e do beat foi corrigido na v2.8.0 (antes herdavam um teste que só valia para o backend web e ficavam vermelhos para sempre), mas ninguém é avisado quando ficam vermelhos de verdade — é preciso olhar.

11. **Mais de uma peça do mesmo fluxo em mudança.** O log de mudanças (dez/2026) ainda não cobre as escritas em massa listadas em §4, e a **Timeline do card ainda lê a tabela antiga** (`CardLog`): enquanto isso, o mesmo fato é escrito em dois lugares.
12. **`kombu` não está fixado em `requirements.txt`.** Só `celery==5.3.4` e `redis==5.0.1` estão. Uma instalação limpa traz o `kombu` mais novo (5.7), que exige `redis-py` ≥ 6.1, e o worker **não sobe** (`VersionMismatch: Redis transport requires redis-py versions 6.1.0 or later`). Contornado no ambiente local com `kombu==5.3.7`; a imagem de produção, construída antes, não foi afetada, mas uma reconstrução do zero pode ser.

**Quitadas na v2.8.0:** `db` e `redis` sem política de reinício (causa da queda
de 19/10/2026) e as duas noções de "tempo útil" no mesmo produto.
