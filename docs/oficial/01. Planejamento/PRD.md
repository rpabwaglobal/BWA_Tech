# PRD — BWA Tech

|                          |                                                       |
| ------------------------ | ----------------------------------------------------- |
| **Produto**              | BWA Tech — plataforma interna de gestão do trabalho   |
| **Versão de referência** | v2.7.1                            |
| **Status**               | 🟢 Em produção, em evolução contínua                   |
| **Documento escrito em** | 2026-09-17                                            |

> Este documento descreve o produto **como ele é hoje**, lido do código. Onde a
> intenção original e o comportamento atual divergem, o que vale é o
> comportamento — e a divergência está registrada.

---

## 1. Problema e objetivo

A BWA precisa saber, a qualquer momento, **quem está fazendo o quê, até quando, e o que está travado**. Antes disso vivia em planilhas e conversas: o status de um trabalho era o que a última mensagem dizia, o prazo era combinado e esquecido, e o que foi entregue no mês passado não era recuperável sem perguntar a alguém.

O objetivo é que **o trabalho tenha um lugar**: um card, dentro de um projeto, dentro de um ciclo com começo e fim. E que desse registro saiam, sem digitação extra, as respostas que a gestão pede — quanto foi entregue, quem está sem trabalho atribuído, o que está atrasado, quanto tempo útil custou cada entrega.

Dois objetivos secundários vieram junto e moldaram o produto:

- **O ciclo não pode depender de alguém lembrar de fechá-lo.** Sprint fecha por data, sozinha, e o trabalho pendente atravessa para a seguinte.
- **A entrega não termina na entrega.** Trinta dias depois, o solicitante recebe um link para dizer se aquilo resolveu — e a nota vira histórico do card.

## 2. Escopo

### Dentro

- **Sprints**: ciclo com data de início e fechamento, uma em andamento por setor, fechamento automático por data.
- **Projetos**: agrupadores dentro da sprint, com etapas de kanban configuráveis por projeto.
- **Cards**: a unidade de trabalho — status, prioridade, responsável, datas, complexidade, links, anexos, comentários e histórico completo.
- **Quadros kanban**: o da sprint (colunas = projetos, ou colunas = status na visão **Por status**) e o do projeto (colunas = etapas). Os dois aceitam arrastar e soltar entre etapas; na visão Por status o card só vai para etapas que o projeto dele tem, e as regras de motivo, conclusão e dados obrigatórios são as do quadro do projeto.
- **Prioridades**: da semana (definidas por quem supervisiona) e do dia (derivadas do que está em andamento), com o **Daily Mode** para conduzir a reunião diária uma pessoa por vez.
- **Suporte**: quadro dos chamados que vêm do portal externo, com timeline e registro de resolução.
- **Feedback pós-entrega**: link público anônimo, enviado 30 dias depois da entrega, com formulário de múltiplas seções.
- **Score**: fórmula configurável que atribui valor a um card entregue.
- **Relatórios**: oito tipos, em quatro formatos, filtrados por sprint ou por período.
- **Métricas**: painéis de entrega, tempo e distribuição de trabalho.
- **Geek Day**: sorteio interno com **uma única fila** para todos; quem tem `manage_geekday` escolhe quem participa. *(Mudou em dez/2026, ainda não lançado: antes havia um grupo por setor.)*
- **Demandas e Sugestões**: fila de pedidos que ainda não são trabalho, com aceite e recusa.
- **Transformação Digital** *(v5.6.0)*: funil próprio da TD, com 11 etapas, exigências por etapa, pontuação, bloqueios, pendências, passagem automática para os devs, indicadores e lembretes.
- **Gestão de acesso**: usuários, cargos criados sob demanda, permissões granulares e setores.

### Fora

- **E-mail.** O sistema não envia nenhum. Nem notificação, nem recuperação de senha, nem o link de feedback — este é copiado e enviado à mão.
- **Criação de chamado de suporte.** Chamado nasce no portal externo; aqui só se acompanha e resolve.
- **Acesso de cliente.** É ferramenta interna; a única rota anônima é o formulário de feedback, e ela existe justamente para quem não tem conta.
- **Faturamento, contrato, ponto ou qualquer função de RH.**
- **Aplicativo nativo.** É web, responsivo, e instalável como PWA.

## 3. Usuários e forma de acesso

| Quem | O que faz no sistema |
| --- | --- |
| **Quem executa** | Toca cards, move entre etapas, registra pendência, anexa, conclui |
| **Quem supervisiona** | Define prioridades da semana, finaliza sprint, avalia demandas, configura etapas |
| **Quem administra** | Cria cargos e setores, concede permissões, gerencia contas |
| **Solicitante externo** | Só o formulário público de feedback, por link, sem conta |

**Acesso é por permissão, não por cargo.** Cargos são criados por admin ou supervisor e podem ter qualquer nome; quem decide o que a pessoa pode fazer são as permissões que o cargo carrega, somadas às individuais. Uma nunca sobrescreve a outra, e a ordem em que foram concedidas é irrelevante.

Regras que protegem esse arranjo:

- **Ninguém concede o que não tem** (anti-escalonamento), inclusive ao editar as permissões de um cargo — e só o *delta que entra* é verificado, porque remover nunca é escalonamento.
- **Ninguém muda o próprio cargo**, nem quem administra usuários.
- **Ninguém é excluído.** A conta é desativada, os tokens são apagados e os cards são desatribuídos. A porta está no próprio model, e não só na API, porque `delete()` também é alcançável pelo admin do Django e pelo shell.
- Conta nova nasce **visitante, sem permissão nenhuma**.

## 4. Integração e contrato de dados

### Portal externo de chamados

A tela de Suporte não tem banco próprio em modo proxy: ela conversa com o portal externo através do backend, que autentica com credencial de serviço e repassa. O contrato:

