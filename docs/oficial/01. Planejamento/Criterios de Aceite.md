# Critérios de Aceite — BWA Tech

> Escrito sobre a **v2.7.1**. Estes critérios descrevem o comportamento
> esperado hoje; servem tanto para aceitar mudanças novas quanto para conferir
> que nada regrediu.
>
> Onde a verificação é automatizada, a suíte é citada. Onde não é — todo o
> frontend —, o critério é de **conferência manual**, e isso está dito.

---

## 1. Critérios funcionais (comportamento)

### Acesso e identidade

- [ ] Conta nova nasce **visitante, sem permissão nenhuma** e no setor padrão.
- [ ] Sem `view_content`, a pessoa não enxerga sprint, projeto nem card — **e também não aparece** em listas de "quem está sem card".
- [ ] Permissões do cargo e individuais **se somam**, em qualquer ordem.
- [ ] Editar as permissões de um cargo muda o acesso de todos os portadores **imediatamente**, sem novo login.
- [ ] Ninguém concede permissão que não possui, inclusive ao editar um cargo. Remover permissão nunca é bloqueado.
- [ ] Ninguém altera o próprio cargo — nem quem administra usuários.
- [ ] `DELETE` de usuário responde **405**. Desativar apaga os tokens e desatribui os cards; o histórico permanece.
- [ ] Cargos e setores de sistema **não podem ser excluídos**.
- [ ] A regra vale para **cargo de qualquer nome**: um cargo novo com `view_content` aparece nas listas de quem executa; um cargo novo com a permissão de gerenciar prioridades não aparece. *(Coberto: `tests_dashboard`.)*

### Sprint

- [ ] O setor tem **uma sprint em andamento**, mas pode ter várias planejadas na fila.
- [ ] Sprint criada sem setor herda o setor primário de quem cria; se essa pessoa não tem setor, a criação é **recusada**.
- [ ] A sprint **fecha sozinha** na data marcada.
- [ ] Finalizar sem sprint de destino responde **400 e não marca a sprint como finalizada**.
- [ ] Finalizar uma sprint já finalizada responde 200, sinalizando que já estava.
- [ ] A sprint de destino é sempre **do mesmo setor**.

### A virada da sprint *(mudou em dez/2026, ainda não lançado)*

