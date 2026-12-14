"""
Serviços de negócio para o app projects.
"""
from collections import defaultdict

from django.db import models, transaction
from django.utils import timezone

from .historico_sprint import fotografar
from .models import (
    ProjetoSprint,Sprint, Project, ProjectCompartilhamento, Card, CardStatus,
                     KanbanStage, ProjectKanbanStageConfig, CardLog,
                     CardLogEventType, CARD_STATUS_FECHADOS,
                     CardSprintHistorico)


def _norm_nome_projeto(nome: str) -> str:
    return (nome or "").strip().casefold()


def data_inicio_para_status(status: str, data_inicio):
    """
    data_inicio representa o instante em que o card entrou em desenvolvimento.
    Cards em 'a_desenvolver' não devem ter data de início preenchida.
    """
    if status == CardStatus.A_DESENVOLVER:
        return None
    return data_inicio


def _mover_card_para_sprint(card: Card, novo_projeto: Project, sprint_origem: Sprint, sprint_destino: Sprint, usuario_fechamento=None) -> Card:
    """Leva o card pendente para a sprint destino (RF9): é o MESMO card.

    Número, linha do tempo, anexos, links, pontuação e pedidos vão junto sem
    ninguém precisar copiar. O que a sprint encerrada guarda é a foto tirada
    antes (`fotografar`).
    """
    card.projeto = novo_projeto
    card.sprint = sprint_destino
    # Trocar de projeto aqui é a virada, não uma edição de alguém: sem a marca, o
    # signal escreveria uma linha de "card alterado" na timeline.
    card._from_sprint_replication = True
    card.save()
    card._from_sprint_replication = False

    CardLog.objects.create(
        card=card,
        tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT,
        descricao=(
            f'Card transferido de "{sprint_origem.nome}" para "{sprint_destino.nome}".'
        ),
        usuario=usuario_fechamento,
    )
    return card


def merge_project_kanban_into(canonical: Project, other: Project) -> None:
    """Leva as colunas de `other` para `canonical`.

    ETAPA GLOBAL É REAPROVEITADA; ETAPA DO PROJETO É CLONADA.

    A diferença decide se a operação funciona. Uma etapa que pertence a `other`
    não pode ser apenas referenciada pelo `canonical`: os dois chamadores que
    consolidam projetos apagam `other` logo em seguida, e com `on_delete=CASCADE`
    a etapa iria junto — levando pela cascata a coluna recém-criada no destino.
    Na replicação de sprint o dano seria outro e pior, porque silencioso: o
    projeto de ORIGEM SOBREVIVE na sprint passada, então mover a etapa esvaziaria
    o quadro histórico dela.

    Clonar mantém a MESMA `key`, e é isso que faz os cards continuarem no lugar:
    `Card.status` guarda a string, então o card replicado cai na coluna clonada
    sem que nada precise ser reescrito.

    Idempotente pelos dois lados: `get_or_create` na etapa (por projeto+key) e na
    config (por projeto+etapa), então rodar duas vezes não duplica nada.
    """
    for cfg in other.kanban_stage_configs.select_related('stage'):
        etapa = cfg.stage

        if etapa.projeto_id is not None:
            etapa, _ = KanbanStage.objects.get_or_create(
                projeto=canonical,
                key=etapa.key,
                defaults={
                    'label': etapa.label,
                    'is_terminal': etapa.is_terminal,
                    'requires_required_data': etapa.requires_required_data,
                    'oculta_no_catalogo': etapa.oculta_no_catalogo,
                },
            )

        # A CONFERÊNCIA TEM DE SER PELA KEY, QUE É O QUE O BANCO TRAVA.
        #
        # `get_or_create(project, stage)` casa por ETAPA, mas a constraint é
        # `(project, stage_key)`. Se o destino já tiver uma coluna com a mesma
        # key vinda de outra linha — uma global homônima, por exemplo — o
        # `get_or_create` não a encontraria, tentaria inserir, e o
        # IntegrityError derrubaria a virada da sprint INTEIRA, no meio,
        # para todos os projetos.
        #
        # Hoje nenhum caminho produz esse estado (a migração converteu as
        # customizadas e o `add` recusa key repetida), mas a virada de sprint é
        # justamente o lugar onde não se quer descobrir isso.
        if ProjectKanbanStageConfig.objects.filter(
                project=canonical, stage_key=etapa.key).exists():
            continue

        ProjectKanbanStageConfig.objects.get_or_create(
            project=canonical,
            stage=etapa,
            defaults={"order": cfg.order, "stage_key": etapa.key},
        )