- Login em `POST {PORTAL_BASE_URL}/api/autenticacao/obter-token-acesso/` com e-mail e senha, devolvendo um JWT no campo `access`. O token é guardado em memória até perto de vencer (pelo `exp` dele, com 5 minutos de margem e teto de 1 hora). Desde o Portal v6 (19/11/2026) o login é limitado — 10 por minuto por e-mail —, e por isso um 429 suspende novos logins pelo tempo que o portal pedir (60 s se ele não disser; no máximo 5 min): insistir só mantém a conta de serviço bloqueada.
- As chamadas seguem para `/api/formularios/*` no portal, com o Bearer. Em 401, o cache é invalidado e a tentativa é repetida **uma** vez.
- Só um conjunto fechado de cabeçalhos de resposta é repassado. **O `Set-Cookie` do portal é descartado.**
- **Criar chamado é bloqueado com 405 antes de qualquer rede.**
- Anexos até **10 MB**, com o limite do Django elevado para 12 MB para acomodar o overhead do envio.

### Feriados

A regra tem **duas metades**, e a divisão não é arbitrária:

- **Calculada** — os feriados nacionais, incluindo os móveis derivados da Páscoa (Carnaval, Sexta-feira Santa, Corpus Christi) e o 20 de novembro. Um algoritmo os produz exatamente para qualquer ano, sem rede e sem cadastro. Guardá-los numa tabela convidaria o problema de dado que envelhece sem ninguém perceber.
- **Cadastrada** — estaduais do RN, municipais de Natal e recessos da empresa. Não há como calcular: são decisão de alguém. Ficam num modelo próprio, mantidos pela equipe em **Configurações → Feriados**, com a permissão `manage_feriados`. Um cadastro pode ser marcado como **recorrente** (vale todo ano na mesma data, a partir do ano cadastrado) para não exigir recadastro anual.

Hoje estão cadastrados três, todos recorrentes, conferidos contra o Decreto municipal 13.643/2025 (Anexo Único) e a Lei Estadual 8.913/2006:

| Data | Feriado | Nível |
| --- | --- | --- |
| 06/01 | Dia de Santos Reis | Municipal (Natal) |
| 03/10 | Protomártires de Uruaçu e Cunhaú | Estadual (RN) |
| 21/11 | Nossa Senhora da Apresentação | Municipal (Natal) |

**Ponto facultativo não é feriado, e a diferença foi decidida caso a caso.** O decreto de Natal lista Carnaval, Quarta-feira de Cinzas, São Pedro (29/06), Dia do Servidor Público (28/10) e as vésperas de Natal e Ano Novo como ponto facultativo da prefeitura.

- **Carnaval (segunda e terça) CONTA como dia não útil** — decisão da empresa, confirmada em 21/10/2026: a BWA não trabalha nesses dias. Não é feriado por lei; é prática, e está registrada como tal no código, com teste fixando-a nos dois lados.
- **Quarta-feira de Cinzas NÃO conta.** O decreto a trata como ponto facultativo até as 14h, e o sistema não modela meio expediente — contá-la inteira tiraria um dia útil que a empresa só perde pela metade.
- **São Pedro, Dia do Servidor e as vésperas NÃO contam.** Se a empresa parar em algum deles, o caminho é cadastrar na tela com abrangência "empresa", não mexer no código.

**Corpus Christi não é ponto facultativo aqui:** o decreto MUNICIPAL de Natal o classifica como feriado municipal, embora o estadual o chame de facultativo. Como a empresa fica em Natal, vale o municipal.

Os feriados valem em **dois cálculos**: o tempo útil de desenvolvimento dos cards e o SLA dos chamados de suporte. A resposta sai do mesmo lugar nos dois, para não divergirem.

**Até a v2.8.0 isto era um serviço externo com sincronização manual, e nunca funcionou em produção** — a tabela de cache tinha zero linhas e o cálculo caía num fallback de oito datas fixas, ignorando Carnaval, Sexta-feira Santa e Corpus Christi sem erro visível.

## 5. Dados e persistência

- **Postgres 16.6** guarda tudo. Não há segundo banco nem cache de dados de domínio.
- **Arquivos** (anexos, fotos, relatórios gerados) ficam em disco, num volume Docker compartilhado entre o backend e o worker do Celery. Esse compartilhamento é **crítico**: relatório é gerado pelo worker e baixado pelo backend.
- **Redis** guarda apenas fila e canais — nada de domínio. Está configurado sem persistência.
- **Histórico não se apaga.** Card mantém a timeline; usuário desativado continua no histórico; recusar uma demanda a move e encerra, não a exclui.

## 6. Stack e decisões técnicas (resumo)

| Camada | Escolha |
| --- | --- |
| Backend | Django 5.2 + DRF, servido por Daphne (ASGI) para suportar WebSocket |
| Tempo real | Django Channels, com Redis como camada de canais |
| Tarefas | Celery worker + beat |
| Frontend | React 19 + TypeScript + Vite + Tailwind v4, entregue como estático pelo próprio backend |
| Empacotamento | Imagem Docker única (frontend construído num estágio e descartado) publicada no GHCR |
| Entrada | Traefik com TLS |

O detalhamento e os porquês estão em [`../02. Desenvolvimento/Arquitetura e Decisoes Tecnicas.md`](../02.%20Desenvolvimento/Arquitetura%20e%20Decisoes%20Tecnicas.md).

## 7. Regras de negócio e casos sensíveis

### Sprint

- **Uma sprint em andamento por setor** — mas o setor pode ter várias planejadas na fila. A regra compara **janelas de tempo**, não "está ativa agora".
- Sprint sem setor no pedido herda o setor primário de quem cria; se essa pessoa não tem setor, a criação é **recusada** em vez de cair no balde padrão.
- **Fecha sozinha por data.** O agendamento é feito na gravação; há uma varredura a cada 5 minutos como rede de segurança, e um comando no deploy que reagenda o que ficou órfão.
- Ao fechar, o trabalho pendente **segue** para a sprint de destino — sempre do mesmo setor. *(Mudou em dez/2026, ainda não lançado: antes o card era copiado.)*

### O card na virada da sprint *(mudou em dez/2026, ainda não lançado)*

**O card é um só.** O pendente é **movido** para a sprint de destino, com o mesmo número, e **o projeto vai junto, sem cadastro novo** (o projeto é um só em todas as sprints, e criar um de nome já existente traz o mesmo, com o histórico). O card concluído fica na sprint em que foi concluído, dentro do mesmo projeto: timeline, comentários, links, anexos, compartilhamentos, pontuação, itens fixados e pedidos de mudança de data continuam nele. Antes a virada criava uma cópia, e cada relação nova do card podia ficar para trás sem aviso.

