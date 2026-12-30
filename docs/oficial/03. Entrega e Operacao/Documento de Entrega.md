# BWA Tech — Documento de Entrega

> Para quem usa o sistema, não para quem o mantém. Escrito sobre a **v2.7.1**.

---

## 1. Visão geral

O BWA Tech é onde o trabalho da equipe fica registrado: **o que está sendo feito, por quem, até quando e o que está travado**. Cada trabalho é um **card**, dentro de um **projeto**, dentro de uma **sprint** — um ciclo com data para começar e para terminar.

O que você registra ali vira, sem digitar nada a mais, as respostas que a gestão pede: quanto foi entregue, quem está sem trabalho atribuído, o que está atrasado e quanto tempo cada entrega custou.

## 2. O que ele faz e o que NÃO faz

### Faz

- Organiza o trabalho em sprints, projetos e cards, com quadros para arrastar entre etapas.
- **Fecha a sprint sozinha, na data marcada**, e leva o trabalho pendente para a sprint seguinte — com links, anexos, histórico e tudo mais.
- Mostra as **prioridades da semana** e as **do dia**, com um modo para conduzir a reunião diária uma pessoa por vez.
- Recebe os **chamados de suporte** do portal e permite acompanhá-los, movimentá-los e registrar a resolução.
- Gera o **link de feedback** do solicitante 30 dias depois da entrega.
- Produz **relatórios** em vários formatos e painéis de **métricas**.
- Dá **pontuação de valor** aos cards entregues, por uma fórmula configurável.
- Controla quem vê e faz o quê, por permissão.

### NÃO faz

- **Não manda e-mail.** Nenhum. Nem aviso, nem recuperação de senha, nem o link de feedback — este você copia e envia por WhatsApp.
- **Não abre chamado de suporte.** O chamado nasce no portal; aqui você acompanha.
- **Não avisa ninguém automaticamente** por fora do sistema. As notificações aparecem dentro dele.
- Não é acessível por cliente — a única página aberta é o formulário de feedback, por link.
- Não substitui controle de ponto, faturamento ou qualquer sistema de RH.

## 3. Como acessar e usar

Entre em **`https://tech.bwa.global`** com seu e-mail e senha.

O que você vê depende das suas **permissões**, não do nome do seu cargo. Cargos são criados pela equipe de tecnologia e podem se chamar qualquer coisa; o que vale são as permissões que eles carregam.

**Conta nova começa sem permissão nenhuma.** É preciso pedir acesso — a página de Suporte fica propositalmente aberta para que alguém sem acesso ainda consiga pedir.

**Guarde o código de recuperação** mostrado no cadastro. Como o sistema não manda e-mail, é ele que recupera sua conta se você esquecer a senha.

### As telas

| Tela | Para quê |
| --- | --- |
| **Painel** | O resumo do dia: o que está em desenvolvimento, quem está sem card, números da sprint |
| **Sprints** | Criar, editar e finalizar ciclos; ver as planejadas e as encerradas |
| **Quadro da sprint** | O trabalho do ciclo, com os **projetos como colunas**. Em **Gerenciar Projetos** se vê quem existia em cada sprint, se arquiva e desarquiva; em **Aprovações** se decidem demandas, demandas de processos (vindas do Portal), datas e reaberturas *(dez/2026, ainda não lançado)* |
| **Capacidade** | Calendário de cada dev por dia útil, com "Livre em", as abas Backlog, Suporte, Cards dos devs e 3ª sprint, e o botão **Encaixar card** (três modos, sugestões e arrastar) *(dez/2026, ainda não lançado)* |
| **Transformação Digital** | O funil da TD, da demanda ao ganho medido, com as abas **Visão geral**, **Iniciativas**, **Triagem**, **Bloqueios** e **Etapas e regras**. Todos veem; só quem tem a permissão de gerenciar altera *(v5.6.0)* |
| **Cards** | Todos os cards numa tabela, com filtro por campo, ordenação, paginação e exportação em Excel e CSV; ao abrir um card, o log de mudanças (para quem pode vê-lo) e a reclassificação dos encerrados *(dez/2026, ainda não lançado)* |
| **Projeto aberto** | Os cards do projeto, com o filtro de sprint já na sprint atual (o X mostra todas as sprints) e filtro de status, exportação, Dono e Segundo dono e o log do projeto. Alcança-se pela coluna do projeto na Sprint *(dez/2026, ainda não lançado; a tela de Projetos deixou de existir)* |
| **Quadro do projeto** | Os cards do projeto, com as **etapas como colunas**, arrastáveis |
| **Prioridades** | O que é prioridade da semana e do dia; o **Daily Mode** conduz a reunião |
| **Meus Afazeres** | Suas anotações e os cards que você fixou |
| **Pessoas** | Quem é quem e de quais projetos cada um é Dono ou Segundo dono; aba com os projetos sem dono *(donos: dez/2026, ainda não lançado)* |
| **Métricas** | Entrega, tempo e distribuição do trabalho; no topo, indicadores de prazo ao solicitante, pedidos de mudança de data, encaixes e cards por projeto/área/tipo/prioridade, com um bloco de filtros no topo que vale para a página inteira *(dez/2026, ainda não lançado)*; aba própria para Suporte |
| **Relatórios** | Nove relatórios, em vários formatos |
| **Suporte** | Os chamados vindos do portal |
| **Score** | Pontuação de valor dos cards entregues |
| **Geek Day** | O sorteio interno, com **uma fila única**. Quem tem permissão escolhe, em "Quem participa", quem entra no sorteio *(dez/2026, ainda não lançado)* |
| **Configurações** | Usuários, cargos, setores, **feriados** e permissões |
| **Perfil** | Sua foto, seus dados e sua senha |