- [ ] O card pendente é **movido**: mesmo número, mesmos campos, anexos, timeline e pontuação; só muda a sprint. Nenhum card é criado. *(Coberto: `tests_replicacao_sprint`, que compara o modelo inteiro e todas as relações.)*
- [ ] Card concluído ou inviabilizado fica na sprint em que estava.
- [ ] **Nenhum cadastro de projeto é criado** pela virada: o mesmo projeto aparece nas duas sprints, cada uma com os seus cards e totais. *(Coberto: `tests_projeto_sprint`.)*
- [ ] O projeto concluído segue para a sprint seguinte; o arquivado não. *(Coberto: `tests_projeto_sprint`.)*
- [ ] Projeto com card em aberto em sprint aberta não é arquivado, e a tela diz quais ficaram. *(Coberto no servidor: `tests_projeto_sprint`; a mensagem é manual.)*
- [ ] Arquivado com card concluído na sprint atual continua nela e conta no painel, nas métricas e nos relatórios; no fechamento fica no histórico e não segue. *(Coberto: `tests_projeto_sprint`.)*
- [ ] Projeto arquivado não recebe card novo nem tem card reaberto. *(Coberto: `tests_projeto_sprint`; a ausência do botão **+ Card** é manual.)*
- [ ] Desarquivar traz o projeto para a sprint em andamento. *(Coberto: `tests_projeto_sprint`.)*
- [ ] Arquivar o projeto depois não o tira das sprints encerradas, nem muda as contagens, métricas e relatórios delas. *(Coberto: `tests_projeto_sprint`, `tests_juntar_projetos`.)*
- [ ] Em **Gerenciar Projetos**, a sprint passada lista também o projeto arquivado depois dela, com "Arquivado em"; a aba *Arquivados* não depende da sprint; a busca ignora acento. *(Coberto o filtro: `projetoSprint.test.ts`; a tela é manual.)*
- [ ] Demanda, mudança de data e reabertura novas avisam no sino quem pode decidir, e não quem pediu. *(Coberto: `tests_aprovacoes`; o clique no aviso é manual.)*
- [ ] A demanda aceita vai para a sprint escolhida, mesmo que o projeto esteja em outra. *(Coberto: `tests_aprovacoes`.)*
- [ ] O botão **Aprovações (N)** soma as quatro abas e só aparece para quem avalia alguma. *(Manual.)*
- [ ] Data já salva (início, prazo de entrega, início e fim previstos) não muda por edição direta, nem pela API; o primeiro preenchimento é livre; voltar o card para A Desenvolver continua limpando o início; projeto de sistema não trava. *(Coberto: `tests_datas_travadas`; o cadeado na tela é manual.)*
- [ ] Pedido de mudança de data de quem aprova vale na hora e o log diz "Automático"; o dos demais fica pendente, o card mantém a data e mostra "Mudança pendente". *(Coberto: `tests_datas_travadas`; o selo é manual.)*
- [ ] Recusar exige motivo, que fica na solicitação e no log; aprovar mostra o Prazo para o Solicitante e avisa se a nova data de fim passa dele. *(Coberto no servidor: `tests_datas_travadas`; o aviso na tela é manual.)*
- [ ] `avisar_datas_travadas` conta (ensaio) e envia só a quem tem card aberto, de projeto comum, com data salva. *(Coberto: `tests_datas_travadas`.)*
- [ ] A Tela de cards (menu **Cards**) lista todos os cards, cada filtro afunila, o cabeçalho ordena (data vazia vai para o fim), a exportação traz todo o filtro e não só a página. *(Coberto no servidor: `tests_tabela_de_cards`; as colunas e a exportação: `tabelaDeCards.test.ts`; a tela é manual.)*
- [ ] A tela **Capacidade** mostra um dev por linha, os dias certos (sprint ou próximos 7 úteis), cards em paralelo em linhas separadas, "Livre em", "N sem data" e as quatro abas com os mesmos filtros. *(Servidor: `tests_capacidade`; a lógica de posição: `capacidade.test.ts`; a tela é manual.)*
- [ ] Card com pedido de data pendente não conclui (arrastando no quadro nem pelo formulário) até o supervisor aceitar ou recusar; depois de decidido, conclui. *(Servidor: `tests_datas_travadas`; a tela é manual.)*
- [ ] Encaixar card: os três modos dão início, fim e empurrados conforme o PRD, a simulação não grava nada, arrastar o card sobre um dev escolhe o dev, o modo e o dia e recalcula (as zonas são invisíveis e só a que está sob o ponteiro se destaca: faixas Encaixar agora, Em paralelo e Final da fila, uma coluna por dia, e "antes" e "depois" na borda de cada card, que encaixam o card entre eles), o card novo fica na mesma linha dos outros quando cabe no vão e em linha própria quando se sobrepõe ou cai fora dos dias mostrados, o texto diz se ele fica "fora da sprint" ou só "fora dos dias mostrados", confirmar cria o card e empurra os outros com linha "Encaixe" no log, e erro no card novo não empurra ninguém. *(Servidor: `tests_encaixe`; a tela é manual.)*
- [ ] Métricas: os indicadores novos respondem aos filtros do topo, o prazo de 2 dias úteis conta pela data do log, e clicar numa barra abre a Tela de cards filtrada. *(Servidor: `tests_indicadores`; lógica: `indicadores.test.ts`; a tela é manual.)*
- [ ] Abrir um card na Tela de cards mostra o log só a quem tem `view_card_log`; card encerrado com classificação antiga é reclassificado ali, só com as opções novas. *(Manual.)*
- [ ] A tela de Projetos não está no menu; o endereço antigo leva à Sprint; o projeto aberto continua com a Sprint marcada no menu. *(Manual.)*
- [ ] **+ Card** com *Demandas recebidas* cria a demanda; o autor a edita e a retira em **Minhas demandas**, e só ele. *(Manual.)*
- [ ] No projeto aberto, os filtros de Sprint e Status, a exportação (Excel e CSV) e o Dono e Segundo dono no topo. *(Coberto o filtro e as linhas da exportação: `projetoAberto.test.ts`; a tela é manual.)*
- [ ] Criar, editar, arquivar, desarquivar, trocar o Dono e criar card entram no log do projeto, com quem fez; o log não se edita nem se apaga; uma edição que não muda nada não gera linha. *(Coberto: `tests_log_projeto`.)*
- [ ] Depois da junção dos cadastros, cada sprint mostra os mesmos projetos, descrições, cards e totais. *(Coberto: `tests_juntar_projetos`; conferido nas 16 sprints da cópia da produção.)*
- [ ] Emprestar uma sprint não dá acesso aos cards de outras sprints do mesmo projeto. *(Coberto: `tests_projeto_sprint`.)*
- [ ] Criar um projeto de nome já existente no setor traz o mesmo cadastro. *(Coberto: `tests_projeto_sprint`.)*
- [ ] Apagar a sprint nova devolve o projeto à anterior, sem apagá-lo. *(Coberto: `tests_projeto_sprint`.)*
- [ ] A sprint fechada mostra **o mesmo** quadro, contagens e listas de relatório que mostrava antes de virar, mesmo depois de o card avançar na sprint nova. *(Coberto: `tests_replicacao_sprint`; o quadro e as contagens também foram comparados numa simulação sobre a cópia da produção.)*
- [ ] O projeto aberto com o filtro numa sprint fechada mostra também os cards que seguiram **no mesmo projeto**. *(Coberto: `tests_cards_por_sprint`; conferido numa simulação sobre a cópia da produção de 29/12/2026.)*
- [ ] A virada não notifica "Card Atualizado": mover o card não é edição de ninguém. *(Coberto: `tests_cards_por_sprint`.)*
- [ ] Na sprint fechada, o card que seguiu aparece marcado com o nome da sprint de destino e abre só para leitura, com atalho para o card atual. *(Manual.)*
- [ ] O card mostra o histórico das sprints por onde passou, e a timeline marca o fim de cada uma. *(Manual na tela.)*
- [ ] Reabrir um concluído não o tira da sprint em que concluiu.
- [ ] **Etapas personalizadas** continuam no projeto que avança, ou são clonadas com a mesma chave no projeto que os recebe — nenhum card pode sumir da tela por falta de coluna.

