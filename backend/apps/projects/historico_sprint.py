"""Reconstrói o histórico de sprints a partir das cópias que a virada deixou (RF9).

A virada cria um card NOVO na sprint seguinte e não grava de qual veio. O
parentesco é recuperado por evidência, da mais forte para a mais fraca:

1. eventos da linha do tempo (instante e tipo) ou arquivo de anexo em comum: a
   virada copia os dois com o valor original, e isso vale mesmo que nome,
   descrição ou projeto tenham mudado;
2. mesmo setor, nome e data de criação, em sprints seguidas;
3. mesmo setor, projeto, nome e descrição, em sprints seguidas, com o anterior
   ainda aberto (a virada não copia card fechado);
4. par confirmado por uma pessoa.

As cópias anteriores a julho/2026 não têm (1) nem (2); daí (3) e (4).
"""
import copy
from collections import defaultdict

from django.db import transaction
from django.db.models import F, Q

from .models import (
    CARD_STATUS_FECHADOS, Card, CardAnexo, CardLog, ProjetoSprint, CardSprintHistorico,
    KanbanStage, Sprint,
)

Ligacao = CardSprintHistorico.Ligacao


class HistoricoInconsistente(Exception):
    """Duas linhas da mesma sprint caíram no mesmo card."""


def _norm(texto):
    return ' '.join((texto or '').split()).casefold()


def montar_cadeias(pares_revisados=()):
    """Devolve `(cadeias, ligacao, recusados)`, sem escrever nada.

    `cadeias` é uma lista de listas de cards, cada uma em ordem de sprint;
    `ligacao[pk]` diz por qual evidência aquele card continua o anterior;
    `recusados` são os pares revisados que contradizem essa evidência.
    """
    ordem = {
        pk: i for i, pk in enumerate(
            Sprint.objects.filter(is_system=False)
            .order_by('data_inicio', 'pk').values_list('pk', flat=True))
    }
    cards = list(
        Card.objects.filter(projeto__is_system=False, sprint__is_system=False)
        .select_related('sprint', 'responsavel').order_by('pk'))
    # Card que a virada já MOVEU está numa sprint adiante da que ocupava. Para
    # ligar as cópias antigas a ele, vale a primeira sprint registrada.
    registradas = defaultdict(list)
    for card_id, sprint_id in (CardSprintHistorico.objects.filter(ligacao=Ligacao.VIRADA)
                               .values_list('card_id', 'sprint_id')):
        registradas[card_id].append(ordem[sprint_id])
    for c in cards:
        c.indice = min([ordem[c.sprint_id], *registradas.get(c.pk, [])])
    por_pk = {c.pk: c for c in cards}

    pai = {pk: pk for pk in por_pk}

    def raiz(x):
        while pai[x] != x:
            pai[x] = pai[pai[x]]
            x = pai[x]
        return x

    def unir(a, b):
        pai[raiz(a)] = raiz(b)

    ligacao = {}

    # (1) eventos e anexos em comum
    marcas = defaultdict(set)
    for card_id, data, tipo in CardLog.objects.values_list('card_id', 'data', 'tipo_evento'):
        if card_id in por_pk:
            marcas[('evento', data, tipo)].add(card_id)
    for card_id, arquivo in CardAnexo.objects.values_list('card_id', 'arquivo'):
        if card_id in por_pk and arquivo:
            marcas[('anexo', arquivo)].add(card_id)
    com_marca = set()
    for ids in marcas.values():
        if len(ids) < 2:
            continue
        primeiro, *resto = ids
        com_marca.update(ids)
        for outro in resto:
            unir(primeiro, outro)

    # (2) e (3): um para um, só entre sprints seguidas
    por_sprint = defaultdict(list)
    for c in cards:
        por_sprint[c.indice].append(c)

    def mesma_criacao(a, b):
        return (a.setor_id == b.setor_id and a.created_at == b.created_at
                and _norm(a.nome) == _norm(b.nome))

    def mesma_descricao(a, b):
        return (a.status not in CARD_STATUS_FECHADOS
                and a.setor_id == b.setor_id
                and _norm(a.nome) == _norm(b.nome)
                and _norm(a.projeto.nome) == _norm(b.projeto.nome)
                and bool(_norm(a.descricao))
                and _norm(a.descricao) == _norm(b.descricao))

    com_antecessor, com_sucessor = set(), set()
    for tipo, regra in ((Ligacao.DATA_CRIACAO, mesma_criacao),
                        (Ligacao.DESCRICAO, mesma_descricao)):
        for i in sorted(por_sprint):
            for b in por_sprint.get(i + 1, []):
                if b.pk in com_antecessor:
                    continue
                for a in por_sprint[i]:
                    if a.pk not in com_sucessor and regra(a, b):
                        com_antecessor.add(b.pk)
                        com_sucessor.add(a.pk)
                        ligacao[b.pk] = tipo
                        unir(a.pk, b.pk)
                        break

    # (4) pares confirmados à mão. A prova vale mais que a revisão: se o par
    # colocaria dois cards na mesma sprint, um dos lados já tem outra
    # continuação comprovada, e o par é recusado.
    sprints = defaultdict(set)
    for c in cards:
        sprints[raiz(c.pk)].add(c.indice)
    recusados = []
    for anterior, seguinte in pares_revisados:
        a, b = raiz(anterior), raiz(seguinte)
        if a == b:
            continue
        if sprints[a] & sprints[b]:
            recusados.append((anterior, seguinte))
            continue
        unir(a, b)
        sprints[raiz(a)] = sprints[a] | sprints[b]
        ligacao.setdefault(seguinte, Ligacao.REVISAO)

    familias = defaultdict(list)
    for c in cards:
        familias[raiz(c.pk)].append(c)

    cadeias = []
    for cadeia in familias.values():
        cadeia.sort(key=lambda c: c.indice)
        if len({c.indice for c in cadeia}) != len(cadeia):
            raise HistoricoInconsistente(
                'Mais de um card na mesma sprint: ' + ', '.join(str(c.pk) for c in cadeia))
        for c in cadeia[1:]:
            if c.pk not in ligacao and c.pk in com_marca:
                ligacao[c.pk] = Ligacao.EVENTOS
        cadeias.append(cadeia)
    return cadeias, ligacao, recusados