_CARD_STATUS_RANK_DEDUPE = {
    CardStatus.A_DESENVOLVER: 1,
    CardStatus.PARADO_PENDENCIAS: 2,
    CardStatus.EM_DESENVOLVIMENTO: 3,
    CardStatus.EM_HOMOLOGACAO: 4,
    CardStatus.FINALIZADO: 5,
    CardStatus.INVIABILIZADO: 5,
}


def _pick_card_winner_duplicate_group(cards: list[Card]) -> Card:
    """Mantém o card mais avançado no fluxo; empate: menor id."""

    def rank(c: Card) -> int:
        return _CARD_STATUS_RANK_DEDUPE.get(c.status, 0)

    return max(cards, key=lambda c: (rank(c), -c.id))


def dedupe_cards_mesmo_nome_no_projeto(project_id: int) -> list[int]:
    """
    Remove cards com o mesmo nome (normalizado) no mesmo projeto.
    Retorna os IDs dos cards excluídos.
    """
    qs = list(Card.objects.filter(projeto_id=project_id).order_by("id"))
    by_name: dict[str, list[Card]] = defaultdict(list)
    for card in qs:
        by_name[_norm_nome_projeto(card.nome)].append(card)

    to_delete: list[int] = []
    for norm, group in by_name.items():
        if not norm or len(group) < 2:
            continue
        winner = _pick_card_winner_duplicate_group(group)
        for c in group:
            if c.id != winner.id:
                to_delete.append(c.id)

    if to_delete:
        Card.objects.filter(pk__in=to_delete).delete()
    return to_delete


def dedupe_cards_mesmo_nome_em_todos_projetos_da_sprint(sprint_id: int) -> list[int]:
    """Roda dedupe por nome em cada projeto da sprint; retorna todos os IDs removidos."""
    removed: list[int] = []
    for pid in ProjetoSprint.projetos_de([sprint_id]).values_list("projeto_id", flat=True):
        removed.extend(dedupe_cards_mesmo_nome_no_projeto(pid))
    return removed


def sprint_esta_em_andamento_janela(sprint) -> bool:
    """Mesma regra do frontend (`getSprintsEmAndamentoJanela`): não finalizada,
    dia local >= início e instante atual <= fechamento_em."""
    if not sprint or sprint.finalizada:
        return False
    now = timezone.now()
    if sprint.fechamento_em and sprint.fechamento_em < now:
        return False
    if sprint.data_inicio:
        di = sprint.data_inicio
        if timezone.is_naive(di):
            di = timezone.make_aware(di, timezone.get_current_timezone())
        if timezone.localtime(now).date() < timezone.localtime(di).date():
            return False
    return True


def sprint_esta_em_andamento_ou_planejada(sprint) -> bool:
    """True se a sprint está EM ANDAMENTO (janela ativa) OU PLANEJADA (ainda vai
    começar): ou seja, não finalizada e cujo fechamento ainda não passou.

    Sprints finalizadas, ou já expiradas (fechamento no passado) mas não
    finalizadas, retornam False. Espelha o inverso de `isSprintPastFechamento`
    do frontend (`sprintFechamento.ts`)."""
    if not sprint or sprint.finalizada:
        return False
    if sprint.fechamento_em and sprint.fechamento_em < timezone.now():
        return False
    return True


def get_sprint_ids_atribuiveis() -> set:
    """IDs das sprints em andamento ou planejadas — sprints cujos cards podem
    receber score no seletor. Sprints são poucas, então iterar em Python é
    barato e mantém a MESMA semântica de `sprint_esta_em_andamento_ou_planejada`."""
    ids = set()
    # `is_system=False`: a sprint sistêmica não é ciclo de trabalho, então os
    # cards de feedback pendurados nela não podem aparecer no seletor do Score.
    for s in Sprint.objects.filter(finalizada=False, is_system=False).only('id', 'finalizada', 'fechamento_em'):
        if sprint_esta_em_andamento_ou_planejada(s):
            ids.add(s.id)
    return ids