### Demandas de processos

- [ ] A demanda enviada pelo Portal aparece na aba **Demandas de processos**. *(Manual, de ponta a ponta.)*
- [ ] Quem gerencia projetos é avisado uma vez por demanda nova. *(Coberto: `tests_portal_demandas`.)*
- [ ] Aceitar abre o card preenchido e grava o aceite no Portal; se o Portal não gravar, o card não é criado. *(Servidor coberto em `tests_portal_demandas`; o preenchimento é manual.)*
- [ ] Recusar exige justificativa, que o Portal recebe. *(Coberto: `tests_portal_demandas`.)*
- [ ] Status e data final prevista do card aceito chegam ao Portal a cada mudança, e o Portal fora do ar não impede salvar. *(Coberto: `tests_portal_demandas`.)*
- [ ] Quem não gerencia projetos não chega às demandas. *(Coberto: `tests_portal_demandas`.)*

### Donos do projeto *(dez/2026, ainda não lançado)*

- [ ] Dono e segundo dono não podem ser a mesma pessoa (garantido também no banco).
- [ ] Só quem tem `manage_donos_projeto` altera os donos.
- [ ] A virada da sprint mantém os donos. *(Coberto: `tests_donos_projeto`.)*
- [ ] Na tela de Pessoas, cada um aparece com os projetos de que é dono, e a aba "Projetos sem dono" lista os que têm algum dos dois faltando. *(Manual.)*

### Card

- [ ] Ao entrar em desenvolvimento, o instante é gravado; ao voltar para "a desenvolver", é zerado.
- [ ] Avançar para etapa que exige dados obrigatórios **mostra um aviso apontando o campo que falta**, antes de qualquer outra coisa aparecer na tela. *(Manual.)*
- [ ] Atraso é **calculado na leitura** — nunca gravado.
- [ ] Concluir grava o instante da conclusão, e é ele (não a última edição) que define "concluído hoje". *(Coberto: `tests_daily_extras`.)*
- [ ] Pendência tem motivo escrito, e o motivo aparece no Daily Mode.
- [ ] Quem conclui **dentro do minuto do prazo** conta como entregue **no prazo**
      — o prazo "18:30" vale até 18:30:59. *(Coberto: `tests_prazo`.)*
- [ ] O minuto seguinte já é atraso: a tolerância é de um minuto, não "um
      pouquinho".
- [ ] **O card ainda aberto usa a mesma tolerância.** Às 18:30:30, um card com
      prazo às 18:30 **não** mostra "Fora do prazo" — se mostrasse, a tela
      estaria contradizendo o que a métrica gravaria se ele fosse concluído
      naquele instante. *(Coberto: `test_o_selo_da_tela_nao_contradiz_a_metrica`.)*
- [ ] A notificação de card atrasado e os relatórios que contam cards em aberto
      respeitam a mesma tolerância — nenhum deles compara o prazo por conta
      própria. *(Coberto: `PrazoVencidoDeCardAbertoTests`.)*
- [ ] A tela de Métricas (que conta pelo banco) e os relatórios (que filtram em
      memória) dão **o mesmo número** de atrasados. *(Coberto:
      `test_o_orm_concorda_com_o_python` e
      `test_o_orm_concorda_com_o_python_no_card_aberto`.)*
- [ ] Auditado em 17/09/2026 sobre os **1.455 cards** da base: banco e código
      concordam card por card, nos dois lados da regra, sem uma divergência.