def _rotulos():
    return {
        (projeto_id, key): label
        for projeto_id, key, label in KanbanStage.objects.values_list('projeto_id', 'key', 'label')
    }


def _rotulo(rotulos, card):
    return (rotulos.get((card.projeto_id, card.status))
            or rotulos.get((None, card.status)) or card.status)


def _nome(usuario):
    return (usuario.get_full_name() or usuario.username) if usuario else ''


def _dados_da_foto(card, rotulos):
    return {
        'projeto_id': card.projeto_id,
        'nome': card.nome,
        'projeto_nome': card.projeto.nome,
        'status': card.status,
        'status_rotulo': _rotulo(rotulos, card),
        'responsavel': card.responsavel,
        'responsavel_nome': _nome(card.responsavel),
        'prioridade': card.prioridade or '',
        'data_inicio': card.data_inicio,
        'data_fim': card.data_fim,
        'finalizado_em': card.finalizado_em,
    }


def fotografar(cards, sprint):
    """Grava como cada card está na `sprint` que ele vai deixar ou que fecha."""
    rotulos = _rotulos()
    for card in cards:
        CardSprintHistorico.objects.update_or_create(
            card_id=card.pk, sprint=sprint,
            defaults={'card_origem_pk': card.pk, 'ligacao': Ligacao.VIRADA,
                      **_dados_da_foto(card, rotulos)})


def passagens():
    """Fotos de cards que já não estão naquela sprint: seguiram adiante.

    `card_origem_pk == card` deixa de fora as cópias antigas, que continuam
    existindo como linhas próprias dentro da sprint delas.
    """
    return (CardSprintHistorico.objects.filter(card_origem_pk=F('card_id'))
            .exclude(card__sprint_id=F('sprint_id')))


