# Registro de versões — BWA Tech

O número da versão vive em [`VERSION`](VERSION), na raiz. É de lá que o backend
o lê e a tela de perfil o mostra — não há segunda cópia em código.

## Como versionamos

Três números, `MAIOR.MENOR.CORREÇÃO`, e cada um responde a uma pergunta
diferente sobre o que mudou:

| Sobe | Quando | A pergunta que responde |
|---|---|---|
| **MAIOR** | grande mudança no sistema | *alguém precisa mudar o jeito de trabalhar?* Um fluxo sai, uma regra passa a recusar o que antes aceitava, uma integração muda de contrato |
| **MENOR** | funcionalidade nova | *dá para fazer algo que antes não dava?* |
| **CORREÇÃO** | conserto de defeito | *o que já existia passou a funcionar como se esperava?* |

O teste é sempre do lado de **quem usa**, não do código. Uma refatoração grande
que ninguém percebe não sobe nada; um botão de uma linha que habilita uma ação
nova sobe o MENOR.

**Numa leva com mais de um tipo, vence o mais alto.** Uma versão com quatro
correções e uma funcionalidade nova é MENOR — o número diz o TETO do que mudou, e
é o detalhe que a seção abaixo dele cobre.

**Sobe um, zera os de baixo:** depois da 2.2.4, uma funcionalidade nova vira
2.3.0 (e não 2.3.4); uma grande mudança vira 3.0.0.

### Uma versão por commit

**Todo commit que muda o app sobe a versão.** Dez commits são dez versões. O
número não espera por um "fechamento": ele viaja DENTRO do commit, junto com a
entrada aqui no registro.

Isso tem uma consequência que é o ponto todo: **a versão identifica um commit,
sem ambiguidade**. `git show v2.3.4` mostra exatamente o que entrou naquele
número, e a versão no rodapé do perfil aponta para uma linha única do histórico —
não para "algum lugar entre a 2.2.0 e a próxima".

Cada commit sobe o dígito do SEU tipo, e zera os de baixo:

| O commit | 2.3.4 vira |
|---|---|
| conserta um defeito | 2.3.5 |
| traz funcionalidade nova | 2.4.0 |
| é uma grande mudança | 3.0.0 |

**Não há mais commit de "fechar versão".** `VERSION` e a seção do registro fazem
parte do commit que faz o trabalho — separá-los é o que criou o problema que
levou a esta regra: a 2.2.0 foi fechada e doze commits entraram em produção
depois dela, sob o mesmo número.