def _aware(dt):
    """Normaliza para timezone-aware; datetimes ingênuos vêm do payload da API."""
    if dt is not None and timezone.is_naive(dt):
        return timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def sprint_conflitante_na_janela(setor_id, data_inicio, fechamento_em, exclude_pk=None):
    """Outra sprint não finalizada do MESMO SETOR cuja janela cruza [início, fim].

    A regra é "uma sprint EM ANDAMENTO por setor" — não "uma sprint por setor".
    O setor pode deixar quantas sprints planejadas quiser na fila, desde que
    cada uma comece depois que a anterior fechar.

    Por isso a comparação é entre JANELAS, e não entre "está em andamento
    agora". Uma sprint cadastrada para começar dia 5, enquanto a atual só fecha
    dia 20, não conflita hoje — mas no dia 5 o setor amanheceria com duas
    sprints abertas, sem que ninguém tivesse feito nada. Comparar janelas
    recusa isso no cadastro, que é o único instante em que dá para corrigir.

    Sprints finalizadas não entram: já saíram da fila.
    """
    di, fe = _aware(data_inicio), _aware(fechamento_em)
    if di is None or fe is None:
        return None
    # Dois intervalos se cruzam quando cada um começa antes do outro terminar.
    #
    # `is_system=False` é OBRIGATÓRIO aqui: a sprint sistêmica tem janela de ~100
    # anos, logo cruza QUALQUER janela. Sem este recorte, nenhuma sprint nova
    # poderia mais ser criada no setor onde ela mora.
    qs = Sprint.objects.filter(
        finalizada=False,
        is_system=False,
        setor_id=setor_id,
        data_inicio__lte=fe,
        fechamento_em__gte=di,
    )
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    return qs.order_by('data_inicio').first()


def conflitos_ao_mover_sprints(sprint_ids, setor_destino_id):
    """Pares de sprints que passariam a se sobrepor se `sprint_ids` fossem para
    `setor_destino_id`. Lista vazia = a mudança é segura.

    Mover conteúdo é a porta dos fundos da regra "uma sprint em andamento por
    setor": a validação do serializer olha o cadastro, e uma sprint que muda de
    dono não passa por lá. Sem esta checagem, arrastar uma sprint ativa para um
    setor que já tem a dele produziria, por outro caminho, exatamente o estado
    que o cadastro recusa.
    """
    candidatas = list(
        # Mesma razão de `sprint_conflitante_na_janela`: a janela da sprint
        # sistêmica cruza tudo e ela viraria conflito com qualquer movimentação.
        Sprint.objects.filter(finalizada=False, is_system=False)
        .filter(models.Q(pk__in=sprint_ids) | models.Q(setor_id=setor_destino_id))
        .only('id', 'nome', 'data_inicio', 'fechamento_em')
    )
    conflitos = []
    for i, a in enumerate(candidatas):
        for b in candidatas[i + 1:]:
            if a.data_inicio <= b.fechamento_em and b.data_inicio <= a.fechamento_em:
                conflitos.append((a, b))
    return conflitos


def outra_sprint_em_andamento(setor_id, exclude_pk=None):
    """Retorna outra sprint na janela ativa DO MESMO SETOR, ou None.

    "Uma sprint por vez" é regra de cada setor, não da empresa: com a
    plataforma segmentada, o ciclo de Tecnologia não tem por que impedir
    Comercial de abrir o dele.
    """
    # `is_system=False`: a sprint sistêmica satisfaz o predicado "em andamento"
    # por construção (não finalizada, fechamento no futuro) e seria devolvida
    # como "a sprint em andamento do setor" para sempre.
    qs = Sprint.objects.filter(finalizada=False, is_system=False, setor_id=setor_id)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    for other in qs.order_by('-data_inicio'):
        if sprint_esta_em_andamento_janela(other):
            return other
    return None


