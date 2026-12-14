"""RF9, etapa 2: em quais sprints cada projeto existiu, e como estava.

É o que sobra de cada linha de projeto quando elas virarem uma só (etapa 3).
"""
import datetime as dt
from importlib import import_module

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import SetorCatalogo
from apps.projects.models import (
    Card, CardLog, CardLogEventType, CardStatus, Project, ProjetoSprint, Sprint)
from apps.projects.services import finalizar_sprint_replicacao

User = get_user_model()


class ProjetoSprintTests(TestCase):

    def setUp(self):
        self.admin = User.objects.create_user('adm_projeto_sprint', password='x', role='admin')
        self.setor = SetorCatalogo.objects.create(codename='setor_ps', nome='Projeto na sprint')
        agora = timezone.now()
        self.s1 = self._sprint('S1', agora - dt.timedelta(days=10), agora - dt.timedelta(days=1))
        self.s2 = self._sprint('S2', agora, agora + dt.timedelta(days=8))
        self.projeto = Project.objects.create(
            nome='P', descricao='antes', sprint=self.s1, setor=self.setor)

    def _sprint(self, nome, inicio, fim):
        return Sprint.objects.create(
            nome=nome, data_inicio=inicio, fechamento_em=fim, duracao_dias=9,
            supervisor=self.admin, setor=self.setor)

    def _registro(self, sprint, projeto=None):
        return ProjetoSprint.objects.filter(
            projeto=projeto or self.projeto, sprint=sprint).values_list(
            'descricao', 'arquivado').first()

    def _encerrar(self, sprint):
        sprint.finalizada = True
        sprint.save(update_fields=['finalizada', 'updated_at'])

    def test_o_projeto_nasce_registrado(self):
        self.assertEqual(self._registro(self.s1), ('antes', False))

    def test_na_sprint_aberta_o_registro_acompanha_o_projeto(self):
        self.projeto.descricao = 'depois'
        self.projeto.arquivado = True
        self.projeto.save()
        self.assertEqual(self._registro(self.s1), ('depois', True))

    def test_na_sprint_encerrada_o_registro_nao_muda(self):
        self._encerrar(self.s1)
        self.projeto.descricao = 'mexido depois do fim'
        self.projeto.save()
        self.assertEqual(self._registro(self.s1), ('antes', False))

    def test_encerrar_apanha_o_arquivamento_em_massa(self):
        """O arquivamento em massa usa `update()`, que não passa pelo `save()`."""
        Project.objects.filter(pk=self.projeto.pk).update(arquivado=True)
        self._encerrar(Sprint.objects.get(pk=self.s1.pk))
        self.assertEqual(self._registro(self.s1), ('antes', True))

    def test_corrigir_a_sprint_de_um_projeto_leva_o_registro(self):
        self.projeto.sprint = self.s2
        self.projeto.save()
        self.assertIsNone(self._registro(self.s1))
        self.assertEqual(self._registro(self.s2), ('antes', False))

    def test_sprint_encerrada_nao_perde_o_projeto_que_mudou_depois(self):
        self._encerrar(self.s1)
        self.projeto.sprint = self.s2
        self.projeto.save()
        self.assertIsNotNone(self._registro(self.s1))

    def test_depois_da_virada_todo_projeto_esta_registrado_na_sua_sprint(self):
        Card.objects.create(
            nome='Pendente', projeto=self.projeto, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)
        finalizar_sprint_replicacao(self.s1, criado_por_user=self.admin)
        self.assertTrue(Project.objects.filter(sprint=self.s2).exists())
        for projeto in Project.objects.all():
            self.assertIsNotNone(self._registro(projeto.sprint, projeto), projeto.pk)

    def test_a_migracao_registra_o_que_ja_existia(self):
        ProjetoSprint.objects.all().delete()
        migracao = import_module('apps.projects.migrations.0080_projeto_sprint_preenche')
        migracao.registrar(django_apps, None)
        migracao.registrar(django_apps, None)  # rodar de novo não duplica
        self.assertEqual(ProjetoSprint.objects.filter(projeto=self.projeto).count(), 1)
        self.assertEqual(self._registro(self.s1), ('antes', False))


class TextoDaTransferenciaTests(TestCase):
    """A frase que a virada escreve na linha do tempo, nova e já gravada."""

    FRASE = 'Card transferido de "S1" para "S2".'

    def setUp(self):
        ProjetoSprintTests.setUp(self)
        self.card = Card.objects.create(
            nome='Pendente', projeto=self.projeto, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)

    _sprint = ProjetoSprintTests._sprint

    def _transferencias(self):
        return list(CardLog.objects.filter(
            card=self.card, tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT)
            .values_list('descricao', flat=True))

    def test_a_virada_escreve_a_frase_curta(self):
        finalizar_sprint_replicacao(self.s1, criado_por_user=self.admin)
        self.assertEqual(self._transferencias(), [self.FRASE])

    def test_a_migracao_encurta_a_que_ja_estava_gravada(self):
        CardLog.objects.create(
            card=self.card, tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT,
            descricao='Card transferido da sprint "S1" para a sprint "S2" ao finalizar a sprint anterior.')
        migracao = import_module('apps.projects.migrations.0081_texto_da_transferencia_de_sprint')
        migracao.encurtar(django_apps, None)
        self.assertEqual(self._transferencias(), [self.FRASE])
