"""BUG2 (PRD de dez/2026): o sino enchia de avisos de prazo de TODAS as sprints.

`check_card_deadlines` varria o sistema inteiro, e o aviso de atraso so olhava
as ultimas 2 horas: card aberto numa sprint ja encerrada gerava um aviso novo a
cada 2 horas, para sempre. Em producao eram ~2.250 por dia e 357 mil acumulados.

Aqui se afirma o oposto de cada defeito, nos dois sentidos (sprint em andamento
AVISA; sprint finalizada NAO avisa; um por dia, mas amanha tem de novo), porque
um teste so do lado negativo passa igualmente bem numa tarefa que nunca avisa.
"""
import datetime as dt
import importlib
from unittest import mock

from django.apps import apps as apps_reais
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import SetorCatalogo
from apps.projects.models import (Card, CardStatus, Notification,
                                  NotificationType, Project, Sprint)
from apps.projects.tasks import check_card_deadlines

User = get_user_model()

# Meio-dia de um dia util qualquer: longe da virada do dia no fuso local, para
# "mais tres horas" continuar sendo o MESMO dia de calendario.
AGORA = timezone.make_aware(dt.datetime(2026, 12, 10, 12, 0))


# Sem Redis nos testes: o aviso tambem vai por WebSocket, e a camada em memoria
# evita tentar conectar em 127.0.0.1:6379.
@override_settings(CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}})
class _Cenario(TestCase):

    def setUp(self):
        self.dev = User.objects.create_user(
            username='dev_prazo', email='dev.prazo@example.com',
            password='x' * 12, role='desenvolvedor')
        self.setor = SetorCatalogo.objects.create(codename='setor_prazo', nome='Prazo')

    def _card(self, nome, finalizada, dias_de_atraso=3):
        sprint = Sprint.objects.create(
            nome=f'Sprint {nome}', data_inicio=AGORA - dt.timedelta(days=20),
            fechamento_em=AGORA + dt.timedelta(days=5), duracao_dias=25,
            supervisor=self.dev, setor=self.setor, finalizada=finalizada)
        projeto = Project.objects.create(nome=f'Projeto {nome}', sprint=sprint)
        return Card.objects.create(
            nome=nome, projeto=projeto, status=CardStatus.A_DESENVOLVER,
            responsavel=self.dev, criado_por=self.dev,
            data_fim=AGORA - dt.timedelta(days=dias_de_atraso))

    def _rodar(self, em):
        with mock.patch('django.utils.timezone.now', return_value=em):
            check_card_deadlines()

    def _avisos(self, card, tipo=NotificationType.CARD_OVERDUE):
        return Notification.objects.filter(card_id=card.id, tipo=tipo).count()


class EscopoDaSprintTests(_Cenario):

    def test_card_atrasado_de_sprint_em_andamento_avisa(self):
        """O lado POSITIVO: sem ele, uma tarefa que nunca avisa passaria."""
        card = self._card('ativo', finalizada=False)
        self._rodar(AGORA)
        self.assertEqual(self._avisos(card), 1)

    def test_card_atrasado_de_sprint_finalizada_nao_avisa(self):
        card = self._card('antigo', finalizada=True)
        self._rodar(AGORA)
        self.assertEqual(self._avisos(card), 0)


class UmAvisoPorDiaTests(_Cenario):

    def test_rodar_varias_vezes_no_mesmo_dia_avisa_uma_vez(self):
        """Era aqui que nascia o spam: a janela de 2 horas deixava um aviso
        novo a cada 2 horas enquanto o card seguisse atrasado."""
        card = self._card('ativo', finalizada=False)
        for horas in (0, 1, 3, 5, 8):
            self._rodar(AGORA + dt.timedelta(hours=horas))
        self.assertEqual(self._avisos(card), 1)

    def test_no_dia_seguinte_avisa_de_novo(self):
        """O lembrete diario continua: card atrasado da sprint atual segue
        sendo lembrado, uma vez por dia."""
        card = self._card('ativo', finalizada=False)
        self._rodar(AGORA)
        self._rodar(AGORA + dt.timedelta(days=1))
        self._rodar(AGORA + dt.timedelta(days=1, hours=2))
        self.assertEqual(self._avisos(card), 2)


class LimpezaDoAcumuladoTests(_Cenario):
    """A migracao 0069 chamada com os models reais."""

    def _migracao(self):
        return importlib.import_module(
            'apps.projects.migrations.0069_silencia_avisos_de_prazo_de_sprint_finalizada')

    def _aviso(self, card, tipo=NotificationType.CARD_OVERDUE):
        return Notification.objects.create(
            usuario=self.dev, tipo=tipo, titulo='t', mensagem='m', card_id=card.id)

    def test_marca_so_os_avisos_de_prazo_de_sprint_finalizada(self):
        antigo = self._card('antigo', finalizada=True)
        ativo = self._card('ativo', finalizada=False)
        de_prazo_antigo = self._aviso(antigo)
        de_prazo_ativo = self._aviso(ativo)
        outro_tipo_antigo = self._aviso(antigo, NotificationType.CARD_MOVED)

        self._migracao().marca_como_lidas(apps_reais, None)

        for n in (de_prazo_antigo, de_prazo_ativo, outro_tipo_antigo):
            n.refresh_from_db()
        self.assertTrue(de_prazo_antigo.lida)
        # O que NAO era para tocar continua nao lido.
        self.assertFalse(de_prazo_ativo.lida)
        self.assertFalse(outro_tipo_antigo.lida)

    def test_nao_apaga_nada_e_e_idempotente(self):
        antigo = self._card('antigo', finalizada=True)
        self._aviso(antigo)
        self._migracao().marca_como_lidas(apps_reais, None)
        self._migracao().marca_como_lidas(apps_reais, None)
        self.assertEqual(Notification.objects.count(), 1)
