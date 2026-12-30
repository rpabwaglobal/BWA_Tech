"""A ponte entre a TD e os devs: a demanda, o aceite e o retorno de status.

VINCULA, NÃO COPIA. O card da TD continua sendo a fonte dos dados de negócio: a
demanda leva só o que um card comum já tem, e o resto é lido daqui na hora
(`dados_para_os_devs`), tanto em Aprovações quanto no card do dev.

INVARIANTE: existe demanda `aguardando` se, e só se, o card está em "Passagem para
Dev" sem resposta da Tecnologia. Sair da etapa por qualquer caminho a recolhe, e
enquanto ela espera o card não avança sozinho.

ORDEM DAS TRAVAS: sempre o card da TD antes da demanda.
"""
import logging

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.projects import demandas
from apps.projects.models import (
    CARD_STATUS_FECHADOS, Card, CardLogEventType, CardStatus, CardType, KanbanStage, Project,
)
from apps.projects.services import projeto_de_mesmo_nome

from . import campos, regras, servicos
from .etapas import DESENVOLVIMENTO, ESPECIFICACAO, HOMOLOGACAO, PASSAGEM, ROTULOS, TRIAGEM
from .models import ConfiguracaoTD, Iniciativa, Passagem, VinculoCard
from .opcoes import SituacaoItem, SituacaoPassagem

logger = logging.getLogger(__name__)


# ── O que vai para os devs ────────────────────────────────────────────────────

def dados_para_os_devs(ini, itens, config):
    """[{rotulo, valor, url}] da conferência, da fila de Aprovações e do card do dev."""
    c = ini.card
    ganho = [f'{campos.legivel(ini, campo)}{unidade}' for campo, unidade in (
        ('horas_mes', ' h por mês'), ('custo_mes', ' R$ por mês'), ('receita_ano', ' R$ por ano'))
        if getattr(ini, campo)]
    linhas = [
        ('Nome', c.nome, ''),
        ('Descrição', c.descricao, ''),
        ('DDO', ini.versao_ddo or ('Abrir' if ini.link_ddo else ''), ini.link_ddo),
        ('PRD', 'Abrir' if ini.link_prd else '', ini.link_prd),
        *((x.get('label') or 'Link', 'Abrir', x['url']) for x in c.links or []),
        ('Área', campos.legivel(c, 'area'), ''),
        ('Tipo', campos.legivel(c, 'tipo'), ''),
        ('Prioridade', campos.legivel(c, 'prioridade'), ''),
        ('Solicitante', c.solicitante_nome, ''),
        ('Contato', config.contato_nome, ''),
        ('Prazo para o solicitante', campos.legivel(c, 'prazo_solicitante'), ''),
        ('Projeto sugerido', ini.projeto_destino.nome if ini.projeto_destino_id else '', ''),
        ('Esforço', ini.esforco, ''),
        ('Dono do processo', ini.dono_processo, ''),
        ('Ganho estimado', ', '.join(ganho), ''),
        ('Base da estimativa', campos.legivel(ini, 'base_estimativa'), ''),
        ('Origem', f'Transformação Digital, card #{c.pk}', ''),
    ]
    linhas += [('Item desconsiderado', f'{item.texto}: {justificativa}', '')
               for item, situacao, justificativa in regras.situacoes_do_checklist(ini, itens)
               if situacao == SituacaoItem.DESCONSIDERADO]
    return [{'rotulo': r, 'valor': v, 'url': u} for r, v, u in linhas if v]


def _herdado_do_card_da_td(ini, config):
    """Os campos do card comum que nascem do card da TD (RF-32)."""
    c = ini.card
    links = []
    if ini.link_prd:
        links.append({'url': ini.link_prd, 'label': 'PRD'})
    if ini.link_ddo:
        links.append({'url': ini.link_ddo, 'label': f'DDO {ini.versao_ddo}'.strip()})
    # O Contato é o da TD, e não o do card: é para ele que vai o formulário de
    # feedback, que não tem link para gente de fora do time.
    return dict(
        descricao=c.descricao, prioridade=c.prioridade, area=c.area, tipo=c.tipo,
        solicitante_id=c.solicitante_id, solicitante_nome=c.solicitante_nome,
        contato_id=config.contato_id, contato_nome=config.contato_nome,
        contato_setor=config.contato_setor, prazo_solicitante=c.prazo_solicitante,
        links=[*links, *(c.links or [])])


# ── Demanda: criar, recolher, aceitar, devolver ───────────────────────────────

def _fila(projeto_td):
    fila = projeto_de_mesmo_nome('Sugestões', projeto_td.sprint)  # sprint-do-projeto: só dá o setor
    if fila is None:
        fila = Project.objects.filter(
            nome__iexact='Sugestões', arquivado=False, is_system=True).order_by('-pk').first()
    if fila is None or fila.arquivado:
        raise ValidationError({'detail': 'O projeto Sugestões, que é a fila de Aprovações, '
                                         'não existe ou está arquivado.'})
    return fila


