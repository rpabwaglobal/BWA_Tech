"""A junção dos cadastros de projeto (PRD RF9), que não tem volta."""

import datetime as dt

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import SetorCatalogo
from apps.projects.juntar_projetos import RELACOES_TRATADAS, juntar
from apps.projects.models import (
    Card, CardStatus, KanbanStage, Notification, Project,
    ProjectCompartilhamento, ProjectKanbanStageConfig, ProjetoSprint, Sprint)

User = get_user_model()


class JuntarProjetosTests(TestCase):

    def setUp(self):
        self.admin = User.objects.create_user('adm_juntar', password='x', role='admin')
        self.setor = SetorCatalogo.objects.create(codename='setor_jp', nome='Juntar')
        self.outro = SetorCatalogo.objects.create(codename='setor_jp2', nome='Outro')
        self.s1 = self._sprint('S1', -20, -11, finalizada=True)
        self.s2 = self._sprint('S2', -1, 8)
        self.velho = self._projeto('Radar', self.s1, 'como era', is_system=True)
        self.novo = self._projeto('radar ', self.s2, 'como está')
        self.diferente = self._projeto('Outro projeto', self.s2, '')
        self.antigo = self._card(self.velho, 'antigo', CardStatus.FINALIZADO)
        self.atual = self._card(self.novo, 'atual', CardStatus.EM_DESENVOLVIMENTO)

    def _sprint(self, nome, inicio, fim, **extra):
        agora = timezone.now()
        return Sprint.objects.create(
            nome=nome, data_inicio=agora + dt.timedelta(days=inicio),
            fechamento_em=agora + dt.timedelta(days=fim), duracao_dias=9,
            supervisor=self.admin, setor=self.setor, **extra)

    def _projeto(self, nome, sprint, descricao, **extra):
        projeto = Project.objects.create(
            nome=nome, sprint=sprint, descricao=descricao, setor=self.setor, **extra)
        # O registro da sprint encerrada é tirado enquanto ela está aberta.
        ProjetoSprint.objects.update_or_create(
            projeto=projeto, sprint=sprint, defaults={'descricao': descricao})
        return projeto

    def _card(self, projeto, nome, status):
        return Card.objects.create(
            nome=nome, projeto=projeto, status=status, criado_por=self.admin,
            finalizado_em=timezone.now() if status == CardStatus.FINALIZADO else None)

    def _etapa(self, projeto, key):
        etapa = KanbanStage.objects.create(key=key, label=key, projeto=projeto)
        ProjectKanbanStageConfig.objects.create(project=projeto, stage=etapa, order=9)
        return etapa

    def test_vira_um_cadastro_com_os_cards_cada_um_na_sua_sprint(self):
        self.assertEqual(juntar(apps), (3, 2))
        self.assertFalse(Project.objects.filter(pk=self.velho.pk).exists())
        self.assertEqual(
            sorted(Card.objects.filter(projeto=self.novo).values_list('nome', 'sprint_id')),
            [('antigo', self.s1.pk), ('atual', self.s2.pk)])
        projeto = Project.objects.get(pk=self.novo.pk)
        self.assertEqual((projeto.sprint_id, projeto.descricao, projeto.is_system),
                         (self.s2.pk, 'como está', True))
        self.assertEqual(
            dict(ProjetoSprint.objects.filter(projeto=projeto).values_list('sprint_id', 'descricao')),
            {self.s1.pk: 'como era', self.s2.pk: 'como está'})

    def test_a_sprint_encerrada_mostra_o_que_mostrava(self):
        api = APIClient()
        api.force_authenticate(self.admin)

        def como_aparece():
            pacote = api.get(f'/api/sprints/{self.s1.pk}/bundle/').json()
            return ([(p['descricao'], p['cards_count'], p['cards_entregues_count'])
                     for p in pacote['projects']],
                    sorted((c['nome'], c['status']) for c in pacote['cards']),
                    pacote['sprint']['cards_total'], pacote['sprint']['projects_count'])

        antes = como_aparece()
        juntar(apps)
        self.assertEqual(como_aparece(), antes)

    def test_arquivar_o_projeto_hoje_nao_mexe_nos_numeros_da_sprint_encerrada(self):
        """Só o cadastro atual está arquivado: as contagens e listas do passado
        continuam com os cards dele, e a sprint aberta não."""
        from apps.reports.models import ReportJob
        from apps.reports.generators import cards

        Project.objects.filter(pk=self.velho.pk).update(is_system=False)
        juntar(apps)
        Project.objects.filter(pk=self.novo.pk).update(is_system=False, arquivado=True)
        api = APIClient()
        api.force_authenticate(self.admin)

        total = {s['nome']: s['cards_total'] for s in api.get('/api/sprints/').json()['results']}
        self.assertEqual(total, {'S1': 1, 'S2': 0})
        metricas = api.get('/api/cards/metrics/').json()
        self.assertEqual({c['nome']: c['projeto_arquivado'] for c in metricas},
                         {'antigo': False, 'atual': True})
        job = ReportJob(user=self.admin, type='cards', format='xlsx', filters={})
        self.assertEqual([c.nome for c in cards.Report(job).fetch_data()], ['antigo'])

    def test_colunas_emprestimos_e_notificacoes_vao_junto(self):
        comum_velha = self._etapa(self.velho, 'revisao')
        comum_nova = self._etapa(self.novo, 'revisao')
        so_velha = self._etapa(self.velho, 'piloto')
        ProjectCompartilhamento.objects.create(project=self.velho, setor=self.outro)
        aviso = Notification.objects.create(
            usuario=self.admin, tipo='card_created', titulo='t', mensagem='m',
            project_id=self.velho.pk)

        juntar(apps)

        configs = ProjectKanbanStageConfig.objects.filter(project=self.novo)
        self.assertEqual(
            sorted((c.stage_key, c.stage_id) for c in configs if c.stage_key in ('revisao', 'piloto')),
            [('piloto', so_velha.pk), ('revisao', comum_nova.pk)])
        self.assertFalse(KanbanStage.objects.filter(pk=comum_velha.pk).exists())
        self.assertEqual(
            list(self.novo.compartilhamentos.values_list('setor_id', flat=True)), [self.outro.pk])
        aviso.refresh_from_db()
        self.assertEqual(aviso.project_id, self.novo.pk)

    def test_rodar_de_novo_nao_muda_nada(self):
        juntar(apps)
        self.assertEqual(juntar(apps), (2, 2))

    def test_toda_relacao_do_projeto_esta_prevista(self):
        """Relação nova sem tratamento seria apagada em cascata na junção."""
        relacoes = {
            f'{r.related_model._meta.label}.{r.field.name}'
            for r in Project._meta.get_fields(include_hidden=True)
            if r.auto_created and r.is_relation and (r.one_to_many or r.one_to_one)
        }
        self.assertEqual(relacoes - RELACOES_TRATADAS, set())