- [ ] **O selo de atraso do quadro da sprint concorda com o das Métricas.** Ele
      julga o card pelo próprio prazo, não pelo fechamento da sprint. *(Coberto:
      conferência manual — o frontend não tem teste.)*
- [ ] **As duas colunas de "Atraso (dias)" do relatório de Gargalos usam a mesma
      fórmula**, e concordam com a coluna equivalente do Backlog. *(Coberto:
      `tests_prazo_nos_geradores`.)*
- [ ] Um teste que cobre a regra **não** vale como cobertura de quem a chama: os
      geradores têm suíte própria. *(Coberto: `tests_prazo_nos_geradores`.)*

**Campos novos e log de mudanças** *(PRD de dez/2026 — ainda não lançados)*

- [ ] Card **novo** sem Prioridade, Área, Tipo, Solicitante ou Contato é recusado, e a resposta aponta o campo. Card de projeto de sistema não é. *(Coberto: `projects.tests_campos_novos`.)*
- [ ] Card **antigo** (valores legados, sem solicitante) salva normalmente em A Desenvolver, Finalizado e Inviabilizado, e é **recusado** ao ir para Em Desenvolvimento, Parado por Pendências ou Em Homologação. Nenhum card é alterado sozinho. *(Coberto: `tests_campos_novos`.)*
- [ ] Mudar o Prazo para o Solicitante de um card existente sem `edit_prazo_solicitante` devolve 400; reenviar o mesmo valor não conta como mudança. Um cargo inventado, com a permissão, consegue alterar. *(Coberto: `tests_campos_novos`.)*
- [ ] Arrastar um card antigo para uma etapa de trabalho abre o aviso "Falta(m) dado(s)" listando só os campos novos; **X, Esc e clique fora cancelam** e o card fica onde estava; "Preencher agora" abre o formulário. *(Manual.)*
- [ ] Na Sprint, visão **Por status**: arrastar um card para uma etapa que o projeto dele não tem mostra o aviso e o card fica onde estava; Parado por Pendências e Inviabilizado pedem o motivo; Finalizado pede confirmação; card com dado faltando não se move e o aviso lista o que falta; card finalizado, inviabilizado ou de sprint finalizada não arrasta. Com tudo preenchido, o card **se move** (da 5.2.0 à 5.5.2 era recusado sempre; coberto por `tests_quadro_da_sprint`). *(Decisão coberta por `lib/arrastoPorStatus.test.ts`; a tela não é testada, a verificação é manual e **ainda não foi feita**.)*
- [ ] No projeto aberto com "Todas as sprints", a foto de um card que seguiu para outra sprint só leva "Atrasado" se o prazo vencia **antes do fechamento da sprint da foto**; card entregue no prazo não aparece atrasado ao lado da própria foto. Filtrar por responsável não deixa card de outra pessoa na coluna, e a foto não arrasta. *(Regra coberta por `lib/dateUtils.test.ts` e `lib/projetoAberto.test.ts`; a tela é verificada à mão e **ainda não foi**.)*
- [ ] Abrir um projeto pela Sprint mostra o filtro de Sprint já na sprint atual; o X mostra todas, e mover um card depois não desfaz essa escolha.
- [ ] No projeto aberto, **"Todas as sprints" mostra cada card uma vez** (sem a cópia antiga ao lado da versão atual); filtrando por uma sprint aparece a versão dele naquela sprint, e só nela. A abertura pede ao servidor só a sprint do filtro. *(Regra do servidor coberta por `tests_cards_por_sprint`; a tela é verificada à mão e **ainda não foi**.)*
- [ ] A página de Prioridades abre (dia e semana) com cards de vários devs, e o número de consultas ao banco não cresce com o número de cards. *(Coberto: `projects.tests_prioridades_view`.)*
- [ ] Escolher ou trocar o Contato preenche o Solicitante com o setor dele, que continua editável; limpar o Contato não limpa o Solicitante, e abrir um card não o altera. *(Regra de casar o setor coberta por `lib/setorDoContato.test.ts`; a tela é manual.)*
- [ ] Solicitante e Contato vêm do Portal; com o Portal fora do ar, o formulário usa a **última lista que deu certo** e avisa a data; sem nenhuma cópia, devolve 503. O Contato carrega 20 por vez ao rolar e **nenhuma resposta traz CPF, nascimento ou e-mail**. *(Coberto: `formularios.tests_portal_catalogo`; a rolagem é manual.)*
- [ ] Cada campo alterado de um card grava uma linha no log, com antes, depois, autor e tipo de data (real, prevista ou nenhum para o Prazo para o Solicitante). *(Coberto: `projects.tests_log_mudancas`.)*
- [ ] **Nenhum campo novo do `Card` escapa do log**: o teste compara o modelo inteiro contra o que o log cobre e falha até alguém decidir. *(Coberto: `test_nenhum_campo_novo_do_card_escapa_do_log`.)*
- [ ] O log não se edita nem se apaga: nem pela instância, nem pelo queryset, nem por SQL cru (gatilho do banco), nem pelo `/admin`. Apagar o card ou o usuário **não** apaga o log. *(Coberto: `ImutabilidadeTests`.)*
- [ ] Se a gravação da linha de log falha, **a mudança do card também não é gravada**. *(Coberto: `AtomicidadeTests`.)*
- [ ] Só quem tem `view_card_log` lê o log (`GET /api/cards/<id>/log-mudancas/`); quem não tem recebe 403; a rota só aceita leitura. *(Coberto: `ApiTests`.)*
- [ ] Mover um card para Inviabilizado **sem motivo** (ou só com espaços) devolve 400 e o card não muda; com motivo, o motivo vai para a linha de log do Status. Projeto de sistema é isento. Em movimentação em massa o mesmo vale, com **um motivo para o lote**. *(Coberto: `MotivoDeInviabilizacaoTests`, `LoteParaInviabilizadoTests`; a tela é manual.)*

