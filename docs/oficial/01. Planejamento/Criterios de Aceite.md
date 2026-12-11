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

### A virada da sprint (replicação)

- [ ] O card pendente atravessa levando **links**, **anexos**, compartilhamentos e **a timeline inteira**, com as datas originais preservadas. *(Coberto: `tests_replicacao_sprint`.)*
- [ ] O anexo replicado **aponta para o mesmo arquivo** — a linha é nova, os bytes não são duplicados.
- [ ] O card de origem **mantém os próprios anexos**: a sprint encerrada é histórico.
- [ ] **Não** atravessam: o setor (recalculado), o instante da conclusão e as métricas de tempo.
- [ ] **Etapas personalizadas do projeto são clonadas** com a mesma chave — nenhum card pode sumir da tela por falta de coluna.
- [ ] **Acrescentar um campo novo ao card sem decidir se ele atravessa faz a suíte falhar.** *(Coberto: `test_nenhum_campo_novo_escapa_da_replicacao` — é o teste que pega a próxima regressão, não a anterior.)*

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

### Score

- [ ] **Card entregue pode receber nota.** O seletor de "Atribuir Score" oferece
      card finalizado. *(Coberto: `tests_seletor_de_score`.)*
- [ ] **Card inviabilizado não pode.** É o único status recusado.
- [ ] Finalizado e inviabilizado **não** são tratados como um par só neste
      seletor, apesar de `CARD_STATUS_FECHADOS` juntá-los.
      *(Coberto: `test_finalizado_e_inviabilizado_NAO_andam_juntos_aqui`.)*
- [ ] O seletor **não** oferece card de sprint encerrada, de projeto arquivado
      nem de projeto de sistema — liberar o concluído não abriu o histórico.
- [ ] **O score acompanha o card na virada da sprint**, e a tela passa a mostrar a
      sprint, o status e o responsável do card novo. *(Coberto:
      `ScoreAtravessaAViradaTests`.)*
- [ ] O score é **movido, não copiado**: o card da sprint encerrada fica sem
      score, e a nota não aparece nem conta duas vezes.
- [ ] Mover o score **não** atualiza o `updated_at` dele — mover o ponteiro não é
      alguém reavaliando o card, e a tela ordena por esse campo.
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