def get_proxima_sprint(sprint):
    """
    Retorna a sprint de destino para replicação: sprint em andamento ou
    a próxima por data_inicio, SEMPRE do mesmo setor da sprint finalizada
    (senão a finalização moveria projetos/cards para outro setor
    silenciosamente). Retorna None se não houver.
    """
    agora = timezone.now()
    fim_dia = timezone.localtime(sprint.fechamento_em).date()
    # `is_system=False` é o recorte CRÍTICO desta função: a sprint sistêmica
    # nunca é finalizada e tem fechamento no futuro, então seria eleita destino
    # de replicação de toda sprint real do setor — e `finalizar_sprint_replicacao`
    # despejaria projetos e cards pendentes dentro do fluxo de monitoramento.
    mesmo_setor = Sprint.objects.filter(setor_id=sprint.setor_id, is_system=False)
    # 1) Outra sprint na janela ativa (mesma regra do dashboard / menu Sprints)
    for candidata in mesmo_setor.filter(finalizada=False).exclude(pk=sprint.pk).order_by('data_inicio'):
        if sprint_esta_em_andamento_janela(candidata):
            return candidata
    # 2) Próxima cadastrada com início (data local) após o dia de término desta sprint
    proxima = mesmo_setor.filter(
        finalizada=False,
        data_inicio__date__gt=fim_dia,
    ).exclude(pk=sprint.pk).order_by('data_inicio').first()
    return proxima


def projeto_de_mesmo_nome(nome, sprint):
    """O cadastro que já existe com esse nome no setor da sprint, ou `None`.

    O projeto é um só em todas as sprints (RF9): quem "cria" de novo um projeto
    que já existiu recebe o mesmo. Havendo repetidos (de antes da junção), vale
    o que está mais adiante.
    """
    alvo = _norm_nome_projeto(nome)
    if not alvo:
        return None
    candidatos = (
        Project.objects.filter(setor_id=sprint.setor_id, sprint__is_system=False)
        .select_related('sprint')
        .order_by('-sprint__data_inicio', '-pk'))
    return next((p for p in candidatos if _norm_nome_projeto(p.nome) == alvo), None)


def trazer_projeto_para_sprint(projeto, sprint):
    """Põe o projeto na `sprint` sem tirar card de lugar nenhum.

    `Project.sprint` é onde o trabalho NOVO nasce: a sprint aberta mais antiga
    em que o projeto está; sem nenhuma aberta, a mais recente.
    """
    atual = projeto.sprint  # sprint-do-projeto: onde o projeto esta
    if atual.pk == sprint.pk:
        return

    # Passado o fechamento, a sprint já não recebe trabalho, mesmo antes de a
    # virada marcá-la como finalizada.
    agora = timezone.now()

    def encerrada(s):
        return s.finalizada or s.fechamento_em <= agora

    if encerrada(atual):
        avanca = not encerrada(sprint) or atual.data_inicio < sprint.data_inicio
    else:
        avanca = not encerrada(sprint) and sprint.data_inicio < atual.data_inicio
    if avanca:
        projeto.seguir_para(sprint)
    else:
        ProjetoSprint.registrar(projeto, sprint.pk)


