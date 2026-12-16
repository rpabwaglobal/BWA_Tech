"""`cards/priorities_view/`: a pagina de Prioridades.

Dois defeitos reais guardados aqui:

- `test_dia_devolve_200_com_cards_de_mais_de_um_usuario`: a ordenacao final
  usava `prioridade_order`, nome que nao existe (o dicionario e
  `PRIORIDADE_PESO`). O `NameError` so disparava quando ALGUEM tinha card, e
  entao o endpoint inteiro respondia 500 e a pagina ficava vazia.
- `test_o_numero_de_consultas_nao_cresce_com_os_cards`: cada card custava
  dezenas de consultas no serializer; com centenas de cards a pagina passava
  de um minuto. O teste compara 2 cards com 8 e exige o MESMO numero de
  consultas, que e o que pega a proxima regressao de carga.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo
from apps.projects.models import Card, CardStatus, Project, Sprint

User = get_user_model()

ROTA = '/api/cards/priorities_view/'


class PrioridadesViewTests(APITestCase):

    def setUp(self):
        self.supervisor = User.objects.create_user(
            username='sup_prio', email='sup.prio@example.com',
            password='x' * 12, role='admin', is_superuser=True, is_staff=True)
        self.devs = []
        for i in range(2):
            dev = User.objects.create_user(
                username=f'dev_prio{i}', email=f'dev.prio{i}@example.com',
                password='x' * 12, role='desenvolvedor')
            dev.user_permissions.add(
                Permission.objects.get(codename='view_content'))
            self.devs.append(dev)
        self.setor = SetorCatalogo.objects.create(
            codename='setor_prio', nome='Prio')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='Sprint prio', data_inicio=agora - dt.timedelta(days=1),
            fechamento_em=agora + dt.timedelta(days=7), duracao_dias=8,
            supervisor=self.supervisor, setor=self.setor)
        self.projeto = Project.objects.create(
            nome='Projeto prio', sprint=self.sprint)
        self.client.force_authenticate(user=self.supervisor)

    def _cards(self, n):
        for i in range(n):
            Card.objects.create(
                nome=f'Card {i}', projeto=self.projeto,
                status=CardStatus.EM_DESENVOLVIMENTO,
                responsavel=self.devs[i % 2], criado_por=self.supervisor,
                prioridade='alta' if i % 2 else 'baixa')

    def test_dia_devolve_200_com_cards_de_mais_de_um_usuario(self):
        self._cards(4)
        r = self.client.get(ROTA, {'periodo': 'dia'})
        self.assertEqual(r.status_code, 200, getattr(r, 'data', r.content))
        com_cards = [l for l in r.data if l['cards']]
        self.assertEqual(len(com_cards), 2)

    def test_semana_devolve_200_com_cards(self):
        self._cards(4)
        hoje = timezone.localdate()
        Card.objects.update(data_fim=hoje + dt.timedelta(days=2))
        r = self.client.get(ROTA, {'periodo': 'semana'})
        self.assertEqual(r.status_code, 200, getattr(r, 'data', r.content))

    def test_o_numero_de_consultas_nao_cresce_com_os_cards(self):
        self._cards(2)
        with CaptureQueriesContext(connection) as poucos:
            self.assertEqual(
                self.client.get(ROTA, {'periodo': 'dia'}).status_code, 200)
        self._cards(6)
        with CaptureQueriesContext(connection) as muitos:
            r = self.client.get(ROTA, {'periodo': 'dia'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            len(muitos), len(poucos),
            'cada card novo esta custando consultas: falta carga em '
            '`_com_carga_do_card_serializer`')