## 4. O caminho de um trabalho

1. Alguém **cria uma demanda**, com Solicitante e Contato (ou um card direto, se tiver permissão).
2. Quem avalia **aceita** — escolhendo sprint, projeto e responsável, e ela vira um ou mais cards — ou **recusa**, e ela é arquivada sem sumir do histórico.
3. O card anda pelas **etapas** do quadro. Ao entrar em desenvolvimento, o sistema marca o instante — é daí que sai o tempo depois.
4. Para avançar em algumas etapas, **campos obrigatórios** precisam estar preenchidos. O sistema avisa antes, apontando qual falta. Um card **novo** exige Prioridade, Área, Tipo, **Solicitante** e **Contato**; um card **antigo** só passa a exigi-los ao ir para Em Desenvolvimento, Parado por Pendências ou Em Homologação, e fica livre em A Desenvolver, Finalizado e Inviabilizado *(dez/2026, ainda não lançado)*. Mover um card para **Inviabilizado** exige escrever o motivo.
5. Se travar, marque **pendência e escreva o motivo**. É esse texto que aparece na reunião diária.
6. Ao concluir, o instante da entrega é gravado. Se o card foi marcado para isso, **30 dias depois** nasce o link de feedback do solicitante.
7. Se a sprint fechar com o card ainda aberto, **o mesmo card segue para a próxima**, com o mesmo número. A sprint fechada continua mostrando como ele estava, só para leitura, e dentro do card aparece por quais sprints ele passou *(dez/2026, ainda não lançado)*.

## 5. Como interpretar o que você vê

