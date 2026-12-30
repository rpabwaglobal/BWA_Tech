"""Toda gravação da TD passa por aqui: mover, bloquear, pendências, checklist...

Cada função grava a mudança E a linha da timeline na mesma transação (RNF-04).
A API comum de cards recusa os cards da TD (`apps.projects.views`), então não há
outro caminho de escrita pela interface.
"""
from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.projects.models import (
    Card, CardLog, CardLogEventType, NotificationType,
)
from apps.projects.notification_utils import send_notification

from . import regras
from .estrutura import projeto_da_td
from .etapas import DESCOBERTA, ENCERRADAS, ENTRADA, INVIABILIZADO, PASSAGEM, ROTULOS
from .models import (
    ConfiguracaoTD, EtapaPercorrida, Iniciativa, ItemChecklist, Pendencia, RespostaChecklist,
    VinculoCard,
)
from .opcoes import MotivoInviabilizacao, SituacaoItem


class PassagemRecusada(Exception):
    """O card não pode ir para lá. `faltam` são as `Exigencia` não cumpridas."""

    def __init__(self, avaliacao):
        self.avaliacao = avaliacao
        super().__init__(avaliacao.motivo or 'Faltam itens para avançar.')


def nome(usuario):
    return (usuario.get_full_name() or usuario.username) if usuario else 'sem responsável'


def registrar(card, usuario, tipo, texto):
    CardLog.objects.create(card=card, usuario=usuario, tipo_evento=tipo, descricao=texto)


def consulta():
    return (Iniciativa.objects
            .filter(card__projeto__fluxo='transformacao_digital')
            .select_related('card__responsavel', 'card__projeto', 'card__criado_por',
                            'responsavel_tecnico', 'projeto_destino')
            .prefetch_related('pendencias__resolvida_por', 'respostas', 'percurso',
                              'vinculos__card__projeto', 'vinculos__card__responsavel',
                              'passagens__decidida_por'))


def itens_ativos():
    return list(ItemChecklist.objects.filter(ativo=True))


def vagas_na_descoberta(config=None):
    config = config or ConfiguracaoTD.carregar()
    ocupadas = Card.objects.filter(
        projeto__fluxo='transformacao_digital', status=DESCOBERTA).count()
    return config.limite_descoberta - ocupadas


def _travar(ini):
    """Relê a iniciativa com trava: duas pessoas movendo o mesmo card não podem
    decidir sobre o mesmo estado antigo."""
    Card.objects.select_for_update(of=('self',)).get(pk=ini.pk)
    return consulta().get(pk=ini.pk)


def _exigir_aberta(ini):
    if ini.card.status == INVIABILIZADO:
        raise ValidationError({'detail': 'Card inviabilizado. Reabra-o na Entrada para editar.'})


# ── Movimento ─────────────────────────────────────────────────────────────────

def entrar_na_etapa(ini, etapa, quando):
    """Fecha a permanência atual e abre a nova (RF-08)."""
    ini.percurso.filter(ate__isnull=True).update(ate=quando)
    EtapaPercorrida.objects.create(iniciativa=ini, etapa=etapa, desde=quando)


@transaction.atomic
def mudar_etapa(ini, destino, usuario, texto, evento=CardLogEventType.MOVIMENTADO, motivo=''):
    """Grava a etapa e a linha da timeline. NÃO decide nada: quem chama já perguntou
    a `regras` (ou é a Tecnologia devolvendo, ou o avanço automático)."""
    ini.card.status = destino
    ini.card._request_user = usuario
    if motivo:
        ini.card._log_motivo = motivo
    ini.card.save()
    ini.etapa_desde = timezone.now()
    ini.save()
    entrar_na_etapa(ini, destino, ini.etapa_desde)
    registrar(ini.card, usuario, evento, texto)
    return consulta().get(pk=ini.pk)


