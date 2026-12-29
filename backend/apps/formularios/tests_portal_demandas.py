"""Demandas de Processos: lidas e respondidas no Portal, como o Suporte."""
import uuid
from datetime import date
from unittest import mock

import requests
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.formularios import portal_demandas
from apps.formularios.portal_disjuntor import disjuntor
from apps.projects.models import Card, Notification, Project
# O módulo, e não a classe: importar a classe rodaria os testes dela de novo.
from apps.projects import tests_projeto_sprint as base

ID = str(uuid.uuid4())
DEMANDA = {'id': ID, 'codigo': 'GDP-2026-0001', 'titulo': 'Robô de guias', 'descricao': 'Um robô',
           'solicitante_nome': '', 'enviado_por_nome': '', 'tipo': '', 'created_at': ''}


def resposta(codigo=200, corpo=None):
    r = mock.Mock(status_code=codigo, ok=codigo < 400, content=b'x' if corpo is not None else b'')
    r.json.return_value = corpo
    return r


@override_settings(PORTAL_BASE_URL='http://portal.teste')
class PortalDemandasTests(TestCase):
    _sprint = base.ProjetoSprintTests._sprint

    def setUp(self):
        base.ProjetoSprintTests.setUp(self)
        disjuntor._reiniciar()
        self.api = APIClient()
        self.api.force_authenticate(self.admin)
        self.sistema = Project.objects.create(
            nome='Suporte', sprint=self.s1, setor=self.setor, is_system=True)
        mock.patch.object(portal_demandas, 'login_on_portal_cached', return_value='t').start()
        self.portal = mock.patch.object(portal_demandas.requests, 'request').start()
        self.addCleanup(mock.patch.stopall)

    def _aceitar(self):
        return self.api.post('/api/cards/', {
            'nome': DEMANDA['titulo'], 'projeto': self.sistema.pk, 'status': 'a_desenvolver',
            'demanda_processos': ID}, format='json')

    def test_aceitar_cria_o_card_e_grava_no_portal(self):
        self.portal.return_value = resposta(204)

        self.assertEqual(self._aceitar().status_code, 201)
        self.assertEqual(self.portal.call_args.args[0], 'POST')
        self.assertTrue(self.portal.call_args.args[1].endswith(f'{ID}/resposta/'))
        self.assertEqual(self.portal.call_args.kwargs['json']['situacao'], 'aceita')

    def test_se_o_portal_recusa_o_aceite_o_card_nao_fica(self):
        for codigo in (409, 500):
            self.portal.return_value = resposta(codigo)
            self.assertIn(self._aceitar().status_code, (400, 503))
        self.portal.side_effect = requests.ConnectionError()
        self.assertEqual(self._aceitar().status_code, 503)

        self.assertFalse(Card.objects.filter(nome=DEMANDA['titulo']).exists())

    def test_recusar_exige_justificativa(self):
        self.portal.return_value = resposta(204)
        url = f'/api/demandas-processos/{ID}/recusar/'

        self.assertEqual(self.api.post(url, {'justificativa': '  '}, format='json').status_code, 400)
        self.portal.assert_not_called()
        self.assertEqual(
            self.api.post(url, {'justificativa': 'Fora do escopo'}, format='json').status_code, 204)
        self.assertEqual(self.portal.call_args.kwargs['json']['justificativa'], 'Fora do escopo')

    def test_quem_nao_gerencia_projetos_nao_chega_ao_portal(self):
        dev = APIClient()
        dev.force_authenticate(User.objects.create_user(
            username='dev_sem_perm', email='dev.sem.perm@example.com',
            password='x' * 12, role='desenvolvedor'))

        self.assertEqual(dev.get('/api/demandas-processos/').status_code, 403)
        self.portal.assert_not_called()

    def test_demanda_nova_avisa_uma_vez(self):
        self.portal.return_value = resposta(200, [DEMANDA])

        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(portal_demandas.avisar_demandas_novas(), 1)
        avisos = Notification.objects.count()
        self.assertGreater(avisos, 0)
        self.assertEqual(portal_demandas.avisar_demandas_novas(), 0)
        self.assertEqual(Notification.objects.count(), avisos)

    def _card_aceito(self):
        self.portal.return_value = resposta(204)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self._aceitar().status_code, 201)
        return Card.objects.get(demanda_processos=ID)

    def _andamentos(self):
        return [c.kwargs['json'] for c in self.portal.call_args_list if c.args[1].endswith('/andamento/')]

    def test_mudar_status_ou_prazo_avisa_o_portal(self):
        card = self._card_aceito()
        self.assertEqual(self._andamentos()[-1]['status'], 'A Desenvolver')
        self.portal.reset_mock()

        with self.captureOnCommitCallbacks(execute=True):
            card.nome = 'Outro nome'
            card.save()
        self.assertEqual(self._andamentos(), [])

        with self.captureOnCommitCallbacks(execute=True):
            card.status = 'em_desenvolvimento'
            card.data_fim_prevista = date(2027, 1, 15)
            card.save()
        self.assertEqual(self._andamentos()[-1]['prazo'], '2027-01-15')

    def test_portal_fora_do_ar_nao_impede_salvar_o_card(self):
        card = self._card_aceito()
        self.portal.side_effect = requests.ConnectionError()

        with self.captureOnCommitCallbacks(execute=True):
            card.status = 'em_desenvolvimento'
            card.save()

        self.assertEqual(Card.objects.get(pk=card.pk).status, 'em_desenvolvimento')