**Avisos de prazo** *(ainda não lançados)*

- [ ] Card de sprint **finalizada** não gera aviso de prazo; o aviso de atraso sai **uma vez por dia**, e de novo no dia seguinte. *(Coberto: `projects.tests_avisos_de_prazo`.)*

**Geek Day** *(ainda não lançado)*

- [ ] Há uma fila só; desmarcar alguém em *Quem participa* o tira da roleta e da lista de disponíveis, sem apagar o histórico. *(Coberto: `geekday.tests_lista_unica`; a tela é manual.)*

### Prioridades e Daily Mode

- [ ] A aba do dia deriva do que está em andamento **mais** o que foi concluído hoje.
- [ ] O **Daily Mode existe só na aba do dia**; trocar para a semana o desliga, e o seletor some. *(Manual.)*
- [ ] Sair da tela desliga o Daily Mode — é estado de reunião, não preferência. *(Manual.)*
- [ ] Os cards mostrados são **os mesmos do quadro**, com as mesmas cores e etiquetas. *(Manual.)*
- [ ] Cada card parado mostra **o seu próprio motivo** — quem tem dois cards travados vê dois motivos distintos. *(Coberto: `test_dois_cards_parados_trazem_dois_motivos`.)*
- [ ] Card parado sem motivo registrado mostra "sem motivo registrado", e não um texto inventado.
- [ ] A coluna "Última semana" **não inclui hoje** — hoje tem coluna própria.
- [ ] Rolagem acontece **dentro das colunas**, nunca na página. *(Manual.)*

### Suporte

- [ ] Tentar **criar** chamado responde 405, sem tocar a rede.
- [ ] Com o portal fora, **só a tela de Suporte falha**; o resto do sistema continua. *(Coberto: `SuporteForaNaoDerrubaOSiteTests`.)*
- [ ] Depois de três falhas de rede seguidas, o sistema responde na hora, sem esperar.
- [ ] Quando o portal volta, o Suporte **religa sozinho**, sem reiniciar nada. *(Coberto: `test_religa_sozinho_quando_o_portal_volta`.)*
- [ ] Um erro HTTP do portal (400, 404) **não** abre o circuito — prova que há alguém do outro lado.
- [ ] A página de Suporte é acessível **mesmo sem permissão**, para que se possa pedir acesso. *(Manual.)*
- [ ] No chamado aberto, o campo "Descrição da resolução" expande e recolhe pelo botão ao lado do rótulo e aceita ajuste de altura arrastando o canto. *(Manual, **ainda não verificado**.)*
- [ ] Sair do Suporte e voltar mostra a lista na hora, sem "carregando", e ela se atualiza sozinha; recarregar a página (F5) ou trocar de usuário não mostra lista guardada. *(Manual, **ainda não verificado**.)*

### Feedback pós-entrega

- [ ] O pedido nasce quando um card marcado para isso é concluído.
- [ ] O link é liberado **30 dias depois**, automaticamente.
- [ ] A página pública funciona **sem login**, sem sidebar e sem link para dentro da plataforma.
- [ ] Token inválido e token já respondido devolvem **a mesma tela** — para não confirmar a existência de um token.
- [ ] O rascunho sobrevive a recarregar a página. *(Manual.)*

### Demandas