@transaction.atomic
def mover(ini, destino, usuario, motivo='', observacao='', confirmado=False, direto=False):
    """Muda a etapa a pedido de uma pessoa, se as regras deixarem.

    `direto` é o envio da triagem aos devs, sem descoberta (RF-16).

    Devolve `(iniciativa, avaliacao)`; com `avaliacao.confirmar` e sem
    `confirmado`, nada é gravado. Levanta `PassagemRecusada` quando não pode.
    """
    from . import passagem

    if direto:
        destino = PASSAGEM
    if destino not in ROTULOS:
        raise ValidationError({'destino': ['Etapa inválida.']})
    # A trava na configuração serializa os movimentos: sem ela, dois cards
    # poderiam ocupar juntos a última vaga da descoberta (RF-06).
    config = ConfiguracaoTD.carregar(travar=True)
    ini = _travar(ini)
    origem = ini.card.status
    if destino == origem:
        return ini, None
    if direto:
        avaliacao = regras.avaliar_envio_direto(ini, bool(config.contato_id))
    else:
        avaliacao = regras.avaliar(ini, destino, itens_ativos(), vagas_na_descoberta(config),
                                   bool(config.contato_id))
    if not avaliacao.liberado:
        raise PassagemRecusada(avaliacao)
    if avaliacao.confirmar and not confirmado:
        return ini, avaliacao

    texto = f'Status alterado de "{ROTULOS[origem]}" para "{ROTULOS[destino]}"'
    evento = CardLogEventType.MOVIMENTADO
    if avaliacao.tipo == 'inviabilizar':
        if motivo not in MotivoInviabilizacao.values:
            raise ValidationError({'motivo': ['Escolha o motivo da inviabilização.']})
        ini.motivo_inviabilizacao, ini.observacao_inviabilizacao = motivo, observacao.strip()
        texto += f'\nMotivo: {ini.get_motivo_inviabilizacao_display()}'
        if ini.observacao_inviabilizacao:
            texto += f'\nObservação: {ini.observacao_inviabilizacao}'
        # Fora do funil não há o que bloquear; a timeline guarda o que havia.
        _limpar_bloqueio(ini)
    elif avaliacao.tipo == 'reabrir':
        evento = CardLogEventType.REABERTO
        ini.motivo_inviabilizacao = ini.observacao_inviabilizacao = ''
    elif direto:
        texto += '\nEnviado direto aos devs, sem passar pela descoberta.'

    if origem == PASSAGEM:
        texto += passagem.recolher(ini, usuario)
    ini = mudar_etapa(ini, destino, usuario, texto, evento, motivo=(
        ini.get_motivo_inviabilizacao_display() if avaliacao.tipo == 'inviabilizar' else ''))
    if destino == PASSAGEM and avaliacao.tipo == 'avancar':
        passagem.criar_demanda(ini, usuario, direto)
        ini = consulta().get(pk=ini.pk)
    return ini, None


# ── Criação ───────────────────────────────────────────────────────────────────

def avisar_lider(card, titulo, mensagem):
    """O Líder TD é o dono (e o segundo dono) do projeto da TD. Sem dono definido,
    vai para quem tem a permissão, para o aviso não se perder em silêncio."""
    from apps.accounts.permissions import usuarios_com_perm_qs

    projeto = card.projeto
    ids = {i for i in (projeto.dono_id, projeto.segundo_dono_id) if i}
    if not ids:
        ids = set(usuarios_com_perm_qs('manage_transformacao_digital')
                  .values_list('id', flat=True))
    for uid in ids:
        # `CARD_UPDATED`, e não `CARD_CREATED`: este último vem DESLIGADO nas
        # preferências de todo mundo, e o aviso não chegaria a ninguém.
        send_notification(uid, NotificationType.CARD_UPDATED, titulo, mensagem,
                          card_id=card.pk, project_id=projeto.pk,
                          metadata={'card_nome': card.nome, 'fluxo': 'transformacao_digital'})


@transaction.atomic
def criar(dados_card, dados_iniciativa, usuario):
    """Nova demanda (RF-21): card em Entrada, e o Líder TD avisado."""
    projeto = projeto_da_td()
    if projeto is None:
        raise ValidationError({'detail': 'A Transformação Digital ainda não foi preparada.'})
    # Área, Tipo e Prioridade nascem VAZIOS, e não com o padrão do modelo: um
    # "Backend" que ninguém escolheu contaria como campo preenchido.
    card = Card(projeto=projeto, status=ENTRADA, criado_por=usuario, area='', tipo='',
                prioridade='', **dados_card)
    # Quem recebe a demanda é quem conduz. O campo continua editável.
    card.responsavel = card.responsavel or usuario
    card._request_user = usuario
    card._log_proprio = True
    card.save()
    ini = Iniciativa.objects.create(card=card, **dados_iniciativa)
    entrar_na_etapa(ini, ENTRADA, ini.etapa_desde)
    registrar(card, usuario, CardLogEventType.CRIADO,
              f'Demanda "{card.nome}" criada na Transformação Digital, em Entrada.')
    quem = usuario.get_full_name() or usuario.username
    transaction.on_commit(lambda: avisar_lider(
        card, 'Nova demanda na Transformação Digital',
        f'"{card.nome}" entrou no funil, criada por {quem}.'))
    return consulta().get(pk=ini.pk)


