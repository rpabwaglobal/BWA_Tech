"""A fila de demandas a avaliar: o que é uma demanda, aceitar e arquivar.

Demanda não é um modelo: é um card do projeto sistêmico "Sugestões" em
`a_desenvolver`. Aceitar MOVE esse card para a sprint e o projeto escolhidos
(nada é recriado) e, se preciso, cria outros ao lado dele. Recusar arquiva em
"Projetos Descartados".

A demanda que veio da Transformação Digital passa por aqui também; o que só ela
tem (vínculo, volta do card, avisos ao Líder TD) mora em `transformacao.passagem`.
"""
from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from . import log_projeto
from .models import (
    Card, CardLog, CardLogEventType, CardStatus, Project, ProjetoLogAcao, ProjetoSprint, Sprint,
)
from .services import _norm_nome_projeto, projeto_de_mesmo_nome, trazer_projeto_para_sprint

# Nome dos dois projetos sistemicos deste fluxo. Vivem aqui como constante
# porque o nome E o identificador: nao ha flag no card dizendo "isto e uma
# demanda" — a fila da tela e "cards de Sugestoes com status a_desenvolver".
PROJETO_DAS_DEMANDAS = 'sugestões'
PROJETO_DOS_DESCARTADOS = 'Projetos Descartados'


def e_projeto_das_demandas(projeto):
    return bool(projeto) and _norm_nome_projeto(projeto.nome) == PROJETO_DAS_DEMANDAS


def na_fila(card):
    return e_projeto_das_demandas(card.projeto) and card.status == CardStatus.A_DESENVOLVER


class CardDoAceiteSerializer(serializers.Serializer):
    nome = serializers.CharField(max_length=200)
    projeto = serializers.PrimaryKeyRelatedField(
        queryset=Project.objects.filter(is_system=False, arquivado=False))
    responsavel = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.filter(is_active=True), required=False, allow_null=True)


class AceiteSerializer(serializers.Serializer):
    sprint = serializers.PrimaryKeyRelatedField(
        queryset=Sprint.objects.filter(is_system=False, finalizada=False))
    cards = CardDoAceiteSerializer(many=True, allow_empty=False, max_length=20)

    def validate(self, attrs):
        projetos = {c['projeto'].pk: c['projeto'] for c in attrs['cards']}
        nela = set(ProjetoSprint.objects.filter(
            sprint=attrs['sprint'], projeto__in=projetos).values_list('projeto_id', flat=True))
        fora = [p.nome for pk, p in projetos.items() if pk not in nela]
        if fora:
            raise serializers.ValidationError(
                {'cards': [f'Projeto fora desta sprint: {", ".join(fora)}.']})
        return attrs


#: O que os outros cards do aceite herdam do primeiro, que é a própria demanda.
HERDADOS = ('descricao', 'script_url', 'prioridade', 'area', 'tipo', 'solicitante_id',
            'solicitante_nome', 'contato_id', 'contato_nome', 'contato_setor',
            'prazo_solicitante', 'links', 'gerar_formulario_feedback')