**A sprint fechada não muda.** No fechamento o sistema registra, de cada card, o status, o responsável, a prioridade e as datas. A sprint encerrada continua mostrando e contando quem passou por ela, no estado em que saiu, só para leitura. O card guarda o histórico das sprints por onde passou.

**Entregas não mudam.** A entrega conta na sprint em que o card está quando é concluído; quem seguiu adiante não tinha sido concluído, então não há contagem em dobro. Reabrir um card concluído o leva para a sprint em andamento, e o registro da sprint em que concluiu permanece.

**O projeto segue de sprint em sprint até ser arquivado**, concluído ou não. Arquivar exige nenhum card em aberto nas sprints abertas; desarquivar traz o projeto de volta a partir da sprint em andamento.

**Arquivar é não seguir adiante, sem apagar o que foi feito.** O projeto continua, marcado como arquivado, na sprint aberta em que tem card concluído ou inviabilizado, e esses cards seguem contando na sprint, no painel, nas métricas e nos relatórios. Ele não vai para a próxima sprint. Enquanto arquivado, não recebe card novo, não tem card reaberto e não tem reabertura aprovada.

Na tela da sprint, as colunas vão do projeto com mais cards naquela sprint para o com menos; empate segue o nome.

**Gerenciar Projetos**, nos Atalhos Rápidos da sprint, tem as abas *Todos* (os projetos que existiam na sprint escolhida, inclusive os arquivados depois, marcados com "Arquivado em") e *Arquivados*, com busca por nome. Arquivar e desarquivar pedem a permissão de ações em massa em projetos; o **+ Projeto** segue a mesma regra do botão da tela. Projetos de sistema não aparecem.

**Aprovações (N)**, também nos Atalhos Rápidos, aparece para quem avalia demandas, demandas de processos, datas ou reaberturas e mostra o total pendente nas quatro abas. Cada pedido novo avisa no sino quem pode decidi-lo, e o clique no aviso abre o painel na aba certa. Aceitar uma demanda é escolher a sprint, o projeto e o responsável, vendo quando cada dev fica livre; ela vira o primeiro card, e outros podem ser criados junto *(v5.6.0)*. Recusar pede confirmação.

**Capacidade** (menu **Capacidade**, todos veem; o calendário é só leitura, e os cards das abas de baixo abrem num diálogo com os dados, o log, a troca de responsável e o atalho para o card completo). O calendário mostra um dev por linha e um dia útil por coluna: os dias da Sprint escolhida ou, sem sprint, os próximos 7 dias úteis (feriados fora). O card ocupa o intervalo da **data prevista**; se não tiver, o que está em andamento vai do início real até a data prevista ou de entrega. Em andamento (desenvolvimento, pendências, homologação) aparece cheio; a desenvolver, vazado. Cor pela prioridade. Cards do mesmo dev que se sobrepõem ficam em linhas separadas, e card com pedido de mudança de data pendente leva o selo "Mudança pendente". **Livre em** tem três estados, em ordem de prioridade: **Em atraso** (vermelho) quando o dev tem card aberto com prazo já vencido, com a contagem dos vencidos, porque card aberto não é card terminado; **uma data**, o primeiro dia útil depois do último fim entre **todos** os cards abertos do dev (não só os filtrados); e **Livre** (verde) quando não há nada aberto com data. "N sem data" conta os cards que não têm intervalo, que por isso não são desenhados nem entram nessa conta. O **período** do calendário é escolhido num seletor: semana atual (segunda a sexta), próximos 7 dias úteis (o único com setas), próximos 15 ou 30 dias corridos e sprint inteira (a escolhida no filtro Sprint ou a em andamento; a sprint sistêmica, de ~100 anos, nunca vira calendário, e nenhum calendário passa de 60 dias). **A tela abre com o filtro Sprint na sprint atual e o período em semana atual**; o filtro de Sprint recorta os cards como os demais e só define os dias no período "sprint inteira"; nos períodos maiores todos os dias aparecem de uma vez. A cor do card é a prioridade; prioridades antigas pintam como a atual mais próxima (Absoluta e Alta como Urgente, Média como Prioridade BWA, Baixa como Demais Pedidos). Filtros: Sprint, Responsável, Projeto, Área, Tipo, Prioridade e Solicitante. Só entram devs (quem executa o trabalho, por permissão) ativos; card de projeto de sistema e cópia antiga em sprint encerrada ficam de fora. Abas abaixo: **Backlog** (sem responsável, por prazo do solicitante e depois prioridade), **Suporte** (chamados abertos ou em andamento), **Cards dos devs** (sem data prevista primeiro, depois o prazo mais próximo) e **3ª sprint** (card aberto que já passou por duas sprints). O seletor de Dev vale em todas menos o Backlog. O calendário em si não grava nada.