- **"Prazo de Entrega"** é até quando o card deve ser entregue (antes se chamava "Data e Hora de Entrega"). Depois de concluído, aparece embaixo "Concluído em...", com "no prazo" ou "com atraso". **"Fim previsto"** é o planejamento, para o card que ainda não começou *(dez/2026, ainda não lançado)*.
- **Na sprint fechada, "→ Sprint X"** marca o card que seguiu adiante: o que se vê ali é o retrato de quando a sprint fechou.
- **"Atrasado"** é calculado na hora, comparando o prazo com hoje. Não é um estado que alguém marcou.
- **O prazo vale até o fim do minuto.** Se o prazo é 18:30 e a entrega saiu às 18:30 e 26 segundos, conta como **no prazo** — você só consegue escolher hora e minuto ao marcar o prazo, então cobrar os segundos seria cobrar uma precisão que a tela não oferece. A partir de 18:31, é atraso. **Vale igual para o card ainda em aberto:** às 18:30:40 ele não aparece como "Fora do prazo", porque uma entrega feita naquele instante contaria no prazo.
- **O SLA dos chamados é de 24 horas úteis** — sábado, domingo **e feriado** não contam. Um chamado aberto na sexta à tarde e resolvido na segunda de manhã está no prazo; se a segunda for feriado, o prazo corre para terça.
- **Nas métricas de Suporte, o mês é o da conclusão.** Um chamado aberto em setembro e resolvido em outubro conta em outubro. Os gráficos de abertura continuam contando pela abertura, e cada card diz no título qual data usa.
- **"Concluídos hoje"** usa o instante real da conclusão — não a última vez que o card foi editado. Um card entregue na terça e corrigido na quinta continua sendo entrega de terça.
- **"Usuários sem card"** mostra **quem executa**. Quem supervisiona não aparece: cobrar card de quem distribui card não diria nada.
- **Tempo de desenvolvimento** desconta fins de semana e feriados. Os feriados nacionais são calculados automaticamente — inclusive Carnaval, Sexta-feira Santa e Corpus Christi. Os estaduais, municipais e recessos da empresa são cadastrados em **Configurações → Feriados**; o que não estiver cadastrado lá conta como dia normal.
- **Os gráficos de "% entregue no prazo"** (em Métricas, nas duas abas) dizem no rodapé quantos itens ficaram **fora da conta** por não ter prazo ou data de conclusão. Um card sem prazo não é atrasado — ninguém disse quando ele vencia —, então ele não entra no percentual.
- **A coluna vazia no Daily Mode** fica translúcida de propósito — é sinal de que não há nada ali, não de erro.
- **O Score aceita card já entregue.** Você não precisa pontuar antes de concluir; pode fazer depois, com a entrega pronta à vista. **Todo card aparece na lista** — qualquer status, qualquer sprint. O que fica fora são os cards dos projetos internos do sistema (Sugestões, Suporte, Descartados), que não são trabalho entregue.
- **A lista de cards do Score carrega aos poucos**, conforme você rola. A busca, o filtro de responsável e o de sprint procuram em **todos** os cards, não só nos que já apareceram na tela.
- **A janela do card tem duas colunas.** À esquerda, o que descreve o trabalho: nome, descrição, links, feedback e arquivos. À direita, as propriedades, em dois grupos: *Classificação* (área, tipo, prioridade e status) e *Responsável e prazos*. O asterisco âmbar marca o obrigatório; depois de tentar salvar, o que falta fica com borda vermelha. Dois atalhos poupam a busca: **"Atribuir a mim"**, ao lado de Responsável, e **"Agora"**, ao lado da data de início — este some em "A Desenvolver", etapa em que a data de início fica sempre vazia.
- **No Painel, clique num card em desenvolvimento** para abri-lo direto na página do projeto — o mesmo destino das notificações. É um link de verdade: Tab e Enter funcionam, e Ctrl+clique abre em nova aba.
- **No Score, clique no card** para ver os detalhes sem poder alterar nada. O botão no rodapé abre **aquele card** direto no quadro do projeto, que é onde se edita.

## 6. Boas práticas de uso

- **Escreva o motivo da pendência.** Sem ele, a reunião vê "parado" sem saber por quê, e alguém vai ter que perguntar.
- **Preencha o prazo.** É dele que saem o aviso de atraso e boa parte dos relatórios.
- **Anexe no card, não no chat.** O anexo atravessa a virada da sprint; a mensagem, não.
- **Não renomeie projetos de sistema** (como "Sugestões"). Algumas regras ainda dependem do nome, e renomear cala avisos em silêncio. Se precisar, fale com a Tecnologia.
- **Ligue "Gerar formulário de feedback"** nos cards em que a opinião do solicitante importa — é o que faz o link nascer depois. Ligar não gera nada na hora: o link aparece no card depois da entrega do projeto.

## 7. Limitações conhecidas

