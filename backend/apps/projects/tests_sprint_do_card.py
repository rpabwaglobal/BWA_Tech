"""RF9, etapa 1: o card passa a ter a própria sprint.

Por enquanto a coluna é ESPELHO do projeto. O que estes testes travam é essa
promessa: nenhuma leitura muda de resultado enquanto cada sprint tiver o seu
projeto. Quando a virada passar a mover o card, estes testes mudam de propósito
— e é bom que mudem, para a troca de fonte ser uma decisão e não um acidente.
"""
import datetime as dt
import re
from pathlib import Path

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo
from apps.projects.models import Card, CardMudanca, CardStatus, Project, Sprint
from apps.projects.services import _mover_card_para_sprint

User = get_user_model()


class SprintDoCardTests(APITestCase):

    def setUp(self):
        self.admin = User.objects.create_user('adm_sprint_card', password='x', role='admin')
        self.setor = SetorCatalogo.objects.create(codename='setor_sc', nome='Sprint do card')
        agora = timezone.now()
        self.s1 = Sprint.objects.create(
            nome='S1', data_inicio=agora - dt.timedelta(days=10),
            fechamento_em=agora - dt.timedelta(days=1), duracao_dias=9,
            supervisor=self.admin, setor=self.setor)
        self.s2 = Sprint.objects.create(
            nome='S2', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=8),
            duracao_dias=8, supervisor=self.admin, setor=self.setor)
        self.p1 = Project.objects.create(nome='P', sprint=self.s1, setor=self.setor)
        self.p2 = Project.objects.create(nome='P', sprint=self.s2, setor=self.setor)

    def _card(self, projeto):
        return Card.objects.create(
            nome='Card', projeto=projeto, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)

    def test_card_nasce_com_a_sprint_do_projeto(self):
        self.assertEqual(self._card(self.p1).sprint_id, self.s1.pk)

    def test_trocar_o_projeto_do_card_leva_a_sprint_junto(self):
        card = self._card(self.p1)
        card.projeto = self.p2
        card.save()
        card.refresh_from_db()
        self.assertEqual(card.sprint_id, self.s2.pk)

    def test_a_virada_leva_a_sprint_do_card(self):
        card = self._card(self.p1)
        _mover_card_para_sprint(card, self.p2, self.s1, self.s2,
                                usuario_fechamento=self.admin)
        card.refresh_from_db()
        self.assertEqual(card.sprint_id, self.s2.pk)

    def test_a_sprint_do_card_nao_gera_linha_no_log_de_mudancas(self):
        """A coluna é espelho: mudar de projeto já gera a linha de Projeto, e a
        sprint junto geraria uma segunda linha para a mesma ação."""
        # O log compara com o card como veio do banco; uma instância recém-criada
        # não tem esse retrato.
        card = Card.objects.get(pk=self._card(self.p1).pk)
        ultimo = CardMudanca.objects.filter(card_pk=card.pk).order_by('-id').values_list('id', flat=True).first() or 0
        card._request_user = self.admin  # o log só grava com autor conhecido
        # Nome diferente de propósito: o log compara o NOME do projeto, e P1/P2
        # compartilham o nome 'P' (como acontece entre sprints), o que não gravaria
        # nem a linha de Projeto.
        outro = Project.objects.create(nome='Outro', sprint=self.s2, setor=self.setor)
        card.projeto = outro
        card.save()
        novas = CardMudanca.objects.filter(card_pk=card.pk, id__gt=ultimo)
        campos = {c.lower() for c in novas.values_list('campo', flat=True)}
        self.assertIn('projeto', campos)  # a mudança aconteceu e foi registrada...
        self.assertFalse({c for c in campos if 'sprint' in c})  # ...uma vez só

    def test_apagar_a_sprint_apaga_os_cards_dela(self):
        """O projeto agora sobrevive à sprint apagada (volta à anterior), então
        é a coluna do card que leva os cards dela — como antes, quando eles
        iam junto com o projeto criado pela virada."""
        card = self._card(self.p1)
        self.s1.delete()
        self.assertFalse(Card.objects.filter(pk=card.pk).exists())

    def test_salvar_so_o_projeto_tambem_grava_a_sprint(self):
        card = self._card(self.p1)
        card.projeto = self.p2
        card.save(update_fields=['projeto'])
        card.refresh_from_db()
        self.assertEqual(card.sprint_id, self.s2.pk)

    def test_trocar_a_sprint_do_projeto_leva_os_cards(self):
        card = self._card(self.p1)
        self.p1.sprint = self.s2
        self.p1.save()
        card.refresh_from_db()
        self.assertEqual(card.sprint_id, self.s2.pk)


class NinguemPerguntaASprintAoProjetoTests(SimpleTestCase):
    """O RF9 junta os projetos num só, e o projeto deixa de dizer a sprint do
    card. Este teste falha quando uma leitura nova voltar pelo caminho antigo."""

    def test_nenhuma_leitura_chega_a_sprint_do_card_pelo_projeto(self):
        apps = Path(__file__).resolve().parents[1]
        antigo = re.compile(r'(?<!do_)projeto__sprint(?!s_do_projeto)|\b(card|c)\.projeto\.sprint')
        achados = [
            f'{arquivo.relative_to(apps)}:{n}'
            for arquivo in apps.rglob('*.py')
            if 'migrations' not in arquivo.parts and not arquivo.name.startswith('test')
            and 'commands' not in arquivo.parts
            for n, linha in enumerate(arquivo.read_text(encoding='utf-8').splitlines(), 1)
            if antigo.search(linha)
        ]
        self.assertEqual(achados, [], 'Use `card.sprint` / `sprint__...`.')