**Encaixe de card** (botão **Encaixar card**, painel abaixo do calendário; qualquer um que cria card). Nada é gravado até **Confirmar encaixe**: cada mudança só pede uma simulação ao servidor, e o calendário desenha o card novo e os empurrados (↻). Campos: os do Criar Card, **sem** arquivos, links adicionais e formulário de feedback (completados depois, no card); Status, início e as datas vêm do modo, e a pessoa escolhe a data de fim. **A duração sai das datas**: dias úteis do início (hoje, ou o dia onde o card foi solto) até o fim escolhido; não há campo de esforço. Modos: **Encaixar agora** (início hoje, datas **reais**, status Em Desenvolvimento, empurra os cards do dev); **Em paralelo** (início hoje, datas reais, linha nova, ninguém é empurrado); **Na fila do dev** (início no dia útil seguinte ao último card do dev, datas **previstas**, status A Desenvolver, ninguém é empurrado; a duração conta de hoje até a data de fim escolhida). **Regra do empurrão**: cada card do dev que ainda não terminou anda a duração do card novo, em dias úteis. O que ainda não começou anda inteiro (início e fim); o que já está em curso mantém o início e só tem o fim adiado. Sugestões: **Fica livre mais cedo** (o dev cuja entrega na fila é a mais próxima, sem empurrar ninguém) e **Menor impacto** (o dev em que encaixar agora empurra menos cards; empate por menos dias de atraso somados). **Desempate das duas:** quem tem menos cards vencidos (aberto com prazo no passado não é dev livre), depois quem tem menos cards abertos no total, **com ou sem data**, e por último o id, só para o resultado ser estável; cada sugestão mostra essa carga e os dois próximos da fila. Sem isso, todo dev sem card datado empatava e o de menor id era sempre o sugerido. Arrastar o card no calendário mostra o card acompanhando o ponteiro (dizendo o modo e o dia que está sob ele) e, em cada dev, uma **grade de dia × modo** **invisível** (só a zona sob o ponteiro se destaca): três faixas, **Encaixar agora**, **Em paralelo** e **Final da fila** (uma célula só, depois do último card do dev), com uma coluna por dia nas duas primeiras. Na borda de cada card há ainda as zonas **antes** (começa no dia em que o card começa; ele e os seguintes andam) e **depois** (começa no dia seguinte ao fim dele; só os seguintes andam); durante o arrasto os cards voltam ao lugar real, para a zona ficar sobre o card que se vê. O card novo é desenhado na linha onde cabe, ao lado dos outros, e ganha linha própria só quando se sobrepõe a um card ou cai fora dos dias mostrados (marcador âmbar que diz "fora da sprint", quando passa do fim dela, ou "fora dos dias mostrados"). Soltar escolhe o dev da linha, o modo da faixa e o dia da coluna (hoje ou antes é o encaixe comum; dia futuro começa nele, com datas previstas, mantendo a duração) e recalcula na hora; soltar fora da grade, ou apertar Esc, não muda nada. Os cards empurrados **não passam pela trava de datas** (RF2): quem muda é o encaixe, e cada um ganha linhas "Encaixe" no log, com o motivo e "Automático" em *Aprovado por*. O servidor refaz a conta ao confirmar e não aceita datas nem status do pedido; cria o card e empurra os outros numa transação só (erro em qualquer parte desfaz tudo). **Limitações**: o painel não tem arquivos, links adicionais nem formulário de feedback; empurrar não considera a capacidade diária do dev nem o prazo do solicitante; o início escolhido ao arrastar é um dia útil exato (fim de semana vira o próximo útil).

**Card atrasado em andamento (Capacidade e empurrão diário).** Um card **em andamento** (desenvolvimento, pendências ou homologação) cujo prazo venceu segue ocupando o dev **até hoje**: a Capacidade o desenha até hoje ("venceu dd/mm · segue em andamento"), o "Livre em" e o encaixe contam esse tempo, e o dev continua "Em atraso". Card a desenvolver vencido não estica. **Uma vez por dia (08:00)** o sistema empurra as datas **previstas** dos cards do mesmo dev **a desenvolver** que têm data de início e/ou fim previstas, começariam enquanto ele ainda está preso e **não estão em paralelo** (paralelo = as datas se sobrepõem às de outro card do dev): vão para o primeiro dia útil livre, mantendo a duração, com cascata. Cada um ganha linha no log de mudanças e na linha do tempo, com o motivo e "Automático"; não passa pela trava de datas. Decisão de Robert (15/12/2026). **Limitações**: não avisa o responsável por notificação; não empurra card em andamento nem card sem data prevista.

**Indicadores das Métricas** (aba *Projetos e Cards*, topo; exige `view_metrics`). Filtros do topo: Sprint, Dev, período de **criação do card**, Área, Tipo, Prioridade, Solicitante e Contato. Todos os números partem do mesmo conjunto de cards (projeto de sistema fica de fora) e **valem para a página inteira** (aba *Projetos e Cards*): os gráficos antigos (cards por usuário, ranking, mapa de calor, consistência, cycle time, throughput, volume por área e métricas de projetos) leem o mesmo recorte, no navegador. Com uma sprint nos filtros, o escopo "por sprint" do ranking e da consistência passa a ser ela e o seletor local fica travado; os escopos de ano, mês e intervalo continuam valendo por cima, porque olham a data de **entrega**, e não a de criação. *Prazo ao solicitante em até 2 dias úteis*: cards cujo Prazo para o Solicitante foi preenchido até 2 dias úteis depois da criação ÷ cards criados, com a data de preenchimento vinda do **log de mudanças**; card com prazo mas sem linha de log (anterior ao log) não entra no numerador e é avisado à parte. *Alteração de prazo real* (início e entrega) e *previsto* (início e fim previstos): quantidade de solicitações, com aprovadas e recusadas, dos cards do recorte. *Encaixes*: cards criados por encaixe e cards empurrados (cada um conta uma vez). *Cards por projeto, área, tipo e prioridade*: barras (projeto, área e tipo mostram as 6 maiores e somam o resto em "Outros"; o projeto soma as cópias do mesmo nome entre sprints). A evolução é por sprint **atual do card**. Clicar numa barra abre a Tela de cards filtrada; clicar num número abre com os filtros do topo (não filtra "só os que cumpriram o prazo").

**Tela de cards** (menu **Cards**, todos veem). Uma tabela com todos os cards, uma coluna por campo, ordenação ao clicar no cabeçalho e 50 por página. Filtros: busca por nome, Projeto, Sprint, Status, Área, Tipo, Prioridade, Responsável, Solicitante e Contato (os dois por trecho do nome) e o período de cada data (criação, início real, entrega, início previsto, fim previsto, prazo para o solicitante). Filtrar e ordenar acontece no servidor. **Exportar** baixa em Excel ou CSV **todos** os cards do filtro, e não só a página da tela. Clicar na linha abre os dados do card e, para quem tem a permissão do log, o log de mudanças dele. Card **finalizado ou inviabilizado** com Área, Tipo ou Prioridade antigos pode ser reclassificado ali, só com as opções novas (RF8); card em andamento muda pelo próprio card. Os filtros mostram também os valores antigos. Não tem filtro por Sprint "em aberto" nem salva filtros.