- [ ] Uma demanda pode ser **aceita** (vira trabalho) ou **recusada**.
- [ ] Recusar **não apaga**: ela sai das contagens de trabalho em aberto e continua no histórico. *(Coberto: `tests_recusar_demanda`.)*
- [ ] O projeto de descartados nasce marcado como sistêmico na primeira recusa.
- [ ] Demanda nova sem Solicitante, Contato ou com prioridade da escala antiga é recusada. *(Coberto: `tests_aprovacoes`; v5.6.0.)*
- [ ] Aceitar mostra quando cada dev fica livre e cria um ou mais cards. *(Servidor coberto em `apps.transformacao.tests`; a tela é manual; v5.6.0.)*

### Transformação Digital *(v5.6.0)*

As regras do servidor estão cobertas em `apps.transformacao.tests` e `tests_acompanhamento`; as contas da tela, em `src/lib/transformacao.test.ts` e `src/lib/visaoGeral.test.ts`. A interface é manual: foi percorrida em 30/12/2026 num **banco de teste** com 16 cards fictícios, e **não** com os cards reais nem em produção.

- [ ] Pular a Triagem mostra tudo o que falta e não move o card. *(CA-01.)*
- [ ] As notas geram a pontuação, sugerem a prioridade e liberam a Fila. *(CA-02.)*
- [ ] Com a descoberta cheia, ninguém sai da Fila, nem com dois pedidos ao mesmo tempo. *(CA-03.)*
- [ ] Card bloqueado não avança, mas volta e pode ser inviabilizado. *(CA-04.)*
- [ ] Item do checklist em "Parcial" segura a Passagem para Dev; desconsiderar exige justificativa. *(CA-05 e CA-13.)*
- [ ] Do aceite ao Valor confirmado, com o desvio entre estimado e medido. *(CA-10.)*
- [ ] Os números da Visão geral batem com a lista que cada um abre. *(CA-11.)*
- [ ] Revisão de 30 e de 90 dias aparece no dia certo e some quando as horas são medidas.
- [ ] Os lembretes saem uma vez por situação, mesmo com a tarefa rodando duas vezes no dia; um card com defeito não cala os outros.
- [ ] Todo campo da TD tem coluna e filtro na tela Cards; valor inválido no filtro é ignorado.
- [ ] Nova demanda exige Solicitante, Contato, Nome, Descrição e Tipo de retorno, e avisa os donos do projeto da TD (sem dono, quem tem a permissão). *(CA-12.)*
- [ ] Confirmar a passagem cria a demanda em Aprovações com os campos preenchidos. *(CA-06.)*
- [ ] Aceita em dois cards, os dois nascem na sprint e no projeto escolhidos, vinculados e com os campos herdados. *(CA-07.)*
- [ ] O primeiro card que começa leva a TD a Em Desenvolvimento; todos concluídos, a Homologação, com aviso. Vale também para mudança de coluna em massa. *(CA-08.)*
- [ ] Recusar exige motivo e devolve o card a Em Especificação (ou à Triagem, se foi direto). *(CA-09.)*
- [ ] Voltar ou inviabilizar o card antes da resposta tira a demanda de Aprovações.
- [ ] Um defeito na TD não impede o dev de mover o próprio card.
- [ ] A correção nasce como Bug, vinculada, e não segura o Implantado.
- [ ] Apagar o último card dos devs em aberto registra quem apagou na timeline da TD e a leva a Homologação. Apagar o card da TD, ou a demanda à espera de resposta, é recusado até para o administrador.
- [ ] Os links do card da TD só aceitam endereço `http://` ou `https://`, entram na timeline e aparecem na conferência da passagem.
- [ ] Os cards da TD não mudam indicadores nem painel dos devs.
- [ ] O card do dev e a demanda mostram "Card da TD", que abre a origem. *(Manual.)*
- [ ] Sem `manage_transformacao_digital` a pessoa vê tudo e não altera nada, por rota nenhuma.
- [ ] Os cards da TD não aparecem dentro de sprint, e aparecem na tela **Cards** com filtros e colunas próprios.
- [ ] Um item faltando em "Próxima etapa" leva até o campo. *(Manual.)*
- [ ] Arrastar para outra fase, soltando na faixa do topo, move o card ou diz o que falta. *(Manual.)*
- [ ] Link antigo de card da TD, por sprint ou por projeto, e notificação abrem o card na tela nova. *(Manual.)*

### Score

- [ ] **Card entregue pode receber nota.** O seletor de "Atribuir Score" oferece
      card finalizado. *(Coberto: `tests_seletor_de_score`.)*