def criar_demanda(ini, usuario, direto):
    from apps.projects.views import _avisar_aprovadores, _avisar_painel_de_solicitacoes

    config = ConfiguracaoTD.carregar()
    card = Card(nome=ini.card.nome, projeto=_fila(ini.card.projeto), criado_por=usuario,
                status=CardStatus.A_DESENVOLVER, **_herdado_do_card_da_td(ini, config))
    card._request_user = usuario
    card._log_proprio = True
    card.save()
    Passagem.objects.create(iniciativa=ini, card=card, direto=direto, criada_por=usuario)
    servicos.registrar(card, usuario, CardLogEventType.CRIADO,
                       f'Demanda criada pela Transformação Digital, do card #{ini.pk}.')
    _avisar_painel_de_solicitacoes(card, sempre_ids=(usuario.pk,))
    _avisar_aprovadores(
        card, 'manage_projects', 'demandas', 'Nova demanda para avaliar',
        f'"{card.nome}" veio da Transformação Digital e espera avaliação.', autor_id=usuario.pk)


def aguardando(ini):
    return next((p for p in ini.passagens.all()
                 if p.situacao == SituacaoPassagem.AGUARDANDO), None)


def _decidir(p, situacao, usuario, motivo=''):
    p.situacao, p.motivo = situacao, motivo
    p.decidida_por, p.decidida_em = usuario, timezone.now()
    p.save()


def recolher(ini, usuario):
    """RF-29. Chamada em TODA saída de "Passagem para Dev"; sem demanda, não faz nada."""
    from apps.projects.views import _avisar_painel_de_solicitacoes

    p = aguardando(ini)
    if p is None:
        return ''
    _decidir(p, SituacaoPassagem.RECOLHIDA, usuario)
    card = (Card.objects.select_for_update(of=('self',)).select_related('projeto')
            .filter(pk=p.card_id).first())
    # Se alguém já tirou o card da fila por fora, não é nosso para arquivar.
    if card is not None and demandas.na_fila(card):
        demandas.arquivar(card, usuario, 'Recolhida pela Transformação Digital.')
        _avisar_painel_de_solicitacoes(card, sempre_ids=(card.criado_por_id,))
    return '\nA demanda saiu da fila de Aprovações.'


def espera_resposta(card):
    """O card comum é uma demanda da TD ainda sem resposta?"""
    return Passagem.objects.filter(card_id=card.pk, situacao=SituacaoPassagem.AGUARDANDO).exists()


def travar_da_demanda(card):
    """A iniciativa (travada) de uma demanda da TD, ou `None` se for demanda comum."""
    p = Passagem.objects.filter(card_id=card.pk, situacao=SituacaoPassagem.AGUARDANDO).first()
    if p is None:
        return None
    ini = servicos._travar(Iniciativa(pk=p.iniciativa_id))
    # Relida DEPOIS da trava: podem ter recolhido enquanto esperávamos.
    if aguardando(ini) is None:
        raise ValidationError({'detail': 'A Transformação Digital recolheu esta demanda.'})
    return ini


def ao_aceitar(ini, cards, usuario):
    _decidir(aguardando(ini), SituacaoPassagem.ACEITA, usuario)
    VinculoCard.objects.bulk_create(
        [VinculoCard(iniciativa=ini, card=c, criado_por=usuario) for c in cards])
    nomes = '\n'.join(
        f'#{c.pk} "{c.nome}" ({c.projeto.nome}, {servicos.nome(c.responsavel)})' for c in cards)
    servicos.registrar(ini.card, usuario, CardLogEventType.ATUALIZADO,
                       f'Demanda aceita pela Tecnologia. Cards dos devs:\n{nomes}')
    _avisar(ini, 'Demanda aceita pela Tecnologia',
            f'"{ini.card.nome}" virou {len(cards)} card(s) dos devs.')
    sincronizar(ini.pk, usuario)


def ao_devolver(ini, motivo, usuario):
    p = aguardando(ini)
    _decidir(p, SituacaoPassagem.DEVOLVIDA, usuario, motivo)
    # A que foi direto da triagem nunca passou pela especificação: volta de onde saiu.
    destino = TRIAGEM if p.direto else ESPECIFICACAO
    servicos.mudar_etapa(ini, destino, usuario, (
        f'Demanda devolvida pela Tecnologia. Card de volta a "{ROTULOS[destino]}".'
        f'\nMotivo: {motivo}'))
    _avisar(ini, 'Demanda devolvida pela Tecnologia', f'"{ini.card.nome}": {motivo}')


def _avisar(ini, titulo, mensagem):
    transaction.on_commit(lambda: servicos.avisar_lider(ini.card, titulo, mensagem))