**Datas travadas.** Início, prazo de entrega e as datas previstas de início e fim travam depois de salvas; o primeiro preenchimento é livre. A mudança é pedida dentro do card, com a nova data e o motivo (obrigatório). Pedido de quem aprova mudanças de data vale na hora e o log registra "Automático"; o dos demais fica pendente, o card mantém a data antiga e mostra "Mudança pendente". Aprovada, a data muda; recusada, nada muda e o motivo da recusa (obrigatório) fica na solicitação e no log. A aprovação mostra o Prazo para o Solicitante e avisa se a nova data de fim passa dele. Projetos de sistema ficam fora da trava, e cards que já têm data ficam travados no dia da publicação, depois do aviso aos responsáveis (`avisar_datas_travadas`). Dentro do card só se muda uma data por pedido, e um pedido por data de cada vez. **Card com pedido de data pendente não pode ser concluído** (decisão do dono do produto, o PRD não trata): o dev precisa esperar o supervisor aceitar ou recusar; a tela barra antes e o servidor também recusa. Pelo mesmo motivo, aprovar um pedido de card que já foi encerrado, ou que deixaria o fim antes do início, é recusado.

**Demandas recebidas.** A tela de Projetos saiu do menu (a rota antiga leva à Sprint). O **+ Card** tem o status *Demandas recebidas*, que abre o formulário da demanda; em **Minhas demandas** (Atalhos Rápidos, para todos) o autor edita ou retira a demanda que ainda não foi avaliada. Só o autor mexe na própria demanda; quem avalia usa Aprovações.

**Projeto aberto.** Abre com o filtro de **Sprint** na sprint atual do projeto (o X do filtro mostra os cards de todas as sprints; a escolha vale até sair do projeto) e tem também filtro de **Status**, exportação dos cards filtrados em Excel ou CSV, o **Dono** e o **Segundo dono** no topo ("Sem dono" quando não há) e o **Log do projeto**, em Opções. O log registra criação, edição de nome, descrição, gerente, desenvolvedor e data de entrega, arquivamento, desarquivamento, troca de Dono e Segundo dono, e cada card criado no projeto; vale para o projeto inteiro, em todas as sprints, e não se edita nem se apaga. O que aconteceu antes de a v5.0.0 existir não está no log. O log do card é a timeline que já abre com o card.

**Arquivar um projeto hoje não muda o passado:** as sprints encerradas continuam contando e listando o que ele fez nelas. **Emprestar uma sprint a outro setor** mostra os cards daquela sprint, não os das outras do mesmo projeto.

**Consequência:** telas que apontam para o card (por exemplo, prioridades de semanas passadas) mostram o estado **atual** dele, e não mais o de uma cópia parada.

**As cópias antigas continuam como estão.** O histórico delas é reconstruído por um comando (ver o Runbook), que deduz quais linhas eram o mesmo card por timeline ou anexo em comum, data de criação, nome com descrição, ou confirmação manual. Juntá-las numa linha só ainda não foi feito.

**As colunas acompanham.** O projeto que avança mantém as próprias etapas. Quando os cards entram num projeto que já existia no destino, a etapa global é reaproveitada e a personalizada é **clonada com a mesma chave**. Sem isso, o projeto nascia com as seis etapas padrão e **todo card em etapa personalizada sumia da tela** — sem erro e sem log.

### Donos do projeto *(dez/2026, ainda não lançado)*

Cada projeto pode ter um **Dono** e um **Segundo dono**, pessoas diferentes, definidos por quem tem `manage_donos_projeto` (supervisor e administrador). Os donos acompanham o projeto na virada. Projetos internos do sistema ficam sem dono.

### Card

- O instante em que entra em desenvolvimento é gravado quando o status muda, e zerado se volta para "a desenvolver".
- Mover para etapas adiante exige dados obrigatórios preenchidos — a tela avisa antes, apontando o campo que falta.
- **Atraso é derivado**, nunca gravado: guardado, estaria errado no dia seguinte.
- Pendência tem motivo escrito, e é o motivo que aparece no Daily Mode. Ele vive no histórico do card.

#### Campos novos do card *(PRD de dez/2026 — implementado, ainda não lançado)*

- **Prioridade, Área e Tipo** têm listas novas (Prioridade: Urgente, Prioridade BWA, Melhoria com Ganho, Demais Pedidos; Área: RPA, Consulta, Painel, Sistema, Especialista, Automação; Tipo: 14 valores, com *Análise/Teste/Qualidade*). **Os valores antigos continuam gravados** nos cards que já existem, e **nenhum card é reclassificado automaticamente**: a API só aceita escolher valor da lista atual, e card antigo é atualizado por quem o desenvolve.
- **Solicitante** e **Contato** vêm do Portal BWA. Solicitante tem dois grupos: *Gestão* (só "Transformação Digital", fixo — não é setor do Portal, é subdivisão interna de Tecnologia) e *Setores* (os do Portal, com nome em maiúscula só na inicial, salvo siglas como TIC e BPO). Contato é qualquer colaborador ativo do Portal. No formulário de card e no encaixe, o Contato vem primeiro, e **escolhê-lo preenche o Solicitante com o setor dele**; o campo continua editável, e contato sem setor não preenche nada. Abrir um card não muda o que está gravado. O card guarda o **identificador e o nome** escolhidos, então continua legível se o Portal mudar. O setor de sistema "Monitoramento de Feedbacks" **não aparece** na lista (ele não existe no Portal).
- **Datas previstas** (início e fim; fim não pode ser antes do início — constraint no banco) e **Prazo para o Solicitante** são opcionais. O prazo só é alterado depois de salvo por quem tem `edit_prazo_solicitante` (cargo supervisor; admin recebe pelo backend). Na criação qualquer um o preenche.
- **Quando os campos são exigidos.** Card **novo**, criado por uma pessoa: sempre. Card **existente**: só ao ser salvo numa etapa de trabalho (Em Desenvolvimento, Parado por Pendências, Em Homologação). A Desenvolver, Finalizado e Inviabilizado não exigem. **Cards de projeto de sistema** (`is_system`: fluxo de feedback, Suporte) são isentos, porque não há uma pessoa para escolher o solicitante. **A demanda nova é a exceção** *(v5.6.0)*: exige os cinco campos na criação, porque vira card comum no aceite. A isenção segue o projeto onde o card está: ao ser levado a um projeto normal, a regra comum passa a valer.
- **Inviabilizar exige motivo.** Mover um card para Inviabilizado pede um motivo, que vai para o log. Em movimentação **em massa** (remover uma coluna movendo os cards, ou `kanban-config/move-cards`) o motivo é **único para o lote** e vale para todos os cards. Projeto de sistema é isento.

#### Log de mudanças do card *(ainda não lançado)*

