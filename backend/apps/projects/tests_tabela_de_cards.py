"""RF7 do PRD de dez/2026: a Tela de cards.

O que está em jogo: cada filtro afunila de verdade (e valor inválido não derruba
a tela), a ordenação só aceita colunas da lista e datas vazias vão para o fim. O recorte
por setor é do `get_queryset()` (e das flags de escopo), e não é testado aqui.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo

from .models import Card, Project, Sprint

User = get_user_model()


class TabelaDeCardsTests(APITestCase):
    def setUp(self):
        self.setor = SetorCatalogo.objects.create(codename='tc_tec', nome='Tec TC')
        self.admin = User.objects.create_superuser(
            username='tc_admin', email='tc@example.com', password='x' * 12, first_name='Ada')
        agora = timezone.now()
        self.s1 = Sprint.objects.create(
            nome='S1 TC', data_inicio=agora - dt.timedelta(days=30),
            fechamento_em=agora - dt.timedelta(days=16), duracao_dias=15,
            supervisor=self.admin, setor=self.setor, finalizada=True)
        self.s2 = Sprint.objects.create(
            nome='S2 TC', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.flow = Project.objects.create(nome='Flow TC', sprint=self.s2, setor=self.setor)
        self.nps = Project.objects.create(nome='NPS TC', sprint=self.s2, setor=self.setor)
        hoje = dt.date.today()
        mk = lambda nome, projeto, **kw: Card.objects.create(
            nome=nome, projeto=projeto, status=kw.pop('status', 'a_desenvolver'), **kw)
        self.a = mk('Alfa relatório', self.flow, area='rpa', prioridade='urgente',
                    data_fim_prevista=hoje + dt.timedelta(days=3), solicitante_nome='Financeiro')
        self.b = mk('Beta painel', self.nps, area='painel', prioridade='demais_pedidos',
                    data_fim_prevista=hoje + dt.timedelta(days=1), contato_nome='Joana Souza')
        self.c = mk('Gama sem data', self.flow, status='finalizado')
        self.d = mk('Delta antigo', self.flow, status='finalizado')
        Card.objects.filter(pk=self.d.pk).update(sprint=self.s1)
        self.client.force_authenticate(self.admin)

    def _ids(self, **params):
        r = self.client.get('/api/cards/tabela/', {'page_size': 50, **params})
        self.assertEqual(r.status_code, 200, r.data)
        return [c['id'] for c in r.data['results']]

    def test_devolve_pagina_com_contagem_e_os_campos_da_tabela(self):
        r = self.client.get('/api/cards/tabela/', {'page_size': 2})
        self.assertEqual(r.data['count'], 4)
        self.assertEqual(len(r.data['results']), 2)
        linha = r.data['results'][0]
        for campo in ('projeto_nome', 'sprint_nome', 'status_display', 'area_display',
                      'solicitante_nome', 'contato_nome', 'data_fim_prevista', 'prazo_solicitante'):
            self.assertIn(campo, linha)

    def test_cada_filtro_afunila(self):
        self.assertEqual(self._ids(busca='painel'), [self.b.pk])
        self.assertEqual(self._ids(projeto=self.nps.pk), [self.b.pk])
        self.assertEqual(self._ids(sprint=self.s1.pk), [self.d.pk])
        self.assertCountEqual(self._ids(status='finalizado'), [self.c.pk, self.d.pk])
        self.assertEqual(self._ids(area='rpa'), [self.a.pk])
        self.assertEqual(self._ids(prioridade='urgente'), [self.a.pk])
        self.assertEqual(self._ids(solicitante='financ'), [self.a.pk])
        self.assertEqual(self._ids(contato='joana'), [self.b.pk])

    def test_periodo_de_uma_data(self):
        hoje = dt.date.today()
        self.assertEqual(self._ids(fim_prevista_de=str(hoje + dt.timedelta(days=2))), [self.a.pk])
        self.assertEqual(self._ids(fim_prevista_ate=str(hoje + dt.timedelta(days=2))), [self.b.pk])

    def test_valor_invalido_nao_derruba_nem_filtra(self):
        self.assertEqual(len(self._ids(projeto='abc', fim_prevista_de='lixo', sprint='x', id='y')), 4)

    def test_filtro_por_id_traz_so_aquele_card(self):
        self.assertEqual(self._ids(id=self.b.pk), [self.b.pk])

    def test_ordenacao_so_aceita_coluna_da_lista_e_manda_vazios_para_o_fim(self):
        self.assertEqual(self._ids(ordem='fim_prevista')[:2], [self.b.pk, self.a.pk])
        self.assertEqual(self._ids(ordem='-fim_prevista')[:2], [self.a.pk, self.b.pk])
        # coluna fora da lista: não vira order_by livre, só cai no padrão
        self.assertEqual(len(self._ids(ordem='responsavel__password')), 4)