# ── Campos ────────────────────────────────────────────────────────────────────

@transaction.atomic
def salvar_campos(ini, dados_card, dados_iniciativa, usuario):
    """Grava os campos e uma linha de timeline com o antes e o depois (RF-13)."""
    from .campos import retrato

    ini = _travar(ini)
    _exigir_aberta(ini)
    card = ini.card
    antes = retrato(ini)
    for campo, valor in dados_card.items():
        setattr(card, campo, valor)
    for campo, valor in dados_iniciativa.items():
        setattr(ini, campo, valor)

    # RF-19: a prioridade é sugerida quando a pontuação se completa e acompanha as
    # notas enquanto ninguém escolher à mão.
    if 'prioridade' in dados_card:
        ini.prioridade_automatica = False
    if (not card.prioridade or ini.prioridade_automatica) and regras.pontuacao(ini) is not None:
        card.prioridade = regras.prioridade_sugerida(ini)
        ini.prioridade_automatica = True

    depois = retrato(ini)
    linhas = [f'{rotulo}: {antes[rotulo] or "(vazio)"} → {texto or "(vazio)"}'
              for rotulo, texto in depois.items() if antes[rotulo] != texto]
    # O `post_save` do card também escreve uma linha de "Alteração"; aqui ela sairia
    # repetida, porque a nossa já traz os campos do card.
    card._request_user = usuario
    card._log_proprio = True
    card.save()
    ini.save()
    if linhas:
        registrar(card, usuario, CardLogEventType.ATUALIZADO, '\n'.join(linhas))
    return consulta().get(pk=ini.pk)


# ── Bloqueio ──────────────────────────────────────────────────────────────────

def _limpar_bloqueio(ini):
    ini.bloqueado, ini.bloqueio_desde = False, None
    ini.bloqueio_motivo = ini.bloqueio_de_quem = ''


@transaction.atomic
def bloquear(ini, motivo, de_quem, desde, usuario):
    ini = _travar(ini)
    if ini.card.status in ENCERRADAS:
        raise ValidationError({'detail': 'Card encerrado não pode ser bloqueado.'})
    ini.bloqueado = True
    ini.bloqueio_motivo, ini.bloqueio_de_quem, ini.bloqueio_desde = motivo, de_quem, desde
    ini.save()
    registrar(ini.card, usuario, CardLogEventType.PENDENCIA,
              f'Card bloqueado em "{ROTULOS[ini.card.status]}", esperando {de_quem} '
              f'desde {desde:%d/%m/%Y}.\nMotivo: {motivo}')
    return consulta().get(pk=ini.pk)


@transaction.atomic
def desbloquear(ini, usuario):
    ini = _travar(ini)
    if ini.bloqueado:
        dias = (timezone.localdate() - ini.bloqueio_desde).days
        texto = f'Card desbloqueado depois de {dias} dia(s). Esperava {ini.bloqueio_de_quem}.'
        _limpar_bloqueio(ini)
        ini.save()
        registrar(ini.card, usuario, CardLogEventType.PENDENCIA, texto)
    # O bloqueio segura também o avanço automático; solto, o card alcança os devs.
    return _seguir_os_devs(ini, usuario)


def _seguir_os_devs(ini, usuario):
    from . import passagem

    passagem.sincronizar(ini.pk, usuario)
    return consulta().get(pk=ini.pk)


# ── Pendências ────────────────────────────────────────────────────────────────