- Toda alteração de campo do card grava **uma linha**: quando, quem, campo, valor anterior e novo, tipo de data (real ou prevista), ação, motivo e quem aprovou. A linha é gravada **na mesma transação** da mudança: se uma falhar, nenhuma é gravada.
- **Imutável**: não se edita nem se apaga, nem pelo `/admin`, nem por SQL — há um gatilho no banco. O log guarda o número **e o nome** do card e do usuário, para sobreviver à exclusão dos dois.
- Só quem tem `view_card_log` lê (cargo supervisor; admin pelo backend). **Não há tela própria**: o PRD manda mostrá-lo ao abrir o card na futura Tela de cards (RF7). Hoje só existe a rota `GET /api/cards/<id>/log-mudancas/`.
- O histórico antigo foi importado com a ação "Histórico importado". **A Timeline do card ainda lê a tabela antiga (`CardLog`)**, que continua sendo escrita; trocá-la para o log novo ficou para depois, porque o texto que ela mostra vem de lá.
- **O que não gera linha**: escritas em massa que não passam pelo `save()` do card. Foram cobertas a movimentação em massa do kanban e a desatribuição por conta desativada; **ficam de fora** o fluxo de feedback (status de cards de sistema), os comandos de manutenção e a mudança de setor em massa.

### Prazo: entregue no prazo ou fora dele

**O prazo é marcado em minutos; a entrega é registrada em segundos.** O seletor
de data só permite escolher hora e minuto, e grava os segundos como zero; a
conclusão é o instante exato do clique. Medido no banco: **1074 de 1074** prazos
terminam em segundo zero, e **0 de 902** conclusões terminam.

Por isso o prazo **"18:30" vale até 18:30:59**. Comparar os dois cruamente
marcava como atrasado quem entregou dentro do minuto combinado — eram quatro
cards, errados por 12 a 35 segundos, todos exibindo na tela exatamente o mesmo
horário do prazo.

**A mesma tolerância vale para o card ainda aberto.** O prazo responde a duas
perguntas — "foi entregue atrasado?" e "o prazo já venceu?" — e por uma versão
elas usaram réguas diferentes: a entrega ganhou o minuto, o selo "Fora do prazo"
não. Dava uma contradição de 59 segundos, observável na tela: às 18:30:30 o card
aparecia atrasado e, concluído às 18:30:40, era gravado como entregue no prazo.

A regra vive em **um lugar só** (`apps/projects/prazo.py`, espelhada em
`frontend/src/lib/prazoDoCard.ts`) porque estava espalhada por treze lugares:
o ORM das métricas de sprint, os geradores de relatório, o frontend, a
notificação de atraso e o quadro da sprint. Consertar um faria as telas
discordarem entre si, o que é pior que o erro original.

**E era pior que "espalhada": em dois lugares a comparação respondia outra
pergunta.** O selo "Atrasado" do quadro da sprint, para card já entregue,
comparava o *prazo* com o fechamento da sprint em vez de olhar *quando a
entrega saiu* — e acertava o rótulo ao contrário. Medido: dos 902 cards
entregues com prazo, marcava 28 que não atrasaram e deixava sem selo os 100 que
atrasaram, **zero acertos em comum** com o número das Métricas. A coluna de
dias do relatório de Gargalos contava por subtração crua enquanto a coluna
equivalente do Backlog usava a regra.

A lição que ficou registrada em `apps/reports/tests_prazo_nos_geradores.py`: um
teste que cobre a regra não cobre quem a chama. A primeira correção trocou o
filtro de um gerador e esqueceu a coluna do mesmo arquivo, e todos os testes
da regra continuaram passando.

**Auditoria de 17/09/2026, sobre os 1.455 cards da base:** 902 têm prazo e
conclusão (802 no prazo, 100 atrasados), 165 estão em aberto com prazo (153
vencidos) e os demais não têm prazo gravado, ficando fora da pergunta. Não há
coluna de atraso nem tabela de métricas agregadas em nenhum lugar do sistema, e
banco e código concordam card por card nos dois lados — o que significa que
mudar a regra reclassifica o histórico inteiro na próxima leitura, sem recálculo
e sem migração.

**Um caso que a regra não resolve, e nem deveria:** dois cards têm prazo
anterior à própria data de início (cadastro retroativo). Contam como atrasados,
porque o prazo realmente passou. Não é defeito da comparação, é o dado.

### Prioridades

- **Da semana**: definidas por quem supervisiona, com horário-limite configurável e fechamento da semana.
- **Do dia**: derivadas em tempo de consulta do que está em andamento nas sprints ativas, mais o que foi finalizado hoje. Não há nada persistido de "prioridade do dia".
- **Daily Mode**: existe só na aba do dia, conduz uma pessoa por vez e não sobrevive a sair da tela — é estado de uma reunião, não preferência.

### Avisos de prazo do card

- Quatro tipos de aviso, por card: vence em 24 h, em 1 h, em 10 min (cada um dispara numa janela de ±10 min e uma vez por card) e **atrasado**. Vão ao responsável e ao gerente do projeto; cada pessoa liga ou desliga cada tipo nas preferências.
- **Só cards de sprint ativa** geram aviso. Antes (corrigido em dez/2026, ainda não lançado) a tarefa varria cards de **todas** as sprints e o aviso de atraso era refeito a cada 2 horas: na base de produção de 09/12/2026 havia **239.164** avisos de atraso não lidos, um mesmo card chegou a **3.128**, e 195 dos 201 cards atrasados estavam em sprint já finalizada. Agora o aviso de atraso sai **no máximo uma vez por dia** por card.
- A migração `projects.0069` marcou como **lidos** (não apagou) os avisos de prazo de cards de sprint finalizada. No banco local, partindo da cópia de produção, restaram 177 não lidos.
- **Quem desligar o worker perde a janela:** se o Celery ficar parado durante os ±10 min, o aviso daquele momento não é recuperado.

### Geek Day

- Uma única fila e um único ciclo para todos. Quem tem `manage_geekday` escolhe, pelo botão *Quem participa*, quem **não** entra na roleta; o padrão continua sendo ativo, não-admin e com `view_content`. Tirar alguém vale para os próximos sorteios e **não muda o histórico**.
- A unificação moveu o setor Tecnologia para o grupo Geek Day e levou os sorteios dele para o ciclo corrente, mantendo as datas. A API de grupos ficou **só de leitura**.