- **O selo "Atrasado" da foto de um card que seguiu para outra sprint usa o fechamento AGENDADO da sprint**, porque o sistema não registra a data real em que a sprint foi finalizada. Finalizada antes da data agendada, um card com prazo entre o clique e a data agendada é julgado como se tivesse saído antes do prazo.
- **Nada chega até você por fora do sistema.** Sem e-mail, sem push. As notificações vivem dentro da plataforma.
- **O link de feedback é enviado à mão.** O sistema o disponibiliza; alguém precisa copiar e mandar.
- **Se o portal de chamados cair, a tela de Suporte para** — e só ela. Ela volta sozinha quando o portal voltar.
- **O Suporte só enxerga os 300 chamados mais recentes do portal.** A rota de listagem do portal corta nesse número quando não recebe o e-mail de quem abriu, e ignora os filtros que mandamos; chamado mais antigo que isso não aparece na tela nem nas métricas. A correção está em PR no portal (`status`, `tipo_id`, `limit`, `offset`) e, depois de publicada, exige uma mudança do nosso lado para usá-la. Não conferi quantos chamados existem além dos 300.
- **Solicitante e Contato dependem do mesmo portal** *(dez/2026, ainda não lançado)*. Se ele cair, o formulário usa a **última lista que deu certo** e avisa a data dela; só uma instalação sem nenhuma lista guardada fica sem poder preencher esses campos.
- **Cards antigos continuam com os valores antigos** de Prioridade, Área e Tipo até alguém reclassificá-los. Nada é alterado sozinho, e ao editar um card antigo numa etapa de trabalho o sistema pede os campos novos.
- **O prazo para o solicitante só pode ser alterado por quem tem permissão** (supervisor e administrador), depois que o card existe. Quem cria o card pode defini-lo na criação.
- **O histórico de alterações do card já é gravado, mas ainda não há tela para vê-lo** *(dez/2026, ainda não lançado)*. Quem tem a permissão de ver o log consulta pela API; a tela chega com a página de cards.
- **Cards copiados em viradas antigas ainda existem em cada sprint** *(dez/2026)*. O histórico os liga, mas nem todos os pares puderam ser comprovados, e os eventos das cópias muito antigas não aparecem na timeline do card atual.
- **Os avisos de prazo são só de cards da sprint em andamento.** O aviso de atraso sai no máximo uma vez por dia por card; os de 24 h, 1 h e 10 min saem uma vez cada.
- **Feriados estaduais, municipais e recessos precisam ser cadastrados** em Configurações → Feriados. Os nacionais não: são calculados. Um cadastro marcado como "repete todo ano" não precisa ser refeito.
- **A lista de feriados cadastrados hoje tem três datas:** 6 de janeiro (Dia de Santos Reis), 3 de outubro (Protomártires de Uruaçu e Cunhaú, estadual do RN) e 21 de novembro (Nossa Senhora da Apresentação, padroeira de Natal). **Recessos da empresa não estão lá** — se houver, alguém precisa cadastrar.
- **A tela se ajusta à largura do monitor.** Em 2560px ou mais ela fica exatamente como foi desenhada; em 1600px tudo — fonte, botões, espaçamento — fica em 85% do tamanho, como um zoom de 85% do navegador; entre os dois a redução é gradual, e abaixo de 1600 (notebook) fica nos 85%. Nessa faixa o **Ctrl + do navegador amplia menos do que o normal**, porque o zoom estreita a janela e a tela encolhe junto. Os gráficos das Métricas não encolhem por dentro: em 1600 o texto dos eixos fica proporcionalmente maior que o resto.
- Depois de uma atualização, uma máquina pode ficar com um pedaço da versão antiga. Fechar e reabrir o navegador resolve.

- **Na Transformação Digital, as etapas Passagem para Dev e Em Desenvolvimento andam sozinhas**, seguindo os cards dos devs vinculados. Se o card parou ali, confira se há card vinculado, bloqueio ou demanda sem resposta. Os lembretes da TD chegam pelo sino, uma vez por situação: não avisam de novo no dia seguinte.
- **Não anexe dados de clientes aos cards da TD.** DDO, PRD e amostras entram por link: anexo abre para quem tiver o endereço.

## 8. Dados e privacidade

- O sistema guarda nome, e-mail corporativo, foto de perfil e todo o histórico de trabalho de cada pessoa.
- **Ninguém é excluído.** Uma conta desligada é **desativada**: perde o acesso e os cards são desatribuídos, mas o histórico permanece — sem isso, o registro do que aconteceu ficaria com buracos.
- O **formulário de feedback é anônimo por design**: quem responde não tem conta e não vê nada da plataforma.
- **Anexos e fotos são acessíveis por quem tiver o link.** O endereço é impossível de adivinhar, mas não há uma segunda barreira. Não trate o link como confidencial.

## 9. Acessos e responsabilidades

| Quem | Responsabilidade |
| --- | --- |
| Quem executa | Manter o próprio card atualizado: etapa, prazo e motivo da pendência |
| Quem supervisiona | Prioridades da semana, avaliar demandas, fechar a sprint |
| Tecnologia | Contas, cargos, permissões, setores e a operação do sistema |

## 10. Suporte e solicitações

Pedidos de acesso, dúvidas e problemas: pela página de **Suporte**, que fica aberta mesmo para quem ainda não tem permissão.

Para mudanças no sistema, abra uma **demanda** (**+ Card**, status *Demandas recebidas*) — é a fila que a equipe de Tecnologia avalia.
