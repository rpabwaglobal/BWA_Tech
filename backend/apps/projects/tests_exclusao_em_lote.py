"""Exclusão de projetos em lote (volta ao Gerenciar Projetos, 15/12/2026).

O que está em jogo: a prévia precisa anunciar o que a exclusão destrói. Desde o RF9 o projeto
atravessa as sprints; olhar só a sprint em que ele NASCEU escondia o trabalho aberto da atual.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import SetorCatalogo

from .models import Card, Project, ProjetoSprint, Sprint


class ExclusaoEmLoteTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.setor = SetorCatalogo.objects.create(codename='exc_tec', nome='Tec EXC')
        self.admin = User.objects.create_superuser(username='exc_admin', email='exc@example.com', password='x' * 12)
        agora = timezone.now()
        self.velha = Sprint.objects.create(
            nome='Velha EXC', data_inicio=agora - dt.timedelta(days=60), fechamento_em=agora - dt.timedelta(days=46),
            duracao_dias=15, supervisor=self.admin, setor=self.setor, finalizada=True)
        self.atual = Sprint.objects.create(
            nome='Atual EXC', data_inicio=agora - dt.timedelta(days=1), fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        # Nasceu na sprint antiga, mas segue viva na atual (é o RF9).
        self.proj = Project.objects.create(nome='Longevo EXC', sprint=self.velha, setor=self.setor)
        # O projeto "está" na sprint atual: é isso que deixa o card ficar nela ao ser salvo.
        ProjetoSprint.objects.get_or_create(projeto=self.proj, sprint=self.atual)
        self.aberto = Card.objects.create(nome='Aberto na atual', projeto=self.proj, sprint=self.atual,
                                          status='em_desenvolvimento')
        Card.objects.create(nome='Pronto na antiga', projeto=self.proj, sprint=self.velha, status='finalizado')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_previa_mostra_o_card_aberto_da_sprint_atual_mesmo_que_o_projeto_tenha_nascido_na_antiga(self):
        r = self.client.post('/api/projects/bulk-delete-preview/', {'ids': [self.proj.pk]}, format='json')
        self.assertEqual(r.status_code, 200)
        p = r.data['projects'][0]
        self.assertEqual(p['total_cards'], 2)
        self.assertEqual(p['cards_em_jogo_total'], 1)
        self.assertEqual(p['cards_em_jogo'][0]['nome'], 'Aberto na atual')
        self.assertEqual(p['cards_em_jogo'][0]['sprint_nome'], 'Atual EXC')
        self.assertTrue(p['em_sprint_ativa'])

    def test_projeto_so_com_historico_fechado_nao_tem_nada_em_jogo(self):
        outro = Project.objects.create(nome='Morto EXC', sprint=self.velha, setor=self.setor)
        Card.objects.create(nome='Velho', projeto=outro, sprint=self.velha, status='finalizado')
        r = self.client.post('/api/projects/bulk-delete-preview/', {'ids': [outro.pk]}, format='json')
        p = r.data['projects'][0]
        self.assertEqual(p['cards_em_jogo_total'], 0)
        self.assertFalse(p['em_sprint_ativa'])

    def test_excluir_apaga_o_projeto_e_os_cards(self):
        r = self.client.post('/api/projects/bulk-delete/', {'ids': [self.proj.pk]}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['deleted_projects'], 1)
        self.assertFalse(Project.objects.filter(pk=self.proj.pk).exists())
        self.assertFalse(Card.objects.filter(projeto_id=self.proj.pk).exists())
