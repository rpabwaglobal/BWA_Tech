"""Log do projeto (PRD RF9 e RF13).

O que está em jogo: cada ação que o usuário percebe como "mudou o projeto" deixa
uma linha, com quem fez; o log não se edita nem se apaga; e quem não alcança o
projeto não lê o log dele.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo

from .models import (
    LogImutavelError, Project, ProjetoLog, ProjetoLogAcao, Sprint, ProjetoSprint,
)

User = get_user_model()


class LogDoProjetoTests(APITestCase):
    def setUp(self):
        self.setor = SetorCatalogo.objects.create(codename='lp_tec', nome='Tec LP')
        self.admin = User.objects.create_superuser(
            username='lp_admin', email='lp@example.com', password='x' * 12,
            first_name='Ada')
        self.ana = User.objects.create_user(
            username='lp_ana', email='ana_lp@example.com', password='x' * 12,
            first_name='Ana', role='desenvolvedor', setor=self.setor.codename)
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='S LP', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.client.force_authenticate(self.admin)

    def _acoes(self, projeto):
        return list(ProjetoLog.objects.filter(projeto_pk=projeto.pk)
                    .order_by('id').values_list('acao', flat=True))

    def _criar(self, nome='Flow LP'):
        r = self.client.post('/api/projects/', {
            'nome': nome, 'sprint': self.sprint.pk, 'setor': self.setor.codename}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return Project.objects.get(pk=r.data['id'])

    def test_criar_editar_arquivar_e_desarquivar_deixam_rastro(self):
        projeto = self._criar()
        self.assertEqual(self._acoes(projeto), ['criado'])

        r = self.client.patch(f'/api/projects/{projeto.pk}/',
                              {'descricao': 'Nova descrição'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        linha = ProjetoLog.objects.filter(acao=ProjetoLogAcao.EDITADO).get()
        self.assertEqual((linha.detalhe, linha.valor_novo, linha.usuario_nome),
                         ('Descrição', 'Nova descrição', 'Ada'))

        r = self.client.post('/api/projects/bulk-archive/', {'ids': [projeto.pk]}, format='json')
        self.assertEqual(r.data['arquivados'], 1, r.data)
        r = self.client.post('/api/projects/bulk-unarchive/', {'ids': [projeto.pk]}, format='json')
        self.assertEqual(r.data['desarquivados'], 1, r.data)
        self.assertEqual(self._acoes(projeto),
                         ['criado', 'editado', 'arquivado', 'desarquivado'])

    def test_edicao_sem_mudanca_nao_gera_linha(self):
        projeto = self._criar()
        self.client.patch(f'/api/projects/{projeto.pk}/',
                          {'nome': projeto.nome}, format='json')
        self.assertEqual(self._acoes(projeto), ['criado'])

    def test_troca_de_dono_vai_para_o_log(self):
        projeto = self._criar()
        r = self.client.patch(f'/api/projects/{projeto.pk}/definir-donos/',
                              {'dono': self.ana.pk}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        linha = ProjetoLog.objects.get(acao=ProjetoLogAcao.DONO)
        self.assertEqual((linha.valor_anterior, linha.valor_novo), ('', 'Ana'))
        # Repetir o mesmo valor não é troca.
        self.client.patch(f'/api/projects/{projeto.pk}/definir-donos/',
                          {'dono': self.ana.pk}, format='json')
        self.assertEqual(ProjetoLog.objects.filter(acao=ProjetoLogAcao.DONO).count(), 1)

    def test_card_criado_no_projeto_entra_no_log(self):
        projeto = self._criar()
        ProjetoSprint.registrar(projeto, self.sprint.pk)
        # Projeto de sistema: dispensa os campos obrigatórios da RF1, que não
        # são o assunto deste teste.
        Project.objects.filter(pk=projeto.pk).update(is_system=True)
        r = self.client.post('/api/cards/', {
            'nome': 'Card do log', 'projeto': projeto.pk, 'status': 'a_desenvolver',
        }, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        linha = ProjetoLog.objects.get(acao=ProjetoLogAcao.CARD_CRIADO)
        self.assertEqual(linha.detalhe, 'Card do log')

    def test_rota_devolve_o_log_mais_recente_primeiro(self):
        projeto = self._criar()
        self.client.patch(f'/api/projects/{projeto.pk}/', {'descricao': 'x'}, format='json')
        r = self.client.get(f'/api/projects/{projeto.pk}/log/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual([l['acao'] for l in r.data], ['editado', 'criado'])

    def test_o_log_nao_se_edita_nem_se_apaga(self):
        projeto = self._criar()
        linha = ProjetoLog.objects.get(projeto_pk=projeto.pk)
        linha.detalhe = 'outra coisa'
        with self.assertRaises(LogImutavelError):
            linha.save()
        with self.assertRaises(LogImutavelError):
            linha.delete()