@transaction.atomic
def aceitar(card, sprint, itens, usuario):
    """Transforma a demanda em trabalho. Devolve os cards, o primeiro é a demanda."""
    from apps.transformacao import passagem

    # A TD é travada ANTES da demanda, na mesma ordem de `servicos.mover`: na ordem
    # contrária, aceitar e recolher ao mesmo tempo travariam um ao outro.
    da_td = passagem.travar_da_demanda(card)
    card = _travar(card)
    if da_td is not None and any(i.get('responsavel') is None for i in itens):
        raise ValidationError({'cards': ['Escolha o responsável de cada card.']})

    primeiro, *outros = itens
    card.nome, card.projeto, card.sprint = primeiro['nome'], primeiro['projeto'], sprint
    card.responsavel = primeiro.get('responsavel') or card.responsavel
    if da_td is not None:
        card.gerar_formulario_feedback = True
    card._request_user = usuario
    card.save()
    if card.sprint_id != sprint.pk:
        # `Card.save` só respeita a sprint informada quando ela MUDA. Se a fila de
        # demandas já estava na escolhida, ele poria a sprint atual do projeto.
        Card.objects.filter(pk=card.pk).update(sprint=sprint)
        card.sprint = sprint
    cards = [card]
    for item in outros:
        novo = Card(nome=item['nome'], projeto=item['projeto'], sprint=sprint,
                    responsavel=item.get('responsavel'), criado_por=card.criado_por,
                    status=CardStatus.A_DESENVOLVER, **{c: getattr(card, c) for c in HERDADOS})
        novo._request_user = usuario
        novo.save()
        cards.append(novo)
    for c in cards:
        CardLog.objects.create(
            card=c, usuario=usuario, tipo_evento=CardLogEventType.ATUALIZADO,
            descricao=f'Demanda aceita em "{c.projeto.nome}", {sprint.nome}.')
        log_projeto.registrar(c.projeto, ProjetoLogAcao.CARD_CRIADO, usuario, c.nome)
    if da_td is not None:
        passagem.ao_aceitar(da_td, cards, usuario)
    return cards


@transaction.atomic
def recusar(card, usuario, motivo=''):
    from apps.transformacao import passagem

    da_td = passagem.travar_da_demanda(card)
    card = _travar(card)
    if da_td is not None and not motivo:
        raise ValidationError({'motivo': ['Informe o motivo da devolução.']})
    arquivar(card, usuario, motivo)
    if da_td is not None:
        passagem.ao_devolver(da_td, motivo, usuario)
    return card


def _travar(card):
    card = Card.objects.select_for_update(of=('self',)).select_related('projeto').get(pk=card.pk)
    if not na_fila(card):
        # Duplo clique, ou duas pessoas avaliando a mesma fila.
        raise ValidationError({'detail': 'Esta demanda já foi avaliada.'})
    return card


def arquivar(card, usuario=None, motivo=''):
    """Encerra a demanda em "Projetos Descartados", sem apagar nada.

    O STATUS TAMBEM MUDA, e nao so o projeto: mantendo `a_desenvolver`, a demanda
    recusada ficaria para sempre na conta de trabalho em aberto (o dashboard so
    descarta um projeto quando ELE e a sprint sao sistemicos, e a sprint aqui e
    real). `inviabilizado` ja e o encerramento sem entrega.
    """
    projeto = card.projeto
    # O descarte acompanha a sprint da demanda, em vez de um deposito unico: e o
    # mesmo desenho de "Sugestoes" e "Suporte", e mantem a recusa perto do ciclo
    # em que ela aconteceu.
    descartados = projeto_de_mesmo_nome(PROJETO_DOS_DESCARTADOS, projeto.sprint)  # sprint-do-projeto: o descarte fica junto
    if descartados is not None:
        trazer_projeto_para_sprint(descartados, projeto.sprint)  # sprint-do-projeto: idem
    if descartados is None:
        # Quem cria e o servidor, para nascer `is_system`: criado pela tela, seria
        # um projeto comum e cada recusa viraria card aberto em todo painel.
        descartados = Project.objects.create(
            nome=PROJETO_DOS_DESCARTADOS,
            descricao='Demandas recusadas na avaliação.',
            sprint=projeto.sprint,  # sprint-do-projeto: o descarte nasce onde a demanda esta
            setor=projeto.setor,
            is_system=True,
        )
    elif not descartados.is_system:
        # A replicacao antiga de sprint nao carregava `is_system`, e ha copias
        # desmarcadas na base: voltariam a contar como projeto de trabalho.
        descartados.is_system = True
        descartados.save(update_fields=['is_system', 'updated_at'])

    card.projeto = descartados
    card.status = CardStatus.INVIABILIZADO
    if usuario is not None:
        card._request_user = usuario
    if motivo:
        card._log_motivo = motivo
    card.save(update_fields=['projeto', 'status', 'updated_at'])
    if motivo:
        CardLog.objects.create(
            card=card, usuario=usuario, tipo_evento=CardLogEventType.ATUALIZADO,
            descricao=f'Demanda recusada.\nMotivo: {motivo}')
