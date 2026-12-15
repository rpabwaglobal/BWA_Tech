"""RF6 do PRD de dez/2026: os indicadores da tela Métricas.

O que se confere: o prazo de 2 dias úteis conta pelo LOG (e não pelo valor do campo),
os pedidos de data se separam em real e previsto, o encaixe conta cada card uma vez,
e os filtros do topo recortam todos os números ao mesmo tempo.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Cargo, SetorCatalogo

from . import indicadores
from .models import (
    Card, CardDueDateChangeRequest, CardMudanca, CardMudancaAcao, Project, Sprint,
)


class IndicadoresTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.setor = SetorCatalogo.objects.create(codename='ind_tec', nome='Tec IND')
        self.admin = User.objects.create_superuser(
            username='ind_admin', email='ind@example.com', password='x' * 12)
        Cargo.objects.create(codename='ind_dev', nome='Dev IND', permissoes_padrao=['view_content'])
        self.dev = User.objects.create_user(
            username='ind_dev', email='dev_ind@example.com', password='x' * 12, role='ind_dev',
            setor='ind_tec')
        agora = timezone.now()
        self.s1 = Sprint.objects.create(
            nome='S1 IND', data_inicio=agora - dt.timedelta(days=30),
            fechamento_em=agora - dt.timedelta(days=15), duracao_dias=15,
            supervisor=self.admin, setor=self.setor)
        self.s2 = Sprint.objects.create(
            nome='S2 IND', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.proj = Project.objects.create(nome='Flow IND', sprint=self.s2, setor=self.setor)
        self.sistema = Project.objects.create(nome='Sist IND', sprint=self.s2, is_system=True)
        # Quarta-feira: o limite de 2 dias úteis é sexta.
        self.criado = dt.datetime(2026, 12, 9, 10, 0, tzinfo=dt.timezone.utc)
        self.a = self._card('A', self.s1, 'rpa', 'urgente')
        self.b = self._card('B', self.s1, 'painel', 'urgente')
        self.c = self._card('C', self.s2, 'painel', 'demais_pedidos')
        self.fora = Card.objects.create(nome='Sistema', projeto=self.sistema, sprint=self.s2)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _card(self, nome, sprint, area, prioridade):
        card = Card.objects.create(nome=nome, projeto=self.proj, sprint=sprint, area=area,
                                   prioridade=prioridade, responsavel=self.dev)
        Card.objects.filter(pk=card.pk).update(created_at=self.criado, sprint=sprint)
        card.refresh_from_db()
        return card

    def test_prazo_ao_solicitante_usa_a_data_do_log(self):
        # A: preenchido na sexta (dentro); B: na segunda seguinte (fora); C: sem prazo.
        for card, dia in ((self.a, dt.datetime(2026, 12, 11, 9, 0, tzinfo=dt.timezone.utc)),
                          (self.b, dt.datetime(2026, 12, 14, 9, 0, tzinfo=dt.timezone.utc))):
            linha = CardMudanca.objects.create(
                card_pk=card.pk, card_nome=card.nome, campo='prazo_solicitante',
                campo_rotulo='Prazo', valor_novo='x')
            self._forcar_data(linha, dia)
            Card.objects.filter(pk=card.pk).update(prazo_solicitante=dt.date(2026, 12, 20))
        cards = list(Card.objects.filter(pk__in=[self.a.pk, self.b.pk, self.c.pk]).select_related('sprint'))
        r = indicadores.prazo_ao_solicitante(cards)
        self.assertEqual((r['total'], r['no_prazo']), (3, 1))
        self.assertEqual(r['percentual'], 33.3)
        por = {p['sprint']: p for p in r['por_sprint']}
        self.assertEqual((por['S1 IND']['total'], por['S1 IND']['no_prazo']), (2, 1))

    def _forcar_data(self, linha, dia):
        from django.db import connection
        with connection.cursor() as cur:
            cur.execute("SELECT tgname FROM pg_trigger WHERE tgrelid = 'projects_cardmudanca'::regclass AND NOT tgisinternal")
            gatilhos = [g[0] for g in cur.fetchall()]
            for g in gatilhos:
                cur.execute(f'ALTER TABLE projects_cardmudanca DISABLE TRIGGER "{g}"')
            cur.execute('UPDATE projects_cardmudanca SET criado_em = %s WHERE id = %s', [dia, linha.pk])
            for g in gatilhos:
                cur.execute(f'ALTER TABLE projects_cardmudanca ENABLE TRIGGER "{g}"')

    def test_pedidos_de_data_separam_real_e_previsto_com_aprovadas_e_recusadas(self):
        mk = lambda campo, status: CardDueDateChangeRequest.objects.create(
            card=self.a, campo=campo, status=status, requested_by=self.dev,
            requested_date=timezone.now(), reason='x')
        mk('data_fim', 'approved')
        mk('data_inicio', 'rejected')
        mk('data_fim_prevista', 'approved')
        mk('data_fim_prevista', 'pending')
        r = indicadores.solicitacoes_de_prazo([self.a])
        self.assertEqual((r['real']['total'], r['real']['aprovadas'], r['real']['recusadas']), (2, 1, 1))
        self.assertEqual((r['previsto']['total'], r['previsto']['aprovadas'], r['previsto']['pendentes']), (2, 1, 1))

    def test_encaixes_contam_cada_card_uma_vez(self):
        mk = lambda card, papel: CardMudanca.objects.create(
            card_pk=card.pk, card_nome=card.nome, campo='encaixe', campo_rotulo='Encaixe',
            valor_novo=papel, acao=CardMudancaAcao.ENCAIXE)
        mk(self.a, 'criado')
        mk(self.b, 'empurrado')
        mk(self.b, 'empurrado')
        r = indicadores.encaixes([self.a, self.b, self.c])
        self.assertEqual((r['criados'], r['empurrados']), (1, 1))

    def test_rota_recorta_tudo_pelos_filtros_e_deixa_o_sistema_de_fora(self):
        r = self.client.get('/api/cards/indicadores/')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['total_de_cards'], 3)
        r = self.client.get('/api/cards/indicadores/', {'sprint': self.s1.pk, 'area': 'painel'})
        self.assertEqual(r.data['total_de_cards'], 1)
        self.assertEqual(r.data['por_area'], [{'valor': 'painel', 'quantidade': 1}])
        por_prioridade = {p['valor']: p['quantidade']
                          for p in self.client.get('/api/cards/indicadores/').data['por_prioridade']}
        self.assertEqual(por_prioridade, {'urgente': 2, 'demais_pedidos': 1})

    def test_cards_por_projeto_somam_por_nome_e_respeitam_os_filtros(self):
        outro = Project.objects.create(nome='Painel IND', sprint=self.s2, setor=self.setor)
        Card.objects.create(nome='D', projeto=outro, sprint=self.s2, responsavel=self.dev)
        r = self.client.get('/api/cards/indicadores/')
        self.assertEqual([(p['valor'], p['quantidade']) for p in r.data['por_projeto']],
                         [('Flow IND', 3), ('Painel IND', 1)])
        self.assertEqual(r.data['por_projeto'][0]['projeto'], self.proj.pk)  # o clique abre este projeto
        r = self.client.get('/api/cards/indicadores/', {'sprint': self.s1.pk})
        self.assertEqual([(p['valor'], p['quantidade']) for p in r.data['por_projeto']], [('Flow IND', 2)])

    def test_copias_do_mesmo_projeto_em_sprints_diferentes_somam_numa_barra_so(self):
        copia = Project.objects.create(nome='Flow IND', sprint=self.s1, setor=self.setor)
        Card.objects.create(nome='E', projeto=copia, sprint=self.s1, responsavel=self.dev)
        r = self.client.get('/api/cards/indicadores/')
        self.assertEqual([(p['valor'], p['quantidade']) for p in r.data['por_projeto']], [('Flow IND', 4)])

    def test_dados_das_metricas_trazem_os_campos_dos_filtros_do_topo(self):
        r = self.client.get('/api/cards/metrics/')
        self.assertEqual(r.status_code, 200, r.data)
        for campo in ('prioridade', 'solicitante_nome', 'contato_nome'):
            self.assertIn(campo, r.data[0])

    def test_so_quem_ve_metricas_acessa(self):
        outro = APIClient()
        outro.force_authenticate(self.dev)
        self.assertEqual(outro.get('/api/cards/indicadores/').status_code, 403)
