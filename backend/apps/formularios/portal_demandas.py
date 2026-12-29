"""Demandas de Processos do Portal, na aba própria de Aprovações.

Segue o Suporte: o dado mora no Portal, o BWA Tech entra com o usuário de serviço (`PORTAL_*`),
passa pelo mesmo disjuntor e grava o aceite ou a recusa direto lá. Não há cópia local.

As rotas do Portal ficam fora de `/api/formularios/` de propósito: o proxy genérico repassa aquele
caminho para qualquer autenticado, e avaliar demanda exige `accounts.manage_projects`.
"""
import logging
import uuid

import requests
from django.conf import settings
from rest_framework import permissions, serializers, status
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .portal_auth import PortalLoginError, invalidate_portal_token_cache, login_on_portal_cached
from .portal_disjuntor import PortalIndisponivel, disjuntor

logger = logging.getLogger(__name__)

#: Quem avalia: a mesma permissão da fila "Demandas a avaliar".
PERMISSAO = 'accounts.manage_projects'
CAMINHO = '/api/demandas-processos/tecnologia/demandas/'
TEMPO_LIMITE = (4, 15)


class FalhaNoPortal(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = 'Não foi possível falar com o Portal. Tente novamente.'


def _chamar(metodo: str, caminho: str = '', **extra):
    base = (getattr(settings, 'PORTAL_BASE_URL', '') or '').strip().rstrip('/')
    if not base:
        raise FalhaNoPortal('PORTAL_BASE_URL não configurada.')
    try:
        disjuntor.antes_de_tentar()
        try:
            for tentativa in (1, 2):
                resposta = requests.request(
                    metodo, f'{base}{CAMINHO}{caminho}', timeout=TEMPO_LIMITE,
                    headers={'Authorization': f'Bearer {login_on_portal_cached()}',
                             'Accept': 'application/json'},
                    **extra)
                if resposta.status_code == 401 and tentativa == 1:
                    invalidate_portal_token_cache()
                    continue
                break
        except requests.RequestException:
            disjuntor.registrar_falha()
            raise
    except (PortalIndisponivel, PortalLoginError, requests.RequestException) as erro:
        logger.warning('Demandas de processos: Portal indisponível (%s)', type(erro).__name__)
        raise FalhaNoPortal() from erro
    disjuntor.registrar_sucesso()

    if resposta.status_code == 404:
        raise NotFound('Demanda não encontrada ou já avaliada.')
    if resposta.status_code == 409:
        raise ValidationError({'detail': 'Esta demanda já foi avaliada.'})
    if resposta.status_code == 403:
        raise FalhaNoPortal('O usuário de serviço não tem permissão para as demandas no Portal.')
    if not resposta.ok:
        logger.warning('Demandas de processos: Portal respondeu %s', resposta.status_code)
        raise FalhaNoPortal()
    return resposta.json() if resposta.content else None


def identificador(demanda_id) -> str:
    """Só UUID entra no caminho da chamada ao Portal."""
    try:
        return str(uuid.UUID(str(demanda_id)))
    except ValueError:
        raise ValidationError({'detail': 'Demanda de processos inválida.'})


def listar() -> list:
    return _chamar('GET')


def responder(demanda_id, user, situacao: str, justificativa: str = '') -> None:
    """Grava o aceite ou a recusa no Portal. Só a primeira resposta vale lá."""
    if not user.has_perm(PERMISSAO):
        raise PermissionDenied('Você não tem permissão para avaliar demandas de processos.')
    _chamar('POST', f'{identificador(demanda_id)}/resposta/', json={
        'situacao': situacao,
        'justificativa': justificativa,
        'avaliado_por_nome': user.get_full_name() or user.username,
    })


def enviar_andamento(card) -> None:
    """Status e data final prevista do card, para o card de origem no Portal."""
    prazo = card.data_fim_prevista
    _chamar('POST', f'{identificador(card.demanda_processos)}/andamento/', json={
        'status': card.get_status_display(),
        'prazo': prazo.isoformat() if prazo else None,
    })


def reenviar_andamentos() -> int:
    """Rede de segurança do envio na hora: o que falhou (Portal fora do ar) chega na rodada seguinte."""
    from datetime import timedelta

    from django.db.models import Q
    from django.utils import timezone

    from apps.projects.models import Card, CardStatus

    recentes = Q(updated_at__gte=timezone.now() - timedelta(days=1))
    cards = Card.objects.filter(demanda_processos__isnull=False).filter(
        ~Q(status=CardStatus.FINALIZADO) | recentes)
    enviados = 0
    for card in cards:
        try:
            enviar_andamento(card)
            enviados += 1
        except APIException as erro:
            logger.warning('Andamento de %s não enviado: %s', card.pk, erro.detail)
    return enviados


def avisar_demandas_novas() -> int:
    """Sino de quem avalia, uma vez por demanda. Devolve quantas demandas foram avisadas."""
    from apps.accounts.permissions import usuarios_com_perm_qs
    from apps.projects.models import Notification, NotificationType
    from apps.projects.notification_utils import send_notification

    avisadas = 0
    for demanda in listar():
        if Notification.objects.filter(metadata__demanda=demanda['codigo']).exists():
            continue
        for user_id in usuarios_com_perm_qs(PERMISSAO.removeprefix('accounts.')).values_list('id', flat=True):
            send_notification(
                user_id=user_id, tipo=NotificationType.CARD_UPDATED,
                titulo='Nova demanda de processos',
                mensagem=f'"{demanda["titulo"]}" ({demanda["codigo"]}) aguarda avaliação.',
                metadata={'abrir': 'aprovacoes', 'aba': 'processos', 'demanda': demanda['codigo']})
        avisadas += 1
    return avisadas


class PodeAvaliar(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.has_perm(PERMISSAO))


class _DaAba(APIView):
    permission_classes = [permissions.IsAuthenticated, PodeAvaliar]


class DemandasDeProcessoView(_DaAba):
    def get(self, request):
        return Response(listar())


class DemandaDeProcessoView(_DaAba):
    def get(self, request, demanda_id):
        return Response(_chamar('GET', f'{identificador(demanda_id)}/'))


class RecusaSerializer(serializers.Serializer):
    justificativa = serializers.CharField(
        max_length=2000,
        error_messages={
            'required': 'Informe a justificativa da recusa.',
            'blank': 'Informe a justificativa da recusa.',
        })


class RecusarDemandaView(_DaAba):
    def post(self, request, demanda_id):
        entrada = RecusaSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        responder(demanda_id, request.user, 'recusada', entrada.validated_data['justificativa'])
        return Response(status=status.HTTP_204_NO_CONTENT)