def finalizar_sprint_replicacao(sprint, criado_por_user=None):
    """
    Executa a lógica de finalização: registra como cada card estava, leva os
    projetos pendentes para a próxima sprint, MOVE para lá os cards não
    entregues e marca a sprint como finalizada.

    Retorno:
    - dict com 'proxima_sprint_id', 'proxima_sprint_nome', 'projetos_criados', 'cards_copiados'
      (e opcionalmente 'ja_finalizada': True se já estava finalizada)
    - None se não houver próxima sprint (não altera finalizada nesse caso;
      o caller pode marcar finalizada na task e retornar 400 na view).
    """
    if sprint.finalizada:
        return {
            'ja_finalizada': True,
            'projetos_criados': 0,
            'cards_copiados': 0,
        }

    proxima = get_proxima_sprint(sprint)
    if proxima is None:
        return None

    nao_entregues = [CardStatus.FINALIZADO, CardStatus.INVIABILIZADO]

    with transaction.atomic():
        projetos_criados = 0
        cards_copiados = 0
        projetos_reutilizados = 0

        # Cache por nome normalizado para evitar duplicação na sprint destino
        projetos_destino_por_nome = {
            _norm_nome_projeto(p.nome): p
            for p in Project.objects.filter(
                pk__in=ProjetoSprint.projetos_de([proxima.pk])).select_related("sprint")
        }

        # ANTES de mover: a foto é o que a sprint fechada vai mostrar.
        fotografar(
            Card.objects.filter(sprint=sprint)
            .select_related('projeto', 'responsavel'),
            sprint,
        )

        for project in Project.objects.filter(pk__in=ProjetoSprint.projetos_de([sprint.pk])):
            # O registro também lista quem já passou e seguiu: os cards pendentes
            # são sempre os DESTA sprint.
            cards_pendentes = list(
                project.cards.filter(sprint=sprint).exclude(status__in=nao_entregues))

            # O projeto segue de sprint em sprint até ser arquivado (PRD RF9),
            # concluído ou não. Arquivado só segue se sobrou card pendente, para
            # nada ficar preso numa sprint encerrada.
            if project.arquivado and not cards_pendentes:
                continue

            nome_norm = _norm_nome_projeto(project.nome)
            destino = projetos_destino_por_nome.get(nome_norm)
            if destino is None or destino.pk == project.pk:
                destino = project
                if project.sprint.data_inicio < proxima.data_inicio:
                    project.seguir_para(proxima)
                else:
                    ProjetoSprint.registrar(project, proxima.pk)
                projetos_destino_por_nome[nome_norm] = project
                projetos_criados += 1
            else:
                # Já há um projeto de mesmo nome lá (cadastro antigo, de antes da
                # junção): o trabalho pendente vai para ele, com o empréstimo
                # entre setores (e o nível) e as colunas do quadro.
                projetos_reutilizados += 1
                ja_no_destino = set(
                    destino.compartilhamentos.values_list('setor_id', flat=True))
                ProjectCompartilhamento.objects.bulk_create([
                    ProjectCompartilhamento(
                        project=destino, setor_id=c.setor_id, nivel=c.nivel,
                        compartilhado_por=c.compartilhado_por)
                    for c in project.compartilhamentos.all()
                    if c.setor_id not in ja_no_destino
                ])
                merge_project_kanban_into(destino, project)

            for card in cards_pendentes:
                _mover_card_para_sprint(
                    card,
                    destino,
                    sprint,
                    proxima,
                    usuario_fechamento=criado_por_user,
                )
                cards_copiados += 1

        sprint.finalizada = True
        sprint.save(update_fields=['finalizada', 'updated_at'])

    return {
        'proxima_sprint_id': str(proxima.id),
        'proxima_sprint_nome': proxima.nome,
        'projetos_criados': projetos_criados,
        'projetos_reutilizados': projetos_reutilizados,
        'cards_copiados': cards_copiados,
    }


def sprint_em_andamento_do_setor(setor_id):
    """A sprint que está na janela ativa HOJE naquele setor, ou None.

    Reabertura só existe se houver para onde reabrir: é a mesma pergunta que
    `outra_sprint_em_andamento` responde, exposta com um nome que diz a
    intenção de quem chama.
    """
    return outra_sprint_em_andamento(setor_id=setor_id)