def cards_que_seguiram(cards_visiveis, **filtro):
    """Os cards que passaram pela sprint, como estavam quando saíram dela.

    São instâncias SÓ DE LEITURA, para os serializers e relatórios desenharem
    junto dos cards que ficaram. `cards_visiveis` é o queryset já recortado por
    setor (e anotado) de quem pede; `filtro` recai sobre a foto
    (`sprint_id=...`, `projeto_id=...`).
    """
    fotos = list(
        passagens().filter(projeto__isnull=False, card__in=cards_visiveis, **filtro)
        .select_related('sprint', 'responsavel', 'card__sprint'))
    if not fotos:
        return []
    vivos = {c.pk: c for c in cards_visiveis.filter(pk__in=[f.card_id for f in fotos])}
    cards = []
    for f in fotos:
        card = copy.copy(vivos[f.card_id])
        card.seguiu_para = f.card.sprint.nome
        card.projeto_atual_id = f.card.projeto_id
        card.projeto = f.projeto
        card.sprint_id = f.sprint_id
        card.nome = f.nome
        card.status = f.status
        card.responsavel = f.responsavel
        card.prioridade = f.prioridade
        card.data_inicio = f.data_inicio
        card.data_fim = f.data_fim
        card.finalizado_em = f.finalizado_em
        card.save = _somente_leitura
        cards.append(card)
    return cards


def apresentar_na_sprint(projetos, sprint):
    """Os projetos como a `sprint` os mostra (RF9).

    O cadastro é um só e diz onde o projeto está agora; a tela de uma sprint
    precisa dele com a sprint dela e, se encerrada, com a descrição que tinha
    então. São objetos só para leitura quando diferem do cadastro.
    """
    registros = {}
    if sprint.finalizada:
        registros = {r.projeto_id: r for r in ProjetoSprint.objects.filter(sprint=sprint)}
    projetos = list(projetos)
    for projeto in projetos:
        # O de monitoramento de feedback viaja junto sem ser de sprint nenhuma:
        # segue com a sprint sistêmica dele, e com todos os cards.
        # A TD não: numa sprint encerrada ela aparece como qualquer projeto que passou.
        if not projeto.fluxo and projeto.is_system and projeto.sprint and projeto.sprint.is_system:  # sprint-do-projeto: e o proprio projeto
            continue
        projeto.sprint_vista = sprint.pk
        registro = registros.get(projeto.pk)
        alterado = projeto.sprint_id != sprint.pk or (
            registro is not None and registro.descricao != projeto.descricao)
        if not alterado:
            continue
        projeto.sprint = sprint  # sprint-do-projeto: apresentação, a pedida
        if registro is not None:
            projeto.descricao = registro.descricao
        projeto.save = _somente_leitura
    return projetos


def filtro_de_arquivado(sprint, arquivado=False):
    """`Q` dos projetos (não) arquivados NAQUELA sprint.

    Encerrada, vale o registro: arquivar um projeto hoje não o tira das sprints
    em que ele trabalhou.
    """
    if sprint.finalizada:
        return Q(pk__in=ProjetoSprint.objects.filter(
            sprint=sprint, arquivado=arquivado).values('projeto_id'))
    # Aberta: arquivado com card encerrado nela ainda é da sprint.
    fora = Q(arquivado=True) & ~Q(pk__in=Card.objects.filter(
        sprint=sprint, status__in=CARD_STATUS_FECHADOS).values('projeto_id'))
    return fora if arquivado else ~fora


def arquivados_em_sprint_encerrada():
    """`{(projeto_id, sprint_id)}` do que estava arquivado quando a sprint fechou."""
    return set(ProjetoSprint.objects.filter(arquivado=True, sprint__finalizada=True)
               .values_list('projeto_id', 'sprint_id'))


def _q_pares(pares):
    condicao = Q(pk__in=[])
    for projeto_id, sprint_id in pares:
        condicao |= Q(projeto_id=projeto_id, sprint_id=sprint_id)
    return condicao


def q_fora_do_arquivo():
    """`Q` de card que o arquivamento do projeto não esconde, fora das sprints
    encerradas: o projeto está ativo, ou o card já foi encerrado numa sprint
    que ainda corre (o que foi feito continua contando).
    """
    return Q(projeto__arquivado=False) | Q(
        sprint__finalizada=False, status__in=CARD_STATUS_FECHADOS)


def cards_fora_do_arquivo():
    """Ids (subconsulta) dos cards cujo projeto NÃO estava arquivado na sprint deles.

    O projeto é um só em todas as sprints: arquivá-lo hoje não pode tirar os
    cards das sprints em que ele trabalhou. Sprint aberta vale
    `q_fora_do_arquivo`; encerrada, o registro. É o filtro de toda contagem que olha o passado —
    telas do dia a dia (quadro, prioridades, painel) continuam no estado atual.
    """
    return (Card.objects
            .filter(Q(sprint__finalizada=True) | q_fora_do_arquivo())
            .exclude(_q_pares(arquivados_em_sprint_encerrada()))
            .values('pk'))