@transaction.atomic
def abrir_pendencia(ini, dados, usuario):
    ini = _travar(ini)
    _exigir_aberta(ini)
    numero = (ini.pendencias.aggregate(m=Max('numero'))['m'] or 0) + 1
    p = Pendencia.objects.create(iniciativa=ini, numero=numero, **dados)
    registrar(ini.card, usuario, CardLogEventType.PENDENCIA,
              f'Pendência {p.codigo} aberta, esperando {p.de_quem}'
              f'{" (bloqueia a passagem)" if p.bloqueia else ""}: {p.descricao}')
    return consulta().get(pk=ini.pk)


@transaction.atomic
def alterar_pendencia(ini, pendencia_id, dados, resolvida, usuario):
    ini = _travar(ini)
    _exigir_aberta(ini)
    p = Pendencia.objects.filter(iniciativa=ini, pk=pendencia_id).first()
    if p is None:
        raise ValidationError({'detail': 'Pendência não encontrada neste card.'})
    partes = []
    rotulos = {'descricao': 'descrição', 'de_quem': 'esperando', 'aberta_em': 'aberta em',
               'bloqueia': 'bloqueia'}
    for campo, valor in dados.items():
        antes = getattr(p, campo)
        if antes != valor:
            def _t(v):
                return {True: 'sim', False: 'não'}[v] if isinstance(v, bool) else str(v)
            partes.append(f'{rotulos[campo]}: {_t(antes)} → {_t(valor)}')
            setattr(p, campo, valor)
    if resolvida is not None and resolvida != bool(p.resolvida_em):
        p.resolvida_em = timezone.now() if resolvida else None
        p.resolvida_por = usuario if resolvida else None
        partes.append('resolvida' if resolvida else 'reaberta')
    if partes:
        p.save()
        registrar(ini.card, usuario, CardLogEventType.PENDENCIA,
                  f'Pendência {p.codigo}: {"; ".join(partes)}')
    return consulta().get(pk=ini.pk)


# ── Checklist ─────────────────────────────────────────────────────────────────

@transaction.atomic
def responder_checklist(ini, item_id, situacao, justificativa, usuario):
    ini = _travar(ini)
    _exigir_aberta(ini)
    item = ItemChecklist.objects.filter(pk=item_id, ativo=True).first()
    if item is None:
        raise ValidationError({'item': ['Item do checklist não encontrado.']})
    if situacao not in SituacaoItem.values:
        raise ValidationError({'situacao': ['Situação inválida.']})
    justificativa = (justificativa or '').strip()
    if situacao != SituacaoItem.DESCONSIDERADO:
        justificativa = ''
    elif not justificativa:
        raise ValidationError(
            {'justificativa': ['Justifique por que o item não cabe nesta iniciativa.']})
    r, _ = RespostaChecklist.objects.get_or_create(iniciativa=ini, item=item)
    if (r.situacao, r.justificativa) != (situacao, justificativa):
        antes = r.get_situacao_display()
        r.situacao, r.justificativa = situacao, justificativa
        r.save()
        texto = f'Checklist: "{item.texto}": {antes} → {r.get_situacao_display()}'
        if justificativa:
            texto += f'\nJustificativa: {justificativa}'
        registrar(ini.card, usuario, CardLogEventType.ATUALIZADO, texto)
    return consulta().get(pk=ini.pk)


# ── Vínculos com os cards dos devs ────────────────────────────────────────────

@transaction.atomic
def vincular(ini, card_dev, usuario):
    ini = _travar(ini)
    _exigir_aberta(ini)
    if card_dev.projeto.is_system:
        raise ValidationError({'card': ['Vincule um card de projeto dos devs.']})
    _v, novo = VinculoCard.objects.get_or_create(
        iniciativa=ini, card=card_dev, defaults={'criado_por': usuario})
    if novo:
        registrar(ini.card, usuario, CardLogEventType.ATUALIZADO,
                  f'Card dos devs vinculado: #{card_dev.pk} "{card_dev.nome}" '
                  f'({card_dev.projeto.nome})')
    return _seguir_os_devs(ini, usuario)


@transaction.atomic
def desvincular(ini, card_id, usuario):
    ini = _travar(ini)
    _exigir_aberta(ini)
    v = ini.vinculos.filter(card_id=card_id).select_related('card').first()
    if v is not None:
        texto = f'Card dos devs desvinculado: #{v.card_id} "{v.card.nome}"'
        v.delete()
        registrar(ini.card, usuario, CardLogEventType.ATUALIZADO, texto)
    return _seguir_os_devs(ini, usuario)