# ── O card da TD segue os cards dos devs ──────────────────────────────────────

@transaction.atomic
def sincronizar(ini_pk, usuario=None):
    """RF-36: anda o card enquanto a condição da etapa automática estiver cumprida.

    É chamada em tudo que pode cumprir a condição: status, vínculo, exclusão de um
    card dos devs, aceite e desbloqueio.
    """
    ini = servicos._travar(Iniciativa(pk=ini_pk))
    for origem, destino, motivo in (
            (PASSAGEM, DESENVOLVIMENTO, 'O primeiro card dos devs começou.'),
            (DESENVOLVIMENTO, HOMOLOGACAO, 'Todos os cards dos devs foram concluídos.')):
        if (ini.card.status != origem or ini.bloqueado or aguardando(ini)
                or not regras.condicao_automatica(ini, origem)):
            continue
        ini = servicos.mudar_etapa(ini, destino, usuario, (
            f'Status alterado de "{ROTULOS[origem]}" para "{ROTULOS[destino]}"'
            f'\nAutomático: {motivo}'))
        if destino == HOMOLOGACAO:
            _avisar(ini, 'Cards dos devs concluídos',
                    f'Todos os cards dos devs de "{ini.card.nome}" foram concluídos. '
                    'Hora de homologar.')
    return ini


def _rotulo(status):
    if status in CardStatus.values:
        return CardStatus(status).label
    etapa = KanbanStage.objects.filter(key=status).first()
    return etapa.label if etapa else status


def ao_mudar_status(card, antes, depois, usuario):
    """RF-37 e RF-36, no mesmo momento da mudança (RNF-06).

    Num savepoint: um defeito aqui não pode impedir o dev de mover o próprio card.
    A condição é relida por inteiro a cada mudança, então a próxima corrige.
    """
    try:
        with transaction.atomic():
            for ini_pk in list(VinculoCard.objects.filter(card_id=card.pk)
                               .order_by('iniciativa_id').values_list('iniciativa_id', flat=True)):
                ini = servicos._travar(Iniciativa(pk=ini_pk))
                servicos.registrar(
                    ini.card, usuario, CardLogEventType.ATUALIZADO,
                    f'Card dos devs #{card.pk} "{card.nome}": {_rotulo(antes)} → {_rotulo(depois)}')
                if (ini.card.status == HOMOLOGACAO and antes == CardStatus.FINALIZADO
                        and depois not in CARD_STATUS_FECHADOS):
                    # Não volta sozinho: quem homologa decide se o card recua.
                    _avisar(ini, 'Card dos devs reaberto',
                            f'"{card.nome}" foi reaberto com "{ini.card.nome}" em Homologação.')
                sincronizar(ini_pk, usuario)
    except Exception:
        logger.exception('TD: falha ao seguir o card dos devs %s', card.pk)


# ── Correção na homologação ───────────────────────────────────────────────────

@transaction.atomic
def abrir_correcao(ini, nome, descricao, projeto, responsavel, usuario):
    """RF-38: Bug no projeto dos cards que já existem, sem passar por Aprovações."""
    ini = servicos._travar(ini)
    if ini.card.status != HOMOLOGACAO:
        raise ValidationError({'detail': 'A correção é aberta com o card em Homologação.'})
    projetos = {v.card.projeto_id: v.card.projeto for v in ini.vinculos.all()
                if not v.card.projeto.is_system}
    destino = projetos.get(projeto) if projeto else (
        next(iter(projetos.values())) if len(projetos) == 1 else None)
    if destino is None:
        raise ValidationError({'projeto': ['Escolha o projeto de um dos cards vinculados.']})
    if destino.arquivado or destino.sprint.finalizada:  # sprint-do-projeto: onde o trabalho novo nasce
        raise ValidationError({'projeto': [
            f'"{destino.nome}" está arquivado ou fora de uma sprint aberta.']})
    config = ConfiguracaoTD.carregar()
    if not config.contato_id:
        raise ValidationError({'detail': 'Defina o Contato da TD em Etapas e regras.'})
    dados = {**_herdado_do_card_da_td(ini, config), 'descricao': descricao, 'tipo': CardType.BUG,
             # O prazo combinado era o da entrega, que já aconteceu.
             'prazo_solicitante': None}
    card = Card(nome=nome, projeto=destino, criado_por=usuario, responsavel=responsavel,
                status=CardStatus.A_DESENVOLVER, **dados)
    card._request_user = usuario
    card.save()
    VinculoCard.objects.create(iniciativa=ini, card=card, criado_por=usuario)
    servicos.registrar(ini.card, usuario, CardLogEventType.ATUALIZADO,
                       f'Correção aberta: #{card.pk} "{card.nome}" ({destino.nome})\n{descricao}')
    return servicos.consulta().get(pk=ini.pk)