O que **não** sobe versão: commit que não chega ao app — documentação, scripts
locais, testes. O critério já está escrito em
[`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml):
se o caminho está na lista que dispara o build, gerou imagem nova e é versão.

### Tags, e o que de fato foi para produção

**Toda versão vira uma tag**, então a tag também é por commit. É ela que torna a
versão verificável: `git show v2.3.4:VERSION` responde qual era o número, e
`git diff v2.3.4..v2.4.0` mostra o que entrou entre uma e outra.

Vale saber a diferença entre versão e implantação: um push com cinco commits
deploya UMA vez, então as quatro versões do meio existem como marco no histórico,
não como estado que rodou no servidor. Quem responde "o que está no ar agora" é o
rodapé do perfil, que lê o `VERSION` da imagem em execução — e ele aponta a
versão do ÚLTIMO commit da leva.

### A cada commit

Três coisas entram no MESMO commit do trabalho — não depois:

1. `VERSION`, subindo o dígito do tipo do commit.
2. A seção aqui no registro, dizendo o que mudou para **quem usa** — não os
   arquivos tocados, que o git já guarda.
3. O código.

Depois de comitar, a tag:

```bash
git tag -a v2.4.0 -m "Timeline do ticket recolhe para o canto"
```

E, quando a leva estiver pronta para ir ao ar:

```bash
git push origin main --tags
```

O deploy é automático no push para `main`; a tag não dispara nada, ela serve para
achar e reverter depois. Se a leva tem cinco commits, são cinco tags indo juntas
num push só — e é isso que faz cada número apontar para uma linha exata do
histórico.

### Para reverter

`git revert` do intervalo da versão, ou voltar a imagem anterior no servidor.
**Migração de banco não volta sozinha** — confira aqui se a versão teve migração
antes de reverter, e reverta a migração antes do código.

---

## 5.6.0

Data: 30/12/2026 · migração de banco: **sim** (`accounts/0033`, `projects/0086` e `0087`, `transformacao/0001` a `0003`; só criam, não alteram dados)

**O que mudou para quem usa**

- **Tela nova: Transformação Digital.** O trabalho da TD ganhou um funil próprio de 11 etapas, da demanda ao ganho medido, fora das sprints. Cinco abas: **Visão geral** (indicadores), **Iniciativas** (quadro e lista), **Triagem** (notas, pontuação e fila), **Bloqueios** (tudo que espera alguém) e **Etapas e regras**.
- **Cada etapa diz o que falta.** O card mostra a próxima etapa e os itens que faltam, e clicar num item leva ao campo. O servidor cobra a mesma lista por qualquer caminho.
- **Visão geral da TD:** cards por etapa, ganho em andamento e realizado, o que precisa de atenção, tempo em cada etapa e riscos. Clicar num número abre os cards que o formam.
- **Revisão do ganho em 30 e 90 dias** da implantação, e **lembretes diários ao Líder TD**: pendência bloqueante há mais de 7 dias, card parado há mais de 14 e revisão vencida. Cada situação avisa uma vez só.
- **A descoberta tem limite de cards**, configurável, e a fila é ordenada pela pontuação.
- **Permissão nova: Gerenciar a Transformação Digital.** Todos veem a tela; só quem a tem altera. Nenhum cargo a recebe sozinho.
- **Tela Cards:** filtros e colunas da TD, também na exportação. As colunas só aparecem quando a consulta é da TD.
- **Passagem para os devs.** Ao sair de Em Especificação, a TD confere o que vai e confirma: a demanda aparece sozinha em Aprovações, já preenchida. Voltar o card antes da resposta a recolhe. Bug e ajuste pequeno podem ir **direto da Triagem**.
- **Aprovações: aceitar ficou mais completo, para toda demanda.** Escolhe-se sprint, projeto e responsável, vendo quando cada dev fica livre, e dá para criar vários cards de uma vez. A demanda da TD exige responsável, e recusá-la exige motivo.
- **O card da TD anda sozinho.** O primeiro card dos devs que começa o leva para Em Desenvolvimento; todos concluídos, para Homologação. Cada mudança deles entra na timeline, e a TD é avisada no aceite, na devolução e na conclusão.
- **"Card da TD" dentro do card do dev** e da demanda: abre a origem e mostra os dados de negócio, só para leitura.
- **Abrir correção**, em Homologação: cria um Bug para os devs, já vinculado, sem passar por Aprovações.
- **O formulário de demanda mudou para todos:** Solicitante e Contato são obrigatórios, e Prioridade, Área e Tipo usam as listas atuais. Demanda antiga continua editável sem eles.
- **Tema claro corrigido no app inteiro.** Quem usava o app no claro com o Windows no escuro (ou o contrário) via partes da tela com as cores do outro tema. Agora vale sempre o tema escolhido no app.
- **Links no card da TD:** incluem-se e removem-se na aba Entrega, entram na timeline e seguem para os devs na passagem.
- **Apagar um card dos devs** vinculado registra na timeline da TD quem apagou e recalcula a etapa. O card da TD não se apaga: a saída é Inviabilizar.
- **Corrigido: arrastar na visão "Por status" da sprint.** Da 5.2.0 à 5.5.2, mover um card para uma etapa de trabalho era sempre recusado, dizendo que faltavam solicitante e contato mesmo com os dois preenchidos.
- **Contato antes do Solicitante** no formulário de card e no encaixe: ao escolher o contato, o setor dele entra sozinho como Solicitante, e ainda pode ser trocado.
- **Links antigos** dos cards da TD, inclusive os de notificações, abrem na tela nova.

**Para publicar:** os cards atuais só vão para o funil com o comando `migrar_transformacao_digital` (ver o Runbook, §6). Antes disso, a tela abre vazia, com um aviso. Depois, escolher o **Contato da TD** em Etapas e regras: sem ele, nenhum card passa para os devs.

## 5.5.2

Data: 29/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- O projeto aberto numa sprint encerrada volta a mostrar os cards que seguiram para a sprint seguinte, como estavam ao sair. Antes eles sumiam desse quadro, embora aparecessem na tela da sprint.
- A virada de sprint não envia mais o aviso "Card Atualizado", sem mudança nenhuma, para o responsável e o gerente de cada card pendente.

## 5.5.1

Data: 29/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- Nada muda na tela. Ajuste interno no registro de mudanças do card, que passa a tratar o vínculo com a demanda de processos como campo não editável, e limpeza de um import sem uso em Aprovações.

## 5.5.0

Data: 29/12/2026 · migração de banco: **sim** (`projects.0086`)

**O que mudou para quem usa**

- O card aberto a partir de uma demanda de processos passa a informar o Portal: o status e a data final prevista aparecem no card de origem, e acompanham cada mudança.
- Cards aceitos antes desta versão não têm o vínculo e não são informados.

## 5.4.0

Data: 28/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- **Aprovações ganhou a aba "Demandas de processos".** O setor de Processos envia, pelo Portal, o card que envolve Tecnologia, e ele aparece nessa aba com título, solicitante e descrição. Quem gerencia projetos é avisado no sino em até cerca de 1 minuto.
- **Aceitar abre a criação do card.** Escolhe-se a sprint e o projeto, e o formulário de card abre com nome, descrição e, quando há correspondente, o tipo já preenchidos. O restante é preenchido por quem aceitou. A demanda só conta como aceita quando o card é salvo.
- **Recusar exige justificativa**, que volta para o Portal.
- **Como funciona:** igual ao Suporte. A demanda fica no Portal, lida e respondida com o usuário de serviço (`PORTAL_USERNAME`). Não há chave nem variável nova.
- **Para publicar:** publicar o Portal antes e conceder ao usuário de serviço a permissão `gestao_demandas_processos.tecnologia`.
- **Limitações:** com o Portal fora do ar, a aba não carrega e não dá para aceitar nem recusar. Demanda recusada não pode ser reenviada, e anexos não vêm junto.

## 5.3.0

Data: 16/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- **O campo "Descrição da resolução" do chamado pode ser expandido.** Ao abrir um chamado no Suporte, um botão Expandir/Recolher ao lado do rótulo aumenta o campo (de 3 para 16 linhas), e o canto dele também pode ser arrastado para ajustar a altura.
- **Reabrir o Suporte mostra a última lista na hora.** A lista de chamados vinha inteira do portal (~300 chamados, ~2 s) antes de qualquer coisa aparecer. Agora a tela abre com a última lista que viu e atualiza por baixo, sem o "carregando". A lista fica só na memória do navegador e é de quem está logado: entrar de novo ou recarregar a página (F5) começa do zero, e o primeiro acesso continua esperando a resposta do portal.
- **Limitação:** o portal ignora os filtros que o Suporte lhe manda e só devolve os 300 chamados mais recentes; chamado mais antigo que isso não aparece. Uma mudança no portal (PR em `back-portal-bwa-v5`) adiciona `status`, `tipo_id`, `limit` e `offset`; o Suporte só passa a usá-los depois que ela estiver publicada.

## 5.2.2

Data: 16/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- **Abrir um projeto pela Sprint deixa de levar ~10 segundos.** O quadro baixava todos os cards do projeto (o de Inteligência Artificial passa de 1.000), página por página, uma esperando a outra, para só depois esconder no navegador o que não era da sprint escolhida. Agora o servidor já entrega só a sprint do filtro, e as páginas que sobram vêm em paralelo. Trocar o filtro de Sprint busca de novo, e o quadro fica esmaecido até a resposta chegar.
- **"Todas as sprints" mostra cada card uma vez só, na última versão dele.** Antes do card passar a ser movido na virada, cada sprint ganhava uma cópia nova; essas cópias antigas continuavam na lista ao lado da versão atual (205 dos 899 cards do projeto de IA). O card que saiu do projeto aparece uma vez, no retrato mais recente dele ali.
- **Filtrando por uma sprint, o card aparece como ficou nela.** É a versão final dele naquela sprint (a cópia ou o retrato daquela sprint, ou o card vivo se ele ainda está lá), e é por ela que o selo "Atrasado" é julgado.
- **A lista do filtro de Sprint traz só as sprints em que o projeto trabalhou**, mais a de qualquer card que ele tenha.
- **Limitação:** a cópia antiga que ficou aberta numa sprint encerrada continua sendo julgada pela data de hoje, e por isso pode aparecer "Atrasado" para sempre.

## 5.2.1

Data: 16/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- **Card entregue no prazo deixa de aparecer como "Atrasado" ao lado dele mesmo.** Quando um card passa de uma sprint para outra, a sprint antiga guarda uma foto dele como estava ao sair. No projeto aberto (com "Todas as sprints") e na lista da Sprint, essa foto era julgada pelo prazo de hoje: card com prazo 08/12, concluído em 07/12 no prazo, aparecia em Concluído e também em Em Desenvolvimento com o selo "Atrasado". Agora a foto é julgada pelo **fechamento da sprint dela**: só leva o selo se o prazo vencia antes de a sprint fechar. Foto sem a data da sprint fica sem selo.
- **Filtrar por responsável no projeto aberto não mostra mais card de outra pessoa.** Um card que passou por mais de uma sprint aparece uma vez por passagem, todas com o mesmo número, e a repetição fazia o quadro deixar cards soltos na coluna ao filtrar (o contador dizia 1 e a coluna mostrava 3). Cada passagem agora tem identidade própria.
- **A foto de um card que já saiu da sprint não se arrasta mais** no quadro do projeto; antes, arrastá-la podia mover o card de verdade.
- **Limitação:** o fechamento usado é a data agendada da sprint. Se uma sprint foi finalizada antes dela, a data real não é registrada, e um card com prazo entre o clique e a data agendada é julgado como se tivesse saído antes do prazo.

## 5.2.0

Data: 16/12/2026 · migração de banco: **não**

**O que mudou para quem usa**

- **Prioridades voltou a abrir.** A página dava erro 500 sempre que alguém tinha card em andamento (o que aparecia como a lista vazia, mesmo com 15 cards em desenvolvimento), e antes disso já levava mais de 1 minuto para carregar. Os dois defeitos eram do servidor. A carga dos cards agora é feita de uma vez, e o projeto de cada card é calculado uma vez por requisição em vez de uma por card.
- **Ao abrir um projeto pela Sprint, o filtro de Sprint já vem na sprint atual do projeto.** Antes vinha em "Todas as sprints" e o quadro mostrava os cards de todas. O X do filtro continua levando a todas, e a escolha de quem limpou o filtro não é desfeita quando a tela recarrega depois de mover ou editar um card.
- **Dá para arrastar cards na visão "Por status" da Sprint.** Antes ela só mostrava as colunas. As regras são as do quadro do projeto: o card só vai para etapas que o projeto dele tem (senão aparece um aviso dizendo qual falta); Parado por Pendências e Inviabilizado pedem o motivo; Finalizado pede confirmação e é barrado se houver pedido de data pendente; etapa que exige dados não aceita o card sem eles, e o aviso lista o que falta. Card finalizado, inviabilizado, de sprint finalizada ou retrato de sprint anterior não arrasta.
- **Atenção:** nessa visão, o card com dado faltando não abre sozinho para edição, como no quadro do projeto: o aviso pede para abri-lo.

## 5.1.0

Data: 15/12/2026 · migração de banco: **não**

**O que mudou para quem opera**

- **Dá para juntar um card duplicado no card que fica.** Quando o mesmo trabalho foi lançado duas vezes na mesma sprint (caso real: o 2517 e o 2529, "Inteligência Contábil - Layout", sprint 14.26), o comando `juntar_cards_duplicados --par CARD_QUE_FICA:CARD_DUPLICADO` deixa o card **mais novo** e apaga o antigo. O que o antigo era não se perde: uma linha no log do que fica guarda as datas, o status, os dias úteis de desenvolvimento e cada linha do log dele.
- **Ele só junta o que é de fato o mesmo trabalho** (mesmo projeto, sprint, nome e responsável) e se recusa a apagar um duplicado que tenha score, anexo, pedido de feedback, de data ou de reabertura, evento, link ou comentário, porque a linha de log não carrega isso. Recusa também o par invertido.
- **Sem `--executar` só ensaia** e mostra o texto do log. Com vários `--par`, todos são validados antes de gravar qualquer um.
- **O dev não recebe "Card Deletado"** por um card que continua existindo: a junção marca a exclusão para o aviso não sair.
- **Atenção:** apagar não tem volta, e o card apagado deixa de contar nas métricas e no score de quem o fez.

## 5.0.0

Data: 15/12/2026 · migração de banco: **sim** (`projects.0084`, tabela nova do log do projeto, e `0085`, dois campos novos na solicitação de data; as duas são aditivas e sem risco para os dados existentes)

**Muda o jeito de trabalhar**

- **A tela de Projetos deixou de existir.** Ela sai do menu, e o endereço antigo leva à Sprint. O que ela fazia mudou de lugar: a lista e o arquivamento, em **Gerenciar Projetos**; a avaliação de demandas, datas e reaberturas, em **Aprovações**; o resumo do projeto, no **projeto aberto**.
- **Criar demanda agora é o + Card** com o status *Demandas recebidas*.
- **A exclusão de projetos em lote e a escolha das etapas na criação, que eram da tela de Projetos, foram levadas para a Sprint** (o PRD não fala delas, então ficam como eram). No **Gerenciar Projetos**, quem tem a permissão de ações em massa marca os projetos e clica em **Excluir (N)**; antes de apagar aparece a **prévia** do que se perde, e só vale o que está na lista visível (uma seleção escondida pela busca não é apagada). Ao **criar** um projeto, quem gerencia projetos marca as etapas do kanban; sem marcar, valem as seis padrão. **A prévia da exclusão ficou correta para o projeto que atravessa sprints**: ela contava só a sprint em que o projeto nasceu, e escondia o trabalho aberto da sprint atual, quando a exclusão apaga tudo.

- **As datas do card travam depois de salvas** (início, prazo de entrega, início e fim previstos). Só o primeiro preenchimento é livre; depois, a data muda por **Solicitar mudança de data**, dentro do card, com o novo valor e o **motivo** (obrigatório). Quem aprova pedidos de data tem o pedido aprovado na hora, com "Automático" no log; o pedido dos demais fica pendente, o card mantém a data antiga e mostra o selo **Mudança pendente**. Projetos de sistema (Suporte, Sugestões...) ficam fora da trava. **Quem editava a data direto no card passa a pedir.**
- **Salvar um card com Prioridade, Área ou Tipo antigos agora explica o problema**: em vez de só "é necessário preencher: Prioridade", a mensagem diz que o valor (ex.: "Alta") é antigo e lista as opções atuais; campo vazio diz "não preenchido".
- **Card com pedido de mudança de data pendente não pode ser concluído** até o supervisor aceitar ou recusar. A tela barra e o servidor também.
- **Recusar um pedido de data exige o motivo**, que fica na solicitação e no log do card.

**Novo**

- **Aprovações (N)**, nos Atalhos Rápidos: as três filas num painel só, com o total pendente. O sino avisa quem pode decidir cada pedido novo, e o clique abre a aba certa. Aceitar uma demanda é escolher sprint e projeto.
- **Minhas demandas**, nos Atalhos Rápidos: o autor edita ou retira a demanda que ainda não foi avaliada.
- **Cards**, no menu: todos os cards numa tabela, com filtro por campo e por período de cada data, ordenação, paginação e exportação em Excel e CSV. Abrir um card mostra o log de mudanças (a quem tem a permissão) e permite reclassificar o card encerrado que ainda tem Área, Tipo ou Prioridade antigos. A prioridade aparece como pílula colorida (as cores da Capacidade), data vazia vira "—" e filtros e períodos ficam num painel só, e a tabela ocupa a altura que sobra na tela (até 10 linhas por vez), com rolagem e cabeçalho fixo, sem criar rolagem na página (a página continua trazendo 50). O filtro de Status ganhou **Backlog**, **Em Descoberta** e **Demandas Recebidas** (os cards dessas etapas já estavam na tabela, mas não havia como filtrá-los), e esses status aparecem com o nome certo.
- **Capacidade**, no menu (RF4): o calendário de cada dev, um dev por linha e um dia útil por coluna, nos dias da sprint escolhida ou nos próximos 7 dias úteis. Card em andamento aparece cheio, card a desenvolver aparece vazado, a cor é a prioridade, e cards que se sobrepõem ficam em linhas separadas. Cada dev mostra o selo "N sem data" e a coluna **Livre em**, que diz **Em atraso** (card aberto com prazo vencido), uma data ou **Livre**. Seletor de período: semana atual, próximos 7 dias úteis, 15 ou 30 dias e sprint inteira; a tela abre com a sprint atual no filtro e a semana atual no calendário. A sprint sistêmica (Monitoramento de Feedbacks) nunca vira calendário. Setas, deslizar o dedo, encostar o mouse na borda do calendário e tela cheia para navegar. Abaixo, as abas **Backlog**, **Suporte**, **Cards dos devs** e **3ª sprint**. Clicar num card de qualquer aba abre os dados dele, com o log de mudanças (para quem tem permissão), a troca de **responsável** (é como se atribui um card do backlog) e o botão **Abrir no projeto para editar**, que leva ao card completo com "Voltar para Capacidade"; clicar num chamado do Suporte abre a tela de Suporte. Só leitura: o encaixe de card vem depois.
- **Encaixar card** na tela Capacidade (RF5): painel abaixo do calendário com os campos do Criar Card (menos arquivos, links adicionais e formulário de feedback, que se completam depois no card) e três modos: **Encaixar agora** (começa hoje e empurra os cards do dev), **Em paralelo** (começa hoje numa linha nova, sem empurrar) e **Na fila do dev** (começa quando o dev ficar livre). A duração sai das datas. O painel mostra a entrega, o "Livre em" e os cards empurrados (data antiga → nova), sugere o dev que **fica livre mais cedo** e o de **menor impacto** (o empate, que é comum, se desfaz por quem tem menos cards vencidos e menos cards abertos, com ou sem data, e a sugestão mostra essa carga e os próximos da fila), e o card pode ser arrastado no calendário: ele acompanha o ponteiro, dizendo o modo e o dia sob ele, e cada dev vira uma grade de dia × modo (**Encaixar agora**, **Em paralelo** e **Final da fila**); soltar numa célula escolhe o dev, o modo e o dia de início, e o painel recalcula na hora (Esc cancela). Um dia futuro cria o card com datas previstas. Se o card cair fora dos dias mostrados (a fila do dev passa do fim da sprint), ele aparece como um marcador âmbar "Novo card (fora da janela)" na ponta do calendário, com as datas, em vez de sumir. O texto diz o motivo: "fora da sprint" quando o card passa do fim da sprint (com a data em que ela termina) e "fora dos dias mostrados" quando ainda cabe nela e basta um período maior. Ao arrastar o card do encaixe, a borda de cada card do dev vira duas zonas, "◂ antes" e "depois ▸": soltar encaixa o card entre eles (antes = começa no dia em que o card começa e ele anda; depois = começa no dia seguinte ao fim dele e só os seguintes andam). O fantasma diz "Antes de X" / "Depois de X". As zonas de soltar são invisíveis: só a que está sob o ponteiro se destaca. Durante o arrasto os cards voltam ao lugar real (sem o empurrão da simulação anterior), para as zonas "antes" e "depois" ficarem sobre o card que se vê; encaixar "antes" e depois "depois" no mesmo card não faz mais o card novo ir para outro lugar. Na simulação, o card novo fica na mesma linha dos outros, no vão que o encaixe abriu, e só ganha linha própria quando se sobrepõe a algum card (em paralelo) ou quando cai fora dos dias mostrados; ao ampliar o período, ele passa para o vão, ao lado. Nada é gravado até **Confirmar encaixe**; ao confirmar, o servidor refaz a conta, cria o card e empurra os outros, tudo ou nada, com linha "Encaixe" no log de cada um. Na linha do tempo do card empurrado aparecem as datas que andaram (inclusive as previstas) e o motivo ("Empurrado pelo encaixe do card X"). Depois de confirmar, o painel mostra uma faixa verde de sucesso e volta limpo.
- **Indicadores na tela Métricas** (RF6), no topo da aba Projetos e Cards, com **um bloco de filtros que vale para a página inteira** (Sprint, Dev, período de criação, Área, Tipo, Prioridade, Solicitante e Contato; filtrar a sprint filtra também o ranking, a consistência, o mapa de calor, o throughput e as métricas de projetos, e os seletores de sprint e tipo que existiam dentro dos gráficos saíram): prazo ao solicitante em até 2 dias úteis, solicitações de alteração de prazo real e previsto (aprovadas e recusadas), encaixes e cards por projeto, área, tipo e prioridade. Clicar abre a Tela de cards no mesmo recorte. Os números são cartões grandes com a evolução das últimas 6 sprints embaixo, e as barras de área e tipo mostram as 6 maiores mais uma linha "Outros (N itens)"; as de prioridade usam as cores da Capacidade.
- **Datas previstas empurradas sozinhas, uma vez por dia (Celery beat, 08:00).** Quando o dev tem um card **em andamento com o prazo vencido**, os cards dele **a desenvolver** que têm data de início e/ou fim previstas e que começariam enquanto ele ainda está preso nesse card **andam** para o primeiro dia útil livre (depois de hoje), mantendo a duração; quem vem logo atrás anda na mesma rodada (cascata). **Não anda** card sem data prevista, card em andamento e card **em paralelo** (o que tem as datas sobrepostas às de outro card do dev). Cada card empurrado ganha, na linha do tempo e no log de mudanças, as datas e o motivo "Empurrado porque o responsável está com um card atrasado em andamento (\"X\")", com "Automático" em *Aprovado por*; não passa pela trava de datas (RF2). Repetir no mesmo dia não anda de novo. Comando `empurrar_atrasos` (ensaio por padrão; `--executar` grava). **O worker do Celery precisa ser reiniciado** para a tarefa nova existir.
- **Capacidade: card em andamento que passou do prazo segue ocupando o dev até hoje.** Antes ele era desenhado só até o dia em que venceu, e o dev parecia livre justamente quando estava mais enrolado. Agora o card se estende até hoje (a legenda diz "venceu dd/mm · segue em andamento"), o "Livre em" e o encaixe contam esse tempo, e o dev continua "Em atraso". Card a desenvolver vencido não estica, porque ainda nem começou.
- **Sprint:** o filtro de Status ganhou **Backlog**, **Em Descoberta** e **Demandas Recebidas** (sem elas não havia como filtrar o Backlog), e o botão **Por status** (um kanban só, uma coluna por status, com os cards de todos os projetos juntos) passou a existir também na **visão geral da sprint**, e não só no Meus Cards. Ele respeita os filtros da tela (busca, status, responsável) e deixa de fora Sugestões e Suporte, como o Meus Cards já fazia.
- Em **Aprovações**, cada pedido de data ganha **Ver cards do dev**: a lista dos cards abertos do responsável, com o do pedido em destaque (PRD RF2).
- **Clicar numa notificação nova agora a marca como lida** (a condição estava invertida: só marcava as que já eram lidas).
- **A hora da notificação em tempo real aparecia 3 horas adiantada** (o aviso das 13:59 mostrava 16:59): a tela lia só os dígitos da data, ignorando o fuso UTC que o aviso novo traz. Agora datas com fuso aparecem no horário de Brasília, em todo lugar que usa o formatador.
- **Gerenciar usuários, aberto pela tela Pessoas, ganhou o botão "Voltar para Pessoas"**: antes era preciso clicar em Pessoas no menu de novo. Quem entra em Configurações pelo menu lateral não vê o botão, porque não veio de lugar nenhum.
- **Voltar também na Sprint**: o projeto aberto por **Gerenciar Projetos** ganhou "Voltar para Gerenciar Projetos", que leva à Sprint com a lista já aberta, e **Gerenciar Sprints** ganhou "Voltar para Sprint". Os botões só aparecem quando a pessoa chegou por esses caminhos; o botão de seta do projeto, aberto de outro lugar, continua voltando um passo no histórico.
- A aprovação da data **avisa quando a nova data de fim passa do Prazo para o Solicitante**, e mostra esse prazo ao lado do pedido.
- Comando `avisar_datas_travadas --quando <dia>` (ensaio por padrão; `--executar` envia) para avisar, logo depois de publicar (o comando só existe na versão nova), quem tem card aberto com data salva.
- **Projeto aberto** com filtros de Sprint e Status, exportação em Excel e CSV, Dono e Segundo dono no topo e **Log do projeto** (criação, edições, arquivamento, troca de dono e cards criados).

## 4.0.0

Data: 14/12/2026 · migração de banco: **sim** (`projects.0082` e `0083`; a `0083` **não volta**: faça backup antes de subir os containers)

**Muda o jeito de trabalhar**

- **Cada projeto passa a ser um só.** O mesmo cadastro segue de uma sprint para
  a outra até ser arquivado, concluído ou não; a virada não cria mais cópias, e
  os cadastros repetidos são juntados na atualização. As sprints encerradas
  continuam mostrando os projetos, cards e totais que tinham.
- **Arquivar é recusado enquanto houver card em aberto**, e a tela diz quais
  projetos ficaram de fora. Desarquivado, o projeto volta na sprint em andamento.
- **Projeto arquivado não recebe card novo nem tem card reaberto.** O que foi
  concluído na sprint atual continua nela e contando.

**Novo**

- **Gerenciar Projetos**, nos Atalhos Rápidos da sprint: quem existia em cada
  sprint, os arquivados, arquivar e desarquivar.
- Na tela da sprint, as colunas vão do projeto com mais cards para o com menos.

**Corrigido**

- Criar card não exige mais a data de início numa coluna que não a pede.
- Arquivar um projeto hoje não muda contagens, métricas nem relatórios das
  sprints encerradas.
- Emprestar uma sprint a outro setor mostra só os cards daquela sprint.

## 3.0.1

Data: 14/12/2026 · migração de banco: **sim** (`projects.0079` a `0081`)

- **Linha do tempo do card mais clara na virada.** "Sprint Encerrada" passa a
  ficar antes de "Transferido de Sprint" também quando a sprint é finalizada fora
  da data prevista.
- A frase da transferência ficou curta: `Card transferido de "Sprint 14.26" para
  "Sprint 15.26".` As já gravadas são reescritas pela migração `0081`.
- Preparação para o projeto único: fica registrado em quais sprints cada projeto
  existiu, com a descrição e o arquivamento de cada uma. Nada muda na tela.

## 3.0.0

Data: 14/12/2026 · migração de banco: **sim** (`projects.0069` a `0078`, `accounts.0029` a `0032`, `geekday.0009` e `0010`, `formularios.0015`)

> Ainda não publicada. Antes de publicar, ver no Runbook "Publicar as mudanças
> do PRD de dez/2026": backup, carga de donos e histórico de sprints.

**Muda o jeito de trabalhar**

- **A virada da sprint move o card em vez de copiar.** O mesmo número segue com
  tudo; a sprint fechada continua mostrando e contando cada card como ele estava,
  só para leitura, e o card mostra por quais sprints passou.
- **Card novo exige Prioridade, Área, Tipo, Solicitante e Contato**, com listas
  novas de prioridade, área e tipo. Card antigo passa a exigir ao entrar em uma
  etapa de trabalho.
- Mover para **Inviabilizado pede o motivo**, um card ou em lote.
- **Geek Day com uma fila só** e escolha de quem participa; o setor "Processos"
  sai se estiver sem uso.

**Funcionalidades**

- Datas previstas e **prazo para o solicitante** no card.
- **Dono e Segundo dono** por projeto, na tela de Pessoas.
- "Meus Cards" com a opção **Por status**.
- Registro imutável das mudanças do card (ainda sem tela).

**Consertos**

- Avisos de prazo repetidos no sino, de sprints já encerradas.
- Chamado do Suporte que ia e voltava ao ser arrastado; arrastar para Concluído
  sem a resolução agora avisa o que falta.
- Demora para abrir a criação de card fora do projeto.
- Hora cortada nos campos de data.
- "Data e Hora de Entrega" passou a se chamar **Prazo de Entrega**, com a data de
  conclusão logo abaixo.

## 2.10.2

Data: 14/12/2026 · migração de banco: não

- **A empresa do chamado de Suporte volta a aparecer.** Desde o Portal v6
  (19/11/2026) o chamado quase sempre chega só com o nome da empresa, sem CNPJ
  e UUID, e a tela exigia os três para mostrar qualquer coisa: aparecia "—".
  Agora mostra o nome, e CNPJ e UUID quando vierem.
- Chamado que o próprio Portal grava como "Não informado" continua assim: a
  empresa não chega ao BWA Tech.

---

## 2.10.1

Data: 19/11/2026 · migração de banco: não

> Publicada sozinha sobre a 2.8.2. As versões 2.8.3 a 2.10.0 existiam só na
> máquina de desenvolvimento e ainda não foram para produção; o número 2.10.1
> é o mesmo do commit local, para não ter duas versões com o mesmo conteúdo.

- **Chamados de Suporte não somem mais quando o portal limita o login.** O
  Portal v6, que virou a produção em 19/11/2026, passou a recusar com 429 o
  login repetido da mesma conta (10 por minuto por e-mail). O BWA Tech entra
  com uma conta de serviço e, ao levar o 429, tentava logar de novo a cada
  pedido da tela de Suporte — cada tentativa recusada contava para o limite, e
  a fila ficava vazia enquanto alguém estivesse olhando para ela.
- Agora um 429 abre uma espera (o `Retry-After` do portal, ou 60 s; no máximo
  5 min) em que ninguém tenta logar; a tela mostra que os chamados voltam
  sozinhos em alguns segundos, com motivo próprio (`portal_login_limitado`) em
  vez do "verifique a senha" de antes.
- O token do portal fica guardado até perto de vencer (pelo `exp` do próprio
  token, no máximo 1 hora), e não mais 4 minutos fixos: bem menos logins.
- Rotas, formato dos chamados e permissões do portal não mudaram; nada muda no
  que é gravado aqui.

---

## 2.8.2

Data: 21/10/2026 · migração de banco: **sim** (`projects.0068`)

- **Entra o terceiro feriado municipal de Natal: 6 de janeiro, Dia de Santos
  Reis.** Diferente dos outros dois, **este já muda número**: cai em dia de
  semana em 2026 (terça), 2027 (quarta) e 2028 (quinta).
- Cada feriado cadastrado passa a dizer **de onde veio** (lei ou decreto) no
  campo de observação.

### A lista ficou completa, e dá para auditar

Conferida contra o **Decreto municipal 13.643, de 30/12/2025** (Anexo Único, o
calendário oficial de Natal para 2026) e a **Lei Estadual 8.913/2006**:

| Data | Feriado | Nível |
| --- | --- | --- |
| 06/01 | Dia de Santos Reis | Municipal |
| 03/10 | Protomártires de Uruaçu e Cunhaú | Estadual |
| 21/11 | Nossa Senhora da Apresentação | Municipal |

Os demais do decreto o sistema já produzia sozinho: Paixão de Cristo e Corpus
Christi aparecem lá como municipais, mas são derivados da Páscoa e são
calculados; o resto é nacional.

### O que o decreto chama de ponto facultativo NÃO entrou

Carnaval, Quarta-feira de Cinzas, São Pedro (29/06), Dia do Servidor Público
(28/10) e as vésperas de Natal e Ano Novo são **ponto facultativo da
prefeitura**, não feriado. **Atenção:** o sistema conta Carnaval (segunda e
terça) como dia não útil, herdado do cálculo antigo dos cards. Se a BWA
trabalha nesses dias, isso está errado e precisa de decisão — o lugar de
registrar um recesso da empresa é a tela de Configurações, com abrangência
"empresa".

---

## 2.8.1

Data: 21/10/2026 · migração de banco: **sim** (`projects.0067`)

- **O feriado municipal de Natal entra na lista:** 21 de novembro, Dia de Nossa
  Senhora da Apresentação, padroeira da cidade. Já estava lá o estadual do RN
  (3 de outubro, Mártires de Cunhaú e Uruaçu).
- Os dois são **recorrentes**: valem todo ano, sem recadastro.

### Quando isso muda algum número

**Em 2028.** As duas datas caem em fim de semana em 2026 e 2027 — 03/10 no
sábado e depois no domingo, 21/11 no sábado e depois no domingo. O primeiro ano
em que elas tiram um dia útil é 2028, numa terça. É por isso que entram marcadas
como recorrentes: sem isso, a falta só apareceria daqui a dois anos e ninguém
ligaria a causa ao efeito.

### De onde vieram as datas

Do projeto aberto feriados.dev, usado como REFERÊNCIA e não como fonte: ele é
self-hosted, a base dele é inconsistente (o 21/11 aparece no arquivo de 2027 e
não no de 2026) e não tem nada de 2028. As duas datas foram conferidas fora dele
antes de entrar. O número da lei municipal que institui o 21/11 não foi
localizado — o feriado está registrado pelo fato, não pela norma.

---

## 2.8.0

Data: 20/10/2026 · migração de banco: **sim** (`formularios.0013`/`0014`,
`projects.0064`–`0066`, `accounts.0027`/`0028`)

> **Esta entrada e a 2.7.2 foram escritas depois.** As duas levas foram para
> produção sem subir a versão nem registrar nada aqui — falha de processo, não
> do código. O número não identifica o commit delas como deveria; o que está
> descrito abaixo é o que de fato está no ar desde 20/10.

- **O prazo dos chamados deixou de contar feriado.** Já não contava sábado e
  domingo desde a 2.7.1; agora um chamado aberto na véspera de um feriado
  prolongado não nasce mais atrasado. Medido sobre os 300 chamados mais
  recentes: **2 saíram de "fora do prazo" para "no prazo"** (ambos abertos na
  sexta 09/10 e entregues na terça 13/10, por causa do feriado de 12/10).
- **Tela nova: Configurações → Feriados.** Quem tem a permissão nova
  `manage_feriados` cadastra feriados estaduais, municipais e recessos da
  empresa. Os feriados nacionais NÃO aparecem lá: são calculados
  automaticamente, inclusive Carnaval, Sexta-feira Santa e Corpus Christi.
- **Dois gráficos novos de "% entregue no prazo"**, em Métricas: na aba
  Projetos & Cards (por sprint ou por mês) e na aba Suporte (por mês). O que não
  dá para julgar — card sem prazo, chamado sem data de conclusão — fica fora da
  conta e **aparece escrito** no rodapé do gráfico.

### O que mudou nos números de cards

O cálculo de dias úteis dos cards vinha ignorando Carnaval, Sexta-feira Santa e
Corpus Christi, porque dependia de um cache que estava vazio. Com a correção,
**5 dos 1188 cards finalizados mudam de dias úteis**, todos um dia a menos. Os
valores já gravados não foram reescritos; o comando
`recalcular_tempo_desenvolvimento_cards` aplica, para quem quiser.

Faltava também o **20 de novembro** (Consciência Negra), feriado nacional desde
2024 e ausente das listas antigas.

---

## 2.7.2

Data: 19/10/2026 · migração de banco: **sim** (`formularios.0013`/`0014`)

Fecha o item "Em aberto" da 2.7.1 e dois problemas de infraestrutura.

- **O campo "chamados resolvidos" dos relatórios deixou de mostrar zero.**
  Setembro passa de 0 para **119**, outubro para **85**. A contagem passou a ler
  a linha do tempo, que é a única fonte que existe neste banco — os chamados
  vivem no portal externo e a tabela local está vazia.
- **O banco e o Redis voltam sozinhos** se pararem. Faltava a política de
  reinício nos dois, e foi a causa da queda de 19/10.
- **Celery deixou de aparecer como "doente" sem estar.** O worker e o beat
  herdavam da imagem um teste de saúde que só faz sentido para o backend web.

---

## 2.7.1

Data: 19/10/2026 · migração de banco: **não**

Correções nas métricas de chamados do Suporte.

- **O SLA deixou de contar sábado e domingo.** Um chamado aberto na sexta às 16h
  e resolvido na segunda às 10h contava 66 horas e saía como atrasado; agora
  conta 18 horas úteis e está no prazo. A tela de Suporte já descontava o fim de
  semana — eram duas contas diferentes no mesmo sistema, e o mesmo chamado podia
  sair "no prazo" numa tela e "atrasado" na outra.
- **As métricas passam a contar o chamado no mês em que foi RESOLVIDO.** Escolher
  "setembro" mostrava os chamados *abertos* em setembro, inclusive os resolvidos
  em outubro. Os gráficos de abertura continuam contando por abertura, e cada
  card agora diz no título qual data usa.
- Enquanto as datas de conclusão carregam, os cards que dependem delas avisam que
  estão carregando em vez de mostrarem "nenhum ticket no período"; se a busca
  falhar, dizem que falhou.

### Para quem acompanha os números

**Os números de meses anteriores mudam** — é a correção, não um erro novo. Um
relatório tirado depois desta versão não vai bater com um tirado antes.

### Em aberto

O campo "chamados resolvidos" dos relatórios Executivo e Métricas Globais
**mostra zero, e sempre mostrou**: os chamados vivem no portal externo e a tabela
local está vazia. A consulta foi corrigida, mas falta a fonte. Decidir entre
contar pela linha do tempo, buscar no portal ou remover o campo.

---

## 2.7.0

Data: 28/09/2026 · migração de banco: **não**

Sobe o MENOR porque dá para fazer coisas que antes não dava: pontuar um card já
entregue, filtrar o seletor por sprint e abrir o card em leitura de dentro do
Score.

### Score

- **O score acompanha o card na virada da sprint.** Ele ficava no card da sprint
  encerrada, e como a tela lê o status ao vivo do card apontado, mostrava o
  status congelado no fechamento: quatro scores apareciam como "Em
  Desenvolvimento", "Em Homologação" ou "A Desenvolver" para trabalho já
  entregue. Cinco dos oito scores da base estavam presos em cards da Sprint 8.26.
  **Há comando para corrigir o que já está gravado** — ver o fim desta entrada.
- **Todo card pode receber nota.** Antes o seletor recusava card finalizado, com
  o argumento de que não faz sentido pontuar algo concluído — e o efeito era o
  oposto do que a tela promete: pontuar virava algo que alguém tinha de *lembrar*
  de fazer antes de concluir. Eram 132 cards entregues fora do alcance na sprint
  vigente, contra 59 dentro. Sprint encerrada e projeto arquivado também entram.
- **Card de projeto de sistema não entra** (Sugestões, Suporte, Descartados,
  Monitoramento de Feedbacks): não é trabalho entregue.
- **O seletor carrega aos poucos**, conforme se rola, e a busca procura em
  **todos** os cards e não só nos carregados. Sem isso a lista abria com 1515
  previews de uma vez.
- **Seletor de sprint** no "Atribuir Score", com as sprints em ordem cronológica.
- **Clicar no card** abre-o em leitura, e o botão do rodapé abre **aquele card**
  no quadro do projeto — antes navegava só para a página do projeto e deixava a
  pessoa procurando.
- **O modal de editar desenha o card igual ao de atribuir.** Ele dependia de
  achar o card na lista do seletor, que excluía finalizado — justamente o card
  que se costuma editar. Mostrava só o nome.
- A tela **cabe na altura da janela**: a rolagem é da tabela, não da página.
- Etiquetas de setor do mesmo tamanho, centradas e com inicial maiúscula; filtros
  com a largura do próprio conteúdo e a busca ocupando a sobra; cabeçalhos de
  Projeto, Setor, Status e Score centrados; contador "Mostrando x de x" removido.

### Em todo o sistema

- **Os modais abrem e fecham animados.** O componente desmontava no mesmo quadro
  em que a animação de saída começaria, então ela nunca rodava. Vale para todos
  os modais, porque o componente é um só. Quem pede menos movimento continua sem
  animação.
- **A flag de projeto de sistema atravessa a virada de sprint.** A replicação não
  a copiava, então cada virada criava uma cópia de "Sugestões", "Suporte" e
  "Descartados" como projeto de trabalho comum — 11 projetos estavam assim na
  base, e **toda regra que depende dessa flag falhava em silêncio a partir da
  Sprint 7.26**. **Há comando para corrigir o que já está gravado.**
- O relatório de Gargalos contava os dias de atraso dos cards em aberto por
  subtração crua, divergindo do relatório de Backlog para o mesmo card.

### Depois do deploy, rodar na VPS

```
python manage.py corrigir_score_preso_em_card_replicado --aplicar
python manage.py remarcar_projetos_de_sistema --aplicar
```

Os dois **simulam por padrão**: sem `--aplicar` apenas mostram o que fariam. O
primeiro move 5 scores para o card vivo; o segundo remarca 11 projetos.

---

## 2.6.12

Data: 17/09/2026 · migração de banco: **não**

- **O selo "Fora do prazo" deixou de acender antes da hora.** A versão anterior
  deu um minuto de tolerância à *entrega*, mas o card ainda em aberto continuava
  sendo marcado como atrasado a partir de 18:30:00 — não de 18:31:00. Dava uma
  contradição de 59 segundos: às 18:30:30 a tela dizia "fora do prazo" e, se o
  card fosse concluído às 18:30:40, ficava gravado como entregue no prazo. O
  mesmo card, no mesmo minuto, com dois veredictos. Agora o prazo "18:30" vale
  até 18:30:59 dos dois lados — na tela, na notificação de atraso e nos três
  relatórios que contam cards em aberto.
- **O selo "Atrasado" do quadro da sprint estava respondendo outra pergunta, e
  acertava o rótulo ao contrário.** Para card já entregue, ele comparava o
  *prazo* com o fechamento da sprint em vez de olhar *quando a entrega saiu*.
  Medido na base: dos 902 cards entregues com prazo, ele marcava 28 que **não**
  atrasaram e deixava sem selo os 100 que atrasaram — nenhum acerto em comum
  com o número das Métricas. Agora usa a mesma regra do resto do sistema, então
  **128 cards mudam de selo** nessa tela.
- **A coluna "Atraso (dias)" do relatório de Gargalos** contava os dias por
  subtração crua, enquanto a coluna equivalente do relatório de Backlog já
  usava a regra. Os dois davam números diferentes para o mesmo card na janela
  de um minuto depois de cada virada de dia.
- **Auditoria dos 1.455 cards da base**, do primeiro ao último: 902 têm prazo e
  conclusão e passam pela regra (802 no prazo, 100 atrasados); 165 estão em
  aberto com prazo (153 vencidos); os demais não têm prazo gravado e ficam fora
  da pergunta. Banco e código concordam card por card nos dois lados, sem uma
  única divergência.

---

## 2.6.11

Data: 17/09/2026 · migração de banco: **não**

- **Quem entrega dentro do minuto do prazo deixou de contar como atrasado.** O
  prazo é escolhido em minutos, mas a entrega é registrada em segundos: um card
  com prazo às 18:30 e conclusão às 18:30:26 aparecia como "Fora do prazo"
  mostrando, na tela, exatamente o mesmo horário do prazo. Quatro cards estavam
  nessa situação; os outros 100 atrasos, de horas ou dias, seguem como atrasos.

---

## 2.6.10

Data: 14/09/2026 · migração de banco: **não**

- **A página da sprint deixou de recarregar tudo por mudanças que ela mesma
  acabou de aplicar.** Concluir ou editar um card disparava uma recarga completa
  do quadro logo em seguida, sem nada a corrigir.

---

## 2.6.9

Data: 14/09/2026 · migração de banco: **não**

- **Na página da sprint, o card finalizado aparece como finalizado na hora.**
  Ele voltava a se mostrar "em desenvolvimento" por até meio minuto depois de
  concluído — o navegador estava servindo uma cópia guardada da tela, de antes
  da mudança, e ela sobrescrevia o que já estava certo.

---

## 2.6.8

Data: 14/09/2026 · migração de banco: **não**

- **O card que passa para a próxima sprint leva os links junto.** Eles ficavam
  para trás no card da sprint encerrada, onde ninguém procura. Os **anexos** e o
  **compartilhamento entre setores** tinham o mesmo problema e foram junto.

---

## 2.6.7

Data: 14/09/2026 · migração de banco: **não**

- **Os chamados de Suporte voltaram a funcionar.** O portal saiu da porta 3334 e
  passou a atender na porta padrão; o BWA Tech continuava procurando no endereço
  antigo, que não responde mais.

---

## 2.6.6

Data: 03/09/2026 · migração de banco: **não**

- **O círculo da troca de tema passa a nascer sempre no botão do sol, e a
  cobrir a tela inteira**, em qualquer resolução. Havia caminhos em que ele
  nascia no meio da tela ou parava antes da borda.

---

## 2.6.5

Data: 31/08/2026 · migração de banco: **não**

- **Quem supervisiona deixou de aparecer em "Usuários sem card", no Dashboard.**
  O admin estava listado ali. Cobrar card de quem distribui card não quer dizer
  nada — e a tela de Prioridades já não os mostrava, então as duas telas davam
  respostas diferentes para a mesma pergunta.

  A regra é por **permissão**, não por nome de cargo: um cargo novo, com o nome
  que for, some da lista se tiver a permissão de gerenciar prioridades, e
  aparece se não tiver.

---

## 2.6.4

Data: 31/08/2026 · migração de banco: **não**

- **O filete entre os itens do Dashboard ficou simétrico**: roxo no meio, ciano
  nas pontas, sumindo dos dois lados.

---

## 2.6.3

Data: 31/08/2026 · migração de banco: **não**

- **As listas do Dashboard viraram linhas separadas por um filete**, em vez de
  um cartão em volta de cada item. O painel já é a moldura; repetir uma em cada
  linha empilhava molduras e comia altura. O filete usa as cores do separador do
  cabeçalho, com 1px, e vai sumindo até o fim da linha.

---

## 2.6.2

Data: 31/08/2026 · migração de banco: **não**

- **O Dashboard cabe numa tela.** As listas de "Cards em Desenvolvimento" e
  "Usuários sem card" agora rolam por dentro dos próprios cartões, em vez de
  esticarem a página. Num monitor comum elas ficaram até maiores do que eram.

---

## 2.6.1

Data: 31/08/2026 · migração de banco: **não**

- **Saiu a seção "Projetos Recentes" do Dashboard**, que não era usada.

---

## 2.6.0

Data: 31/08/2026 · migração de banco: **não**

- **Trocar entre o modo claro e o escuro virou um círculo que abre a partir do
  botão**, varrendo a tela até o canto mais distante. Antes a troca era seca, no
  meio de um piscar.

- **E o botão virou um sol que se transforma em lua.** Não são dois ícones se
  revezando: é o mesmo disco, com os raios recuando e uma sombra crescendo até
  deixá-lo em crescente.

- De quebra, as barras de rolagem e os campos nativos passam a acompanhar o
  tema — no escuro eles continuavam claros.

---

## 2.5.6

Data: 31/08/2026 · migração de banco: **não**

- **O Daily Mode agora existe só na aba "Prioridades do Dia".** Trocar para a
  aba da semana desliga o modo, e o seletor some — a reunião fala do que está
  acontecendo agora; a aba da semana é planejamento, e o formato de uma pessoa
  por vez não responde a essa pergunta.

- **Sair da tela também desliga.** O modo deixou de ser lembrado entre visitas:
  ele é o estado de uma reunião em andamento, não uma preferência.

---

## 2.5.5

Data: 31/08/2026 · migração de banco: **não**

- **Sumiram as barras de rolagem que piscavam ao avançar para a próxima pessoa
  no Daily Mode.** Apareciam só no "próximo", nunca no "voltar".

---

## 2.5.4

Data: 31/08/2026 · migração de banco: **não**

- **A troca de pessoa no Daily Mode ficou mais suave.** A transição era rápida
  demais para o olho acompanhar — lia como um corte, não como uma troca. Agora
  as três colunas entram em ordem de leitura, e os cards aparecem escalonados
  dentro delas.

- **O avatar de quem está falando voltou a ter um halo**, agora fino o bastante
  para caber na barra sem ser cortado.

---

## 2.5.3

Data: 31/08/2026 · migração de banco: **não**

- **A coluna "Em desenvolvimento" do Daily Mode agora separa os cards por
  projeto**, do mesmo jeito que a coluna da direita separa as entregas por dia.
  Quem tem trabalho espalhado em três frentes vê as três, em vez de uma pilha
  única. A ordem dos projetos segue a urgência dos cards, não o alfabeto.

---

## 2.5.2

Data: 31/08/2026 · migração de banco: **não**

- **No Daily Mode, o espaço de "nenhum card em desenvolvimento" agora tem o
  tamanho de um card.** Era uma tira fina, e a coluna mudava de altura conforme
  a pessoa pegava ou largava trabalho.

- **A coluna "Última semana" não tem mais barra de rolagem horizontal.**

---

## 2.5.1

Data: 31/08/2026 · migração de banco: **não**

- **No Daily Mode, quem rola agora é a coluna, e não a página.** Com mais de um
  card, ou com cards grandes, a página inteira crescia e a barra de rolagem
  aparecia na janela — o rodapé com a fila da equipe saía da vista justamente
  durante a reunião, que é quando ele mais serve.

---

## 2.5.0

Data: 31/08/2026 · migração de banco: **não**

- **A página de Prioridades ganhou o Daily Mode.** A visualização em grade
  responde "como está a equipe?" de relance; a reunião diária faz outra
  pergunta, e uma pessoa de cada vez. Com a equipe inteira na tela, quem vai
  falar precisa procurar o próprio cartão antes de começar, e quem ouve não sabe
  para onde olhar.

  O novo modo mostra **uma pessoa por vez**, em três colunas: o que ela está
  tocando agora, o que concluiu hoje e o que entregou nos últimos dias. Embaixo,
  a fila da equipe — quem já passou fica marcado, e dá para andar pelas setas do
  teclado sem tirar a mão do lugar.

  É um **seletor**, e não uma terceira aba: "Dia" e "Semana" escolhem quais
  cards; o Daily Mode escolhe como eles aparecem, e vale para os dois. A escolha
  fica guardada, então quem conduz a reunião abre a página já no modo certo.

- **Os cards são os mesmos do kanban.** Cor de prioridade, etiquetas de área e
  tipo, aviso de atraso e link de script — tudo idêntico ao quadro, porque é o
  mesmo componente. Clicar abre o card, como em qualquer outra tela.

- **O motivo de cada card parado agora aparece escrito no card.** Antes essa
  informação existia no histórico e não chegava a lugar nenhum: a tela dizia
  "parado por pendências" sem dizer parado por quê, que é justamente o que a
  reunião precisa saber.

- **O card abre na hora.** Ao clicar em um card na página de Prioridades, o modal
  esperava a resposta do servidor antes de sequer aparecer — um a dois segundos
  de tela parada, sem sinal de que algo estava acontecendo. Agora ele abre
  imediatamente, já com o conteúdo que a página tinha em mãos.

---

## 2.4.2

Data: 24/08/2026 · migração de banco: **não**

- **A proteção passou a valer para todas as ações do Suporte**, e não só para
  carregar a lista. Mover um chamado entre colunas com o portal fora ainda
  consumia capacidade do servidor antes de desistir — pouco, mas era a tela de
  Suporte cobrando das outras, que é o que a versão anterior existe para acabar.

---

## 2.4.1

Data: 24/08/2026 · migração de banco: **não**

- **O sistema não cai mais junto com o portal de chamados.** Hoje, às 08:02, o
  portal externo onde os chamados de suporte moram ficou inalcançável — e levou o
  BWA Tech inteiro com ele: home, kanban e login pararam de responder, e o site
  passou a devolver 404. A causa era o tempo de espera: cada pedido à tela de
  Suporte segurava o servidor por até 90 segundos aguardando uma resposta que não
  vinha, até não sobrar capacidade para servir nenhuma outra tela.

  Agora a espera é curta e, se o portal falhar algumas vezes seguidas, o sistema
  para de tentar por meio minuto e responde na hora — **só a tela de Suporte fica
  indisponível, e o resto segue funcionando**.

- **E volta sozinho.** Passada essa pausa, o sistema testa o portal de novo por
  conta própria. Assim que ele responder, o Suporte volta ao normal sem ninguém
  precisar reiniciar nada.

- **A mensagem de erro do Suporte passou a ser legível.** Ela exibia
  "Não foi possível carregar os chamados: [object Object]"; agora diz que o
  portal está fora e que o sistema tentará de novo.

---

## 2.4.0

Data: 21/08/2026 · migração de banco: **não**

- **A timeline do ticket de suporte recolhe.** Fechar não a descarta mais: ela
  vira uma pastilha "Timeline do ticket" no canto superior direito e volta com um
  clique. Fazia mais falta aqui que no card, porque este painel abre junto com o
  ticket — quem quisesse ver o formulário sem ele ao lado só tinha a opção de
  fechar de vez e perder o caminho de volta.

---

## 2.3.0

Data: 21/08/2026 · migração de banco: **não**

### Arrastar cards no kanban

- **O card agora tem peso ao ser arrastado.** Ele se inclina na direção do
  movimento — quanto mais rápido o gesto, mais inclinado —, o lugar de origem
  fica reservado com um contorno tracejado, a coluna de destino se acende, e ao
  soltar o card assenta no lugar em vez de aparecer pronto.
- **O card deixou de fugir do cursor.** Ao ser pego, ele saltava para longe do
  mouse — em telas com a barra lateral aberta, quase 300px à direita. Também
  ficava mais largo do que a coluna e transbordava.
- **Arrastar passou a funcionar em tela de toque** no quadro do projeto. Antes o
  gesto era tratado como rolagem e o card não saía do lugar.
- **A coluna reconhece a entrega sem exagero.** Não é mais preciso levar o card
  além da borda visível para ela aceitar.
- No **Geek Day**, as listas paravam de piscar e a rolagem deixou de saltar para
  o topo no meio do arrasto — o que também fazia o card cair na posição errada.

### Timeline do card

- **Fechar agora recolhe.** A timeline vira uma pastilha "Timeline do card" no
  canto superior direito, e volta com um clique. Entra e sai deslizando.
- **O painel voltou para o canto da tela.** Ele aparecia deslocado para baixo e
  para a direita, com o fim da lista cortado fora da janela e sem como alcançá-lo.
- **O fundo atrás dele passou a ser desfocado.** Sobravam faixas mostrando a
  página crua em volta de um painel flutuante.

### Avisos e telas

- **O aviso de "faltam dados" não aparece mais por cima do card.** Ele sobe
  sozinho; o formulário abre quando ele fecha. E foi refeito: cada campo que
  falta é uma linha destacada, com a mesma marca que o formulário usa, e com o
  nome que o campo tem lá dentro.
- **As barras de seleção em massa** (Projetos, Meus Afazeres, kanban, Suporte)
  voltaram para o rodapé da janela. Ficavam ancoradas no fim da lista, então em
  listas longas a pessoa selecionava itens e não via botão nenhum.
- **O tooltip do heatmap de entregas** (Métricas) voltou a aparecer. Ele nascia
  fora da tela — na prática, parecia que o heatmap não tinha tooltip.

---

## 2.2.0

Data: 20/08/2026 · migração de banco: **não**

### Relatórios

- **O relatório de cards deixou de esconder entregas.** Filtrar por período e
  por projeto voltava vazio: o mesmo projeto existe uma vez por sprint, e o
  filtro pegava só a instância da sprint atual. Selecionar um projeto agora
  alcança todas as instâncias dele; para recortar uma sprint, o filtro de sprint
  continua ali. Num caso real, 0 cards viraram 19.
- **O último dia do período passou a entrar.** Quem pedia "até segunda" perdia
  tudo que foi entregue na segunda. O mesmo defeito vivia no Executivo, nas
  Métricas Globais, em Atrasos & Gargalos e no Por Usuário: numa janela de um
  mês, 6 entregas e 2 aprovações de mudança de data reapareceram nos KPIs, e
  cinco pessoas voltaram a ter uma entrega no relatório individual.
- **Os campos de data usam o calendário do sistema.** Antes abriam o seletor do
  navegador, que aparecia no canto superior esquerdo da janela.

### Calendário (data de entrega, prazos, filtros)

- **Dá para escolher mês e ano.** Antes era uma seta por mês — doze cliques para
  voltar um ano.
- **Abrir cai no mês da data já escolhida**, e não no mês corrente. Um card com
  entrega em dezembro abria o calendário em agosto, sem nada marcado.
- **A navegação parou de pular meses.** Com uma data de fim de mês na tela,
  fevereiro era inalcançável pela seta.

### Demandas

- **Aceitar e recusar, lado a lado.** A avaliação só tinha "Avaliar", que abre o
  formulário de sprint e projeto — ou seja, só dava para aceitar. Recusar arquiva
  a demanda em "Projetos Descartados" e a encerra, sem apagar nada: autor,
  descrição e histórico ficam, e ela volta mudando de projeto.
- **A confirmação parou de mentir.** Ela prometia arquivamento ao autor da
  demanda, para quem a ação apagava o card.
- **O modal de "Criar Demanda" explica cada caminho.** Eram três botões grandes
  só com o nome, e nada dizia que ajuste de data e reabertura são pedidos que vão
  para uma fila de aprovação.

### Desempenho e carregamento

- **O dashboard abre em uma requisição.** Eram cerca de quarenta, em sequência.
  Medido: 6,53 s até o conteúdo principal, contra ~360 ms agora.
- **A página do projeto abre mais rápido**, e a lista de usuários deixou de
  custar sete vezes mais para quem é administrador.
- **Carregamento com a tela desfocada em dez páginas**, com o conteúdo entrando
  em cascata e os números subindo até o valor final, em vez de uma bolinha
  girando sobre a tela vazia. Transição suave ao trocar de página.
- **Card criado aparece no quadro sem recarregar a página.**

### Geek Day

- A roleta deixou de ser cortada, expande sobre a página antes de girar, e o
  histórico de sorteios seguiu o padrão visual do resto do sistema.

---

## 2.1.0

Data: 19/08/2026 · migração de banco: **não**

- **A versão do sistema aparece no rodapé do perfil.** Quem for reportar um
  problema consegue dizer em que versão viu. O número vem do servidor, não do
  navegador — um bundle antigo em cache mostraria a versão errada com toda a
  confiança.
- **Configurações sumiu do menu para quem não administra nada.** O item era
  exibido para todos e levava a uma página que só dizia "você não tem
  permissão". Agora só aparece para quem alcança ao menos uma das abas
  (usuários, cargos ou setores).

## 2.0.0

Data: 19/08/2026 · a partir daqui o histórico passa a ser versionado

Estado da plataforma quando o versionamento começou. O que havia de mais recente
no momento em que este registro nasceu:

- **Colunas do kanban por projeto.** Uma coluna criada pertence ao projeto:
  dois projetos podem ter, cada um, o seu "Backlog" com cards próprios, e a
  coluna acompanha o projeto na virada da sprint (antes ela ficava para trás e
  os cards dela sumiam da tela até alguém recriá-la à mão). Nome de coluna
  passou a ter limite, e nomes de etapas do sistema ficaram reservados.
- **Feedbacks pós-entrega.** Card marcado gera formulário 30 dias após ser
  finalizado; o link é público e enviado à mão. As respostas ficam no fluxo de
  monitoramento, dentro de Relatórios, com exportação em Excel e CSV.
- **Visitantes e inativos** fora do dashboard, das prioridades e do campo de
  responsável; cards abertos de quem foi desativado ficam sem responsável.
- Sprints, projetos, cards e quadro kanban; chamados de suporte; relatórios e
  métricas; Geek Day; segmentação por setor com cargos e permissões.
