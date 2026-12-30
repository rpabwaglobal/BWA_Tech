"""PRD RF9: o painel Aprovações. O sino avisa quem decide, e a demanda aceita
vai para a sprint escolhida."""
import datetime as dt

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.projects._apoio_campos_novos import CAMPOS_NOVOS_DO_CARD, simular_portal_de_contatos
from apps.projects.models import Card, CardStatus, Notification, Project, ProjetoSprint
# O módulo, e não a classe: importar a classe rodaria os testes dela de novo.
from apps.projects import tests_projeto_sprint as base


class AprovacoesTests(TestCase):
    _sprint = base.ProjetoSprintTests._sprint

    def setUp(self):
        base.ProjetoSprintTests.setUp(self)
        self.outro = User.objects.create_user('quem_aprova', password='x', role='admin')
        self.api = APIClient()
        self.api.force_authenticate(self.admin)
        simular_portal_de_contatos(self)
        # De sistema, como na base real.
        self.fila = Project.objects.create(
            nome='Sugestões', sprint=self.s1, setor=self.setor, is_system=True)

    def _avisos(self):
        return [(n.usuario_id, n.metadata['aba']) for n in Notification.objects.all()
                if n.metadata.get('abrir') == 'aprovacoes']

    def _pedir(self, url, dados):
        with self.captureOnCommitCallbacks(execute=True):
            r = self.api.post(url, dados, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def test_demanda_nova_avisa_quem_avalia_e_nao_quem_criou(self):
        self._pedir('/api/cards/', {
            'nome': 'Pedido', 'projeto': self.fila.pk, 'status': 'a_desenvolver',
            **CAMPOS_NOVOS_DO_CARD})

        self.assertIn((self.outro.pk, 'demandas'), self._avisos())
        self.assertNotIn(self.admin.pk, [u for u, _aba in self._avisos()])

    def test_demanda_nova_exige_os_campos_da_escala_atual(self):
        base_ = {'nome': 'Pedido', 'projeto': self.fila.pk, 'status': 'a_desenvolver'}
        r = self.api.post('/api/cards/', base_, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertLessEqual({'solicitante_id', 'contato_id', 'prioridade'}, set(r.json()))
        r = self.api.post('/api/cards/', {
            **base_, **CAMPOS_NOVOS_DO_CARD, 'prioridade': 'media'}, format='json')
        self.assertEqual(list(r.json()), ['prioridade'])

    def test_card_comum_nao_vai_para_o_sino_de_aprovacoes(self):
        outro_de_sistema = Project.objects.create(
            nome='Suporte', sprint=self.s1, setor=self.setor, is_system=True)
        self._pedir('/api/cards/', {
            'nome': 'Trabalho', 'projeto': outro_de_sistema.pk, 'status': 'a_desenvolver'})

        self.assertEqual(self._avisos(), [])

    def test_pedido_de_reabertura_avisa_quem_aprova(self):
        card = Card.objects.create(
            nome='Pronto', projeto=self.projeto, status=CardStatus.FINALIZADO,
            finalizado_em=timezone.now(), responsavel=self.admin, criado_por=self.admin)

        self._pedir('/api/card-reopen-requests/', {
            'card': card.pk, 'reason': 'faltou um caso',
            'nova_data_entrega': (timezone.now() + dt.timedelta(days=3)).isoformat()})

        self.assertIn((self.outro.pk, 'reaberturas'), self._avisos())

    def test_demanda_aceita_vai_para_a_sprint_escolhida(self):
        """O projeto é um só: sem dizer a sprint, o card iria para a atual dele."""
        demanda = Card.objects.create(
            nome='Pedido', projeto=self.fila, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)
        ProjetoSprint.registrar(self.projeto, self.s2.pk)

        r = self.api.patch(f'/api/cards/{demanda.pk}/', {
            'projeto': self.projeto.pk, 'status': 'a_desenvolver',
            'na_sprint': self.s2.pk}, format='json')

        self.assertEqual(r.status_code, 200, r.content)
        demanda.refresh_from_db()
        self.assertEqual((demanda.projeto_id, demanda.sprint_id),
                         (self.projeto.pk, self.s2.pk))