def situacoes_de_quem_seguiu(*campos):
    """`{chave: [(status, data_fim, finalizado_em, projeto_atual_id)]}`.

    A chave é o valor do campo pedido ('sprint_id'), ou a tupla dos campos
    ('projeto_id', 'sprint_id').

    É o que as contagens precisam somar aos cards que ficaram. Projeto
    arquivado ou de sistema fica de fora, como nas contagens da sprint.
    """
    por_id = defaultdict(list)
    linhas = (passagens()
              .filter(projeto__is_system=False)
              .exclude(_q_pares(arquivados_em_sprint_encerrada()))
              .values_list(*campos, 'status', 'data_fim', 'finalizado_em', 'card__projeto_id'))
    for linha in linhas:
        chave = linha[:len(campos)]
        por_id[chave[0] if len(campos) == 1 else chave].append(tuple(linha[len(campos):]))
    return por_id


def _somente_leitura(*args, **kwargs):
    raise RuntimeError('Retrato de um card em sprint passada não se grava.')


def historico_do_card(card):
    """As sprints por onde o card passou, da mais antiga à atual.

    Aceita qualquer linha da cadeia: enquanto as cópias antigas existirem, abrir
    o card numa sprint passada mostra o mesmo histórico do card que segue. Sem
    foto nenhuma, devolve lista vazia: o card nunca saiu da sprint em que está.
    """
    vivo_pk = (CardSprintHistorico.objects.filter(card_origem_pk=card.pk)
               .values_list('card_id', flat=True).first()) or card.pk
    fotos = list(CardSprintHistorico.objects.filter(card_id=vivo_pk)
                 .select_related('sprint').order_by('sprint__data_inicio'))
    if not fotos:
        return []
    itens = [{
        'sprint': f.sprint.nome,
        'encerrada_em': f.sprint.fechamento_em,
        'status': f.status,
        'status_rotulo': f.status_rotulo,
        'responsavel_nome': f.responsavel_nome,
        'data_fim': f.data_fim,
        'finalizado_em': f.finalizado_em,
        'atual': False,
        'aberta_aqui': (f.card_origem_pk == card.pk
                        and f.sprint_id == card.sprint_id),
    } for f in fotos]
    # A sprint aberta não tem foto: entra a situação ao vivo do card que segue.
    vivo = Card.objects.select_related('sprint', 'responsavel').get(pk=vivo_pk)
    if not vivo.sprint.finalizada:
        itens.append({
            'sprint': vivo.sprint.nome,
            'encerrada_em': None,
            'status': vivo.status,
            'status_rotulo': _rotulo(_rotulos(), vivo),
            'responsavel_nome': _nome(vivo.responsavel),
            'data_fim': vivo.data_fim,
            'finalizado_em': vivo.finalizado_em,
            'atual': True,
            'aberta_aqui': vivo.pk == card.pk,
        })
    return itens


def linhas_do_historico(cadeias, ligacao):
    """Uma foto por card e por sprint FINALIZADA; a aberta ainda está ao vivo."""
    rotulos = _rotulos()
    registradas = set(CardSprintHistorico.objects.filter(ligacao=Ligacao.VIRADA)
                      .values_list('card_id', 'sprint_id'))
    linhas = []
    for cadeia in cadeias:
        atual = cadeia[-1]
        for c in cadeia:
            if not c.sprint.finalizada:
                continue
            if (atual.pk, c.sprint_id) in registradas:
                continue
            linhas.append(CardSprintHistorico(
                card_id=atual.pk,
                sprint_id=c.sprint_id,
                card_origem_pk=c.pk,
                ligacao=ligacao.get(c.pk, Ligacao.PRIMEIRA),
                **_dados_da_foto(c, rotulos),
            ))
    return linhas


@transaction.atomic
def gravar(linhas):
    CardSprintHistorico.objects.exclude(ligacao=Ligacao.VIRADA).delete()
    CardSprintHistorico.objects.bulk_create(linhas, batch_size=500)