### Feedback pós-entrega

- O pedido nasce quando um card marcado para isso é concluído.
- **Trinta dias depois, é promovido automaticamente** e o link fica disponível. Sem e-mail no sistema, o prazo virou o gatilho, e o link é enviado à mão.
- A rota é **anônima**: quem tem o link responde. Token inválido e já respondido devolvem a **mesma** tela, de propósito — para não confirmar a existência de um token.
- Rascunho fica no navegador de quem responde, para não perder o preenchimento.

### Suporte

- Chamados **nascem no portal externo**. Aqui se acompanha, movimenta, anexa resolução e registra timeline.
- Se o portal cai, **só o Suporte cai**: um disjuntor abre depois de três falhas de rede seguidas e responde na hora, sem segurar o servidor. Passados 30 segundos, uma sonda testa e o sistema **religa sozinho**.
- Erro HTTP do portal **não conta como falha** de rede: um 404 prova que há alguém do outro lado.

### Demandas

- Entram numa fila própria e podem ser **aceitas** (viram trabalho) ou **recusadas** (vão para um projeto de descartados e são encerradas).
- Recusar **não apaga**: a demanda sai das contagens de trabalho em aberto, mas continua no histórico.

### Demandas de processos (vindas do Portal)

Quando um card da Gestão de Demandas de Processos envolve Tecnologia, o Portal o marca como enviado e ele aparece aqui. Ele **não entra na fila de demandas a avaliar**: fica na aba própria, **Demandas de processos**, de Aprovações. A demanda **mora no Portal**, como o chamado de Suporte: não há cópia no BWA Tech.

Aceitar é criar o card: escolhe-se sprint e projeto e o formulário abre preenchido com o que veio. **A demanda só passa a aceita quando o card é salvo**, e se o Portal não gravar o aceite o card também não é criado. Vale a primeira resposta, então duas pessoas não criam dois cards. Área, prioridade, responsável e datas não são presumidos. **Recusar exige justificativa**, porque quem enviou está em outro sistema e não teria como perguntar.

Depois de aceita, o card de origem no Portal mostra o **status** e o **prazo** (data final prevista) do card daqui.

### Transformação Digital *(v5.6.0)*

A TD não trabalha em sprint: uma iniciativa leva meses. Por isso o projeto dela é **contínuo, fora de qualquer sprint**, e não aparece no quadro da sprint, no painel nem nos avisos de atraso.

- **O funil:** Entrada, Triagem, Fila priorizada, Em Descoberta, Em Validação, Em Especificação, Passagem para Dev, Em Desenvolvimento, Homologação, Implantado e Valor confirmado. **Inviabilizado** é a saída, exige motivo e só reabre na Entrada.
- **Cada etapa exige campos para sair.** Arrastar, trocar o Status ou apertar Avançar dão a mesma resposta, porque quem decide é o servidor. Pular etapas soma as exigências de todas as puladas; voltar é livre, menos para uma etapa automática que os cards dos devs já cumpriram. A lista está na aba **Etapas e regras**.
- **A descoberta tem limite** (configurável). Com o limite atingido, ninguém sai da Fila.
- **Pontuação** = (Valor + Urgência + Risco) ÷ Esforço × Confiança. Ela ordena a Fila e sugere a prioridade; uma prioridade trocada à mão não volta a ser sugerida. "Prioridade BWA" nunca é sugerida.
- **Bloqueio não é etapa.** O card bloqueado fica onde está, com motivo, de quem depende e desde quando; não avança, mas pode voltar ou ser inviabilizado.
- **Pendência** só trava a passagem para os devs, e só quando marcada como bloqueante. **Item do checklist** desconsiderado exige justificativa.
- **Card dos devs é outro card**, ligado por vínculo. "Passagem para Dev" sai quando um vinculado começou; "Em Desenvolvimento", quando todos terminaram.
- **Horas medidas em zero valem como medição**; vazio não vale.
- **Todos veem; só quem tem `manage_transformacao_digital` altera.** Os outros caminhos de edição de card recusam os da TD.

**A passagem para os devs:**

- Confirmar a passagem **cria a demanda** em Aprovações. A TD e a Tecnologia não digitam nada de novo: o card dos devs herda descrição, solicitante, prioridade, prazo e links, e os dados de negócio são lidos do card da TD na hora, nunca copiados.
- O **Contato** desses cards é o *Contato da TD*, escolhido uma vez em **Etapas e regras**, porque é ele quem recebe o formulário de feedback. Sem ele, ninguém passa.
- **Passagem para Dev e Em Desenvolvimento são automáticas**: ninguém avança o card à mão a partir delas. Bloqueio e demanda sem resposta seguram o avanço; ao soltar, o card alcança os devs.
- **Devolver exige motivo**, e o card volta para Em Especificação. O que foi **direto da Triagem** (bug, ajuste pequeno) volta para a Triagem.
- Card dos devs **inviabilizado** não conta como começar nem segura a conclusão; só inviabilizados também não concluem.
- **Apagar** um card dos devs vinculado registra na timeline da TD quem apagou e reavalia a etapa: se os que sobraram estão concluídos, a TD vai para Homologação. O card da TD e a demanda à espera de resposta não se apagam; as saídas são Inviabilizar e recolher.
- Card dos devs **reaberto** com a TD em Homologação **não a faz voltar**: a timeline registra e a TD é avisada.
- **Abrir correção**, em Homologação, cria um Bug vinculado sem passar por Aprovações, e ele não impede o Implantado.
- Enquanto espera resposta, a demanda da TD só pode ser aceita, recusada ou recolhida; ninguém a edita nem exclui.

**Acompanhamento:**

- **Visão geral** é a aba de entrada, com Resumo, Valor, Fluxo e Riscos. Todo número leva aos cards que o formam. **Ganho em andamento** soma o estimado dos cards ativos; **ganho realizado** soma só as horas medidas, porque estimativa de card implantado não é resultado.
- **Tempo por etapa** sai do percurso gravado a cada movimento. Cards que já existiam antes da tela só têm percurso da migração em diante.
- **Revisão do ganho:** o card em Implantado sem horas medidas fica com a revisão de 30 e, depois, a de 90 dias em aberto, contadas da data de implantação.
- **Lembretes ao Líder TD**, uma vez por dia: pendência bloqueante aberta há **mais de 7 dias**, card há **mais de 14 dias** na mesma etapa (menos em Implantado, onde o que se espera é a medição) e revisão a partir de 30 e de 90 dias. Cada situação avisa **uma vez**; se o fato muda (nova etapa, nova data), volta a valer. Card encerrado não gera lembrete.