- [ ] **Card inviabilizado não pode.** É o único status recusado.
- [ ] Finalizado e inviabilizado **não** são tratados como um par só neste
      seletor, apesar de `CARD_STATUS_FECHADOS` juntá-los.
      *(Coberto: `test_finalizado_e_inviabilizado_NAO_andam_juntos_aqui`.)*
- [ ] O seletor **não** oferece card de sprint encerrada, de projeto arquivado
      nem de projeto de sistema — liberar o concluído não abriu o histórico.
- [ ] **O score acompanha o card na virada da sprint**: o card é o mesmo, e a
      tela passa a mostrar a sprint, o status e o responsável atuais. A nota
      não aparece na sprint fechada nem conta duas vezes.
- [ ] O modal de **editar** score desenha o card igual ao de atribuir, inclusive
      para card já finalizado. *(Manual — o frontend não tem teste.)*
- [ ] **Clicar no card do modal de editar** abre-o em leitura, com todo campo
      bloqueado, e o botão do rodapé abre **o card** no quadro do projeto — não
      só a página do projeto. *(Manual.)*
- [ ] **Card de projeto de sistema não entra no seletor** ("Sugestões",
      "Suporte", "Descartados", "Monitoramento de Feedbacks"), e a decisão é pela
      flag `is_system`, nunca pelo nome do projeto. *(Coberto:
      `test_a_flag_e_o_que_decide_e_nao_o_nome`.)*
- [ ] Projeto arquivado **entra**; de sistema **não**. São coisas diferentes,
      apesar de terem sido uma só no filtro anterior.
- [ ] **A flag `is_system` atravessa a virada de sprint.** Sem isso, todo projeto
      sistêmico renasce como trabalho comum e as regras que dependem da flag
      param de valer em silêncio.
- [ ] **O seletor é paginado** e a busca alcança a base inteira, não a página
      carregada. *(Coberto:
      `test_a_busca_acha_card_que_nao_esta_na_primeira_pagina`.)*
- [ ] As **opções** dos filtros (sprint e responsável) vêm de endpoint próprio, e
      não dos cards já carregados. *(Coberto:
      `test_as_opcoes_nao_vem_da_pagina_carregada`.)*
- [ ] Rolar até o fim do seletor chega a **todos** os cards, sem repetir nenhum —
      mesmo com cards empatados no `created_at`, que a replicação de sprint copia.
      *(Coberto: `test_rolando_as_paginas_chega_a_todos_sem_repetir`.)*
- [ ] As sprints do seletor vêm em ordem **cronológica**, não alfabética.

### Suporte: SLA e período

- [ ] **O SLA desconta sábado e domingo.** Chamado aberto sexta 16h e resolvido
      segunda 10h conta **no prazo** — 18 horas úteis, não 66 de relógio.
      *(Coberto: `businessHours.test.ts`.)*
- [ ] **O SLA desconta FERIADO.** Chamado aberto quinta 19/11 às 16h e resolvido
      segunda 23/11 às 10h conta no prazo: a sexta 20/11 é feriado nacional e o
      fim de semana vem logo depois. Medido sobre os 300 chamados mais recentes,
      **2 mudaram de "fora do prazo" para "no prazo"**.
      *(Coberto: `o SLA desconta feriado`, em `businessHours.test.ts`.)*
- [ ] **Feriado nacional não precisa ser cadastrado.** Carnaval, Sexta-feira
      Santa, Corpus Christi e o 20 de novembro valem em qualquer ano sem
      ninguém cadastrar nada, e sem depender de rede.
      *(Coberto: `feriados.test.ts` e `tests_feriados.py`.)*
- [ ] **Feriado cadastrado como recorrente vale todo ano**, a partir do ano em
      que foi cadastrado — e **não** retroage para anos anteriores, que mudaria
      o tempo já registrado de cards fechados.
      *(Coberto: `FeriadoRecorrenteTests`.)*
- [ ] A tela de Suporte e a tabela de métricas dão **o mesmo veredicto** para o
      mesmo chamado. O veredicto sai de uma função só.
      *(Coberto: `as duas definições de SLA concordam`.)*
- [ ] **Chamado conta no mês em que foi RESOLVIDO**, não no de abertura. Aberto
      em setembro e resolvido em outubro conta em outubro.
      *(Coberto: `tests_suporte_no_periodo`.)*
- [ ] **Editar um chamado depois não o move de mês.** `data_atualizacao` é
      `auto_now` e não pode recortar período.
      *(Coberto: `test_tocar_o_chamado_depois_NAO_o_move_de_mes`.)*
- [ ] O relatório **Executivo** e o de **Métricas Globais** contam chamados
      resolvidos pelo mesmo módulo, e não podem divergir entre si.
      *(Coberto: `OsDoisRelatoriosNaoPodemDivergirTests`.)*