def reancorar_card_na_sprint(card, sprint_destino):
    """Move o card para `sprint_destino` (reabertura).

    O projeto é o mesmo cadastro em todas as sprints (RF9): se ainda não está na
    sprint destino, avança até ela. Enquanto houver cadastros repetidos, de antes
    da junção, o card vai para o de mesmo nome que já esteja lá.

    A decisão do dono do produto é que a métrica conte na sprint em que o card
    foi reaberto. A sprint de origem perde a entrega, o que está correto — se o
    trabalho voltou, ele não estava concluído.

    Devolve (projeto_destino, criou_projeto); o segundo é sempre False, porque
    nenhum projeto é criado aqui. Se o card já está na sprint, não faz nada.
    """
    projeto_atual = card.projeto
    if card.sprint_id == sprint_destino.pk:
        return projeto_atual, False

    # Havendo lá outro cadastro de mesmo nome (de antes da junção), é para ele
    # que o card vai; senão o próprio projeto segue.
    nome_norm = _norm_nome_projeto(projeto_atual.nome)
    destino = next(
        (p for p in Project.objects.filter(
            pk__in=ProjetoSprint.projetos_de([sprint_destino.pk]))
         if _norm_nome_projeto(p.nome) == nome_norm),
        projeto_atual,
    )

    # A sprint fechada de onde ele sai continua mostrando o card: se ainda não há
    # registro (sprint fechada sem virada), tira agora, do que está no banco.
    origem = card.sprint
    if origem and origem.finalizada:
        if not CardSprintHistorico.objects.filter(card_id=card.pk, sprint=origem).exists():
            fotografar(
                Card.objects.filter(pk=card.pk).select_related('projeto', 'responsavel'),
                origem,
            )

    if destino.pk == projeto_atual.pk:
        trazer_projeto_para_sprint(destino, sprint_destino)

    card.projeto = destino
    card.sprint = sprint_destino
    return destino, False


# Texto do histórico da desatribuição. A primeira linha usa DELIBERADAMENTE o
# mesmo vocabulário de diff do log automático de troca de responsável
# (`signals.py`: 'Responsável: {antigo} → {novo}', com 'Ninguém' sendo
# literalmente a palavra usada para ausência), para a timeline do card ler de
# forma contínua. O `Motivo:` é o que diferencia este evento de uma
# reatribuição comum — e é o padrão da casa para justificativa.
DESCRICAO_DESATRIBUICAO_CONTA_DESATIVADA = (
    'Responsável: {nome_anterior} → Ninguém.\n\nMotivo: conta desativada.'
)