### Score: quem pode receber nota

O Score dá valor ao **card entregue**, por uma fórmula de critérios com peso e
sinal que o supervisor configura na própria tela.

**Até 28/09/2026 o seletor recusava exatamente o card entregue.** A regra escrita
era "não faz sentido pontuar algo concluído", e o efeito era o oposto do que a
tela promete: pontuar virava algo que alguém tinha de *lembrar* de fazer antes de
concluir, porque no instante da conclusão o card saía da lista e não voltava
nunca. Medido quando isso mudou: **132 cards entregues na sprint vigente estavam
fora do alcance, contra 59 dentro.** A documentação já descrevia o Score como
"pontuação dos cards entregues" — ela estava certa e o código não.

O que o seletor oferece hoje:

| Entra | Não entra |
| --- | --- |
| Qualquer status em aberto | **Inviabilizado** — trabalho declarado inviável não tem valor de entrega a medir |
| **Finalizado** | Card de sprint **encerrada** ou expirada |
| | Card de projeto arquivado ou de sistema |

**Liberar o concluído NÃO abriu o histórico.** O recorte por sprint em andamento
ou planejada continua, e é ele que impede o seletor de virar a base inteira da
empresa numa requisição sem paginação — o mesmo motivo de o escopo por setor ser
reaplicado à mão naquele endpoint.

Finalizado e inviabilizado andam juntos em `CARD_STATUS_FECHADOS` no código, e
**aqui se separaram de propósito**: um entra, o outro não. É o tipo de par que
alguém "arruma" trocando pela constante e desfaz a decisão sem perceber, então há
teste fixando os dois.

### Score: o card que o score segue

O score é um julgamento sobre **o trabalho**, não sobre a linha de banco daquela
semana. Quando a sprint vira e o card atravessa, o score **acompanha o card
novo** — move, não duplica: duplicar faria a mesma nota aparecer duas vezes na
tela e contar duas vezes em qualquer soma.

Isso foi um defeito até 28/09/2026. O score ficava no card da sprint encerrada, e
como a tela lê o status ao vivo do card apontado, ela mostrava o status
**congelado no instante do fechamento**: cinco dos oito scores da base apontavam
para cards da Sprint 8.26, e quatro deles exibiam "Em Desenvolvimento", "Em
Homologação" ou "A Desenvolver" para trabalho já entregue na sprint seguinte.

Nada disso é gravado no score: sprint, status e responsável são derivados do card
apontado. Mover o ponteiro corrige os três de uma vez.

## 8. Integrações e dependências externas

Ver a tabela em [`../README.md`](../README.md). Em resumo: portal de chamados (a única integração crítica para uma tela inteira), Feriados API (degrada em silêncio), Postgres, Redis e o volume de mídia.

## 9. Critérios de aceite e validação

Em [`Criterios de Aceite.md`](Criterios%20de%20Aceite.md).

## 10. Riscos

| Risco | Impacto | Estado |
| --- | --- | --- |
| Segredos no histórico do git | Senhas de banco, Redis e portal expostas a quem tiver o repositório | **Aberto** — rotacionar não resolve o histórico |
| Ligar o escopo por setor | Usuários no balde padrão passariam a ver feedbacks de toda a empresa, com a URL pública junto | **Dormente** — acorda com a flag |
| Token do WebSocket na query string, sem validação de expiração | Vaza em log de proxy; socket aberto sobrevive ao token | **Aberto**, registrado no código |
| Arquivos de mídia sem autenticação | Quem tiver o link abre o anexo | **Por design**, com nome não-adivinhável |
| `permission_classes` em `@action` substituindo a da classe | Cinco endpoints aceitam `view_metrics` sem o piso de leitura | **Aberto** |
| `/api/suggestions/` sem piso de leitura | Qualquer autenticado lê e escreve sugestões | **Aberto** |
| Acoplamento por nome literal de projeto | Renomear no admin cala notificações em silêncio | **Aberto** |
| Frontend sem teste de tela | Só a lógica pura é testada (`vitest`); regressão de interface só aparece em produção | **Aberto** |
| Log de mudanças não cobre toda escrita em massa | Feedbacks, comandos de manutenção e mudança de setor em massa alteram cards sem deixar linha | **Aberto**, registrado em Arquitetura §12 |

## 11. Observabilidade

- **Logs**: da aplicação, pelo container. Falhas de tempo real e de agendamento são registradas e engolidas de propósito — a escrita já aconteceu e não pode ser desfeita porque o WebSocket caiu.
- **Healthcheck**: a imagem tem um, batendo em `/api/`.
- **Diagnóstico do portal**: comando próprio, com códigos de saída distintos para erro de configuração e erro de login.
- **O que não existe**: métrica agregada, alerta automático, rastreamento distribuído e painel de erros. O que se sabe de produção vem do log do container e do relato de quem usa.

---

## Divergências encontradas ao escrever este documento

A documentação dentro do repositório (`docs/`) está defasada em pontos concretos. Não corrigi nenhum deles — estão aqui para decisão:

1. **Versão e tamanho do formulário de feedback**: fontes diferentes falam em v2 e v3, e em 11 ou 12 perguntas. Conferir qual formulário está ativo no banco.
2. **Força de senha com três regras diferentes**: 8 caracteres com complexidade no backend, 12 no cadastro do frontend, e só o comprimento mínimo na troca de senha.
3. **`docs/09-testes.md`** afirma "~11.400 linhas em 24 arquivos"; o real hoje é **13.410 em 33**.
4. **`docs/08-infraestrutura.md`** ainda descreve o iniciador de desenvolvimento pelo nome antigo e não menciona o conjunto de `.bat` individuais.
5. **Comentários contraditórios sobre o `.env` entrar na imagem Docker** — o `Dockerfile` está certo: ele não é copiado.