- [ ] ⚠️ **O KPI "chamados resolvidos" dos dois relatórios mostra ZERO**, porque
      os chamados vivem no portal externo e a tabela local está vazia. A consulta
      está correta; falta a fonte. *(Critério em aberto — decidir entre contar
      pela timeline, buscar no portal, ou remover o campo.)*
- [ ] Enquanto as datas de conclusão não chegam, os cards que dependem delas
      dizem que estão **carregando** — não mostram "nenhum ticket no período".
      E se a requisição falhar, dizem que falhou. *(Manual.)*
- [ ] Chamado resolvido **sem evento de etapa** fica fora de todo cálculo, e a
      tela mostra a contagem desses casos em vez de omiti-los em silêncio.
- [ ] Cada card de métrica **diz no rótulo** se conta por abertura ou por
      resolução. *(Manual.)*

### Relatórios

- [ ] O filtro por período pega **todos** os cards concluídos na janela, independentemente da sprint. *(Coberto: `tests_periodo`.)*
- [ ] As bordas do período são consistentes entre os oito geradores.

## 2. Roteiro de teste ponta a ponta

1. Entrar com uma conta que tenha apenas `view_content`; confirmar que as telas de gestão não aparecem.
2. Criar uma sprint com data de fechamento próxima; criar projeto e card dentro dela.
3. Anexar um arquivo e um link ao card; mover para "em desenvolvimento" e confirmar que o instante foi gravado.
4. Marcar pendência com motivo; abrir Prioridades → Daily Mode e confirmar que o motivo aparece **no card**.
5. Deixar a sprint fechar (ou finalizar à mão) e confirmar, na sprint seguinte, que o card chegou **com o link, o anexo e a timeline**.
6. Concluir o card; conferir que ele aparece como concluído **imediatamente** na tela da sprint.
7. Gerar um relatório por período que inclua a data de conclusão e confirmar que o card está lá.
8. Com o portal de chamados fora do ar (ou apontando para um endereço inválido), confirmar que **só o Suporte falha** e que ele volta sozinho.

## 3. Critérios não-funcionais

- [ ] O painel carrega em **uma requisição**, não em dezenas.
- [ ] Movimentar um card no quadro reflete na tela **na hora**, sem esperar o servidor dar a volta.
- [ ] Concluir um card pela tela da sprint mostra "finalizado" imediatamente — **sem voltar a "em desenvolvimento"** segundos depois.
- [ ] O modal de um card abre **imediatamente** ao clicar, mesmo que os dados ainda estejam chegando.
- [ ] Nenhuma tela rola a página por causa de uma animação.
- [ ] Todas as animações respeitam a preferência de **menos movimento** do sistema operacional.
- [ ] O sistema funciona em tema claro e escuro, incluindo barras de rolagem e campos nativos.

## 4. Segurança e controle de acesso

- [ ] Nenhuma decisão de acesso é tomada comparando **nome de cargo**.
- [ ] `view_metrics` **não deveria** substituir o piso de leitura. ⚠️ **Hoje substitui em cinco endpoints** — ver dívidas no PRD. *(Critério em aberto.)*
- [ ] `/api/suggestions/` **deveria** exigir o piso de leitura. ⚠️ **Hoje exige apenas autenticação.** *(Critério em aberto.)*
- [ ] Trocar a própria senha **deveria** revogar os tokens, como o reset faz. ⚠️ **Hoje não revoga.** *(Critério em aberto.)*
- [ ] Segredos **não deveriam** estar no repositório. ⚠️ **Hoje o `.env` está versionado.** *(Critério em aberto.)*

> Os quatro itens acima estão marcados como **em aberto** de propósito. São
> critérios que o produto ainda não cumpre; registrá-los como "passou" seria
> mentir, e apagá-los esconderia a decisão pendente.

## 5. Observabilidade

- [ ] Falha de tempo real e de agendamento é **registrada no log e engolida** — a escrita já aconteceu e não pode ser desfeita porque o WebSocket caiu.
- [ ] Existe um comando de diagnóstico do portal, com códigos de saída distintos para erro de configuração e de login.
- [ ] O sistema expõe qual versão está rodando, e a versão aponta para um commit exato.
- [ ] ⚠️ **Não há alerta automático de nada.** *(Limitação conhecida, não critério.)*

## 6. Resultado e assinatura

| | |
| --- | --- |
| **Versão avaliada** | |
| **Data** | |
| **Quem testou** | |
| **Resultado** | ☐ Aprovado ☐ Aprovado com ressalvas ☐ Reprovado |
| **Ressalvas** | |