def desatribuir_cards_de_usuario_desativado(user, operador=None) -> int:
    """Solta os cards ABERTOS de quem acabou de ser desativado. Devolve quantos.

    Regra de produto: conta desativada não segura trabalho vivo. O card volta
    para "sem usuário atribuído" e alguém precisa reassumi-lo.

    O que NÃO é tocado: cards FINALIZADOS e INVIABILIZADOS mantêm o
    responsável. Apagar ali reescreveria a métrica de entrega de sprints
    passadas — trabalho entregue continua sendo de quem entregou, mesmo que a
    pessoa tenha saído. Por isso o recorte vem de `CARD_STATUS_FECHADOS`, pela
    negativa (ver o comentário da constante em models.py).

    >>> ESTE SERVIÇO É O ÚNICO DONO DA REGRA E PRECISA SER CHAMADO POR TODO <<<
    >>> CAMINHO QUE DESATIVA UMA CONTA. Hoje são dois, pareados:            <<<
    >>>   - `UserViewSet.set_active` (accounts/views.py) — porta HTTP;       <<<
    >>>   - `User.delete()` (accounts/models.py), que desativa em vez de     <<<
    >>>     apagar — porta de shell/admin.                                   <<<

    Por que serviço e não um `post_save` de User: (i) dentro do signal não há
    `request.user`, então todo CardLog sairia sem autor; (ii) `post_save`
    dispara com `raw=True` em `loaddata`, e um restore do dump de produção
    desatribuiria cards em massa; (iii) data migration usa modelo histórico e
    não dispara signal nenhum, então o tratamento do estado legado não herdaria
    a regra de qualquer forma.

    `operador` é quem puxou o gatilho (vai para `CardLog.usuario`). Fica None
    quando não há ator humano (shell, migration) — inventar um autor seria
    mentira no histórico, e o campo é `null=True` justamente por isso.

    Idempotente: a segunda chamada não encontra mais nada (o filtro exige o
    usuário como responsável), então não duplica log.
    """
    if user is None or not getattr(user, 'pk', None):
        return 0

    # `atomic` AQUI, e não só nos chamadores: esta função apaga vínculo e
    # escreve o histórico desse apagamento em DOIS statements. Se um caller
    # futuro esquecer a transação (e o docstring acima convida a criar novos
    # callers), o `.update()` comita sozinho e uma falha no `bulk_create`
    # deixaria os cards soltos SEM nenhuma linha de histórico dizendo para
    # onde o responsável foi — dano silencioso e irreversível. Aninhado nos
    # dois callers atuais isto é só um savepoint, custo desprezível.
    with transaction.atomic():
        # Materializa ANTES do update: depois dele o vínculo já era, e o log
        # precisa dizer de quem o card saiu. `select_related` para o broadcast
        # alcançar a sprint sem uma consulta por card.
        #
        # `select_for_update(of=('self',))` trava só as linhas de Card até o
        # commit. Sem isso há JANELA entre este SELECT e o UPDATE abaixo: uma
        # reatribuição concorrente (PATCH no card) poderia passar o card para
        # outra pessoa ATIVA no meio, e o UPDATE apagaria o responsável DELA.
        # O `of=('self',)` existe para não travar também as linhas de
        # Project/Sprint trazidas pelo `select_related`.
        cards = list(
            Card.objects.filter(responsavel=user)
            .exclude(status__in=CARD_STATUS_FECHADOS)
            .select_related('sprint')
            .select_for_update(of=('self',))
        )
        if not cards:
            return 0

        # Import TARDIO (idioma do arquivo vizinho: `signals.py` importa
        # `.realtime` dentro das funções) para não inverter o grafo de imports.
        from .signals import format_user_name

        nome_anterior = format_user_name(user) or 'Ninguém'

        # `.update()` em massa em vez de `card.save()` em laço, de propósito: o
        # `post_save` do Card escreveria SOZINHO um segundo log dizendo o mesmo
        # fato ('Responsável: Fulano → Ninguém'), e ainda dispararia uma
        # notificação por card para o gerente de cada projeto. É a mesma receita
        # de `kanban_move_cards` (lista → `.update()` → `bulk_create` dos logs).
        #
        # Pular o `Card.save()` é seguro aqui: ele só zera `data_inicio` quando
        # o status é 'a_desenvolver' e espelha o `setor_id` do projeto — e não
        # mexemos em status nem em projeto.
        #
        # O `responsavel=user` no filtro NÃO é redundante com o `pk__in`: ele
        # reafirma no momento da ESCRITA a condição que autorizou o apagamento.
        # É a mesma proteção que a migration 0060 ganha de graça por reusar o
        # queryset filtrado. Sem ela, o `pk__in` sozinho apagaria o vínculo de
        # quem tivesse recebido o card no intervalo.
        Card.objects.filter(
            pk__in=[c.pk for c in cards], responsavel=user,
        ).update(responsavel=None)

        # Também não passa pelo signal: a linha do log de mudanças (RF3) é escrita
        # à mão, com o nome de quem era o responsável.
        from . import log_mudancas
        log_mudancas.registrar_em_massa(
            cards, 'responsavel', {c.pk: nome_anterior for c in cards}, '',
            usuario=operador, motivo='Conta desativada: cards desatribuídos',
        )

        CardLog.objects.bulk_create([
            CardLog(
                card_id=c.pk,
                tipo_evento=CardLogEventType.RESPONSAVEL_ALTERADO,
                descricao=DESCRICAO_DESATRIBUICAO_CONTA_DESATIVADA.format(
                    nome_anterior=nome_anterior),
                usuario=operador,
            )
            for c in cards
        ])

        # Um broadcast por SPRINT afetada, não por card: o payload é só o id do
        # card + o ator, e o cliente responde recarregando o widget. N eventos
        # na mesma sprint seriam N recargas da mesma coisa.
        representativos = {}
        for c in cards:
            if c.sprint_id is not None:
                representativos.setdefault(c.sprint_id, c)

        if representativos:
            cards_por_sprint = list(representativos.values())
            operador_id = getattr(operador, 'pk', None)

            def _avisar_kanban():
                # `on_commit`: o contrato do realtime é "cliente recebe o evento
                # e refaz o GET". Emitir dentro da transação faria o cliente ler
                # o estado anterior ao commit.
                from .realtime import broadcast_kanban_changed
                for card in cards_por_sprint:
                    broadcast_kanban_changed(card, actor_user_id=operador_id)

            transaction.on_commit(_avisar_kanban)

        return len(cards)
