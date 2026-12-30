"""`GET /api/cards/?projeto=<id>&sprint=<id>`: o projeto aberto pede UMA sprint.

O projeto atravessa as sprints (RF9) e acumula cards: o de IA chegou a ~1000.
A tela abria baixando tudo, em páginas SEQUENCIAIS de 200, para depois mostrar só
a sprint atual no navegador. O filtro no servidor é o que evita o download.

O que mais importa aqui é que o filtro vale para os dois tipos de linha da
resposta: o card vivo e o retrato (o card que seguiu para outra sprint). Filtrar
só os vivos deixaria os retratos de todas as sprints vazarem para a lista.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo
from apps.projects.models import (
    Card, CardSprintHistorico, CardStatus, Notification, NotificationType, Project, Sprint,
)
from apps.projects.services import finalizar_sprint_replicacao

User = get_user_model()


class CardsPorSprintTests(APITestCase):

    def setUp(self):
        self.admin = User.objects.create_user(
            username='admin_cps', email='admin.cps@example.com', password='x' * 12,
            role='admin', is_superuser=True, is_staff=True)
        self.setor = SetorCatalogo.objects.create(codename='setor_cps', nome='CPS')
        agora = timezone.now()
        self.velha = Sprint.objects.create(
            nome='Velha', data_inicio=agora - dt.timedelta(days=10),
            fechamento_em=agora - dt.timedelta(minutes=5), duracao_dias=9,
            supervisor=self.admin, setor=self.setor)
        self.nova = Sprint.objects.create(
            nome='Nova', data_inicio=agora - dt.timedelta(minutes=1),
            fechamento_em=agora + dt.timedelta(days=7), duracao_dias=8,
            supervisor=self.admin, setor=self.setor)
        self.projeto = Project.objects.create(nome='Projeto', sprint=self.velha, setor=self.setor)
        self.client.force_authenticate(self.admin)

    def _card(self, nome, status):
        return Card.objects.create(
            nome=nome, projeto=self.projeto, status=status, criado_por=self.admin)

    def _nomes(self, query):
        r = self.client.get(f'/api/cards/?projeto={self.projeto.pk}&page_size=200&{query}')
        self.assertEqual(r.status_code, 200, r.content)
        return sorted((c['nome'], c['seguiu_para']) for c in r.json()['results'])

    def test_sem_filtro_traz_todas_as_sprints(self):
        self._card('entregue na velha', CardStatus.FINALIZADO)
        self._card('pendente', CardStatus.EM_DESENVOLVIMENTO)
        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)
        self.assertEqual(
            self._nomes(''), [('entregue na velha', None), ('pendente', None)])

    def test_filtra_pela_sprint_e_o_retrato_so_vem_da_sprint_pedida(self):
        self._card('entregue na velha', CardStatus.FINALIZADO)
        self._card('pendente', CardStatus.EM_DESENVOLVIMENTO)
        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)
        # O pendente foi MOVIDO para a nova; o entregue ficou na velha.
        self.assertEqual(self._nomes(f'sprint={self.nova.pk}'), [('pendente', None)])
        self.assertEqual(
            self._nomes(f'sprint={self.velha.pk}'), [('entregue na velha', None)])

    def test_sprint_fechada_mostra_quem_seguiu_no_mesmo_projeto(self):
        """O caso comum da virada: o card muda de sprint e continua no mesmo projeto.

        Com `?sprint=` ele não vem como linha viva (já está na outra sprint), então
        só o retrato o mantém no quadro da sprint fechada.
        """
        self._card('entregue', CardStatus.FINALIZADO)
        self._card('pendente', CardStatus.EM_DESENVOLVIMENTO)
        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)

        todos = '&incluir_passagens=1'
        self.assertEqual(
            self._nomes(f'sprint={self.velha.pk}{todos}'),
            [('entregue', None), ('pendente', 'Nova')])
        self.assertEqual(self._nomes(f'sprint={self.nova.pk}{todos}'), [('pendente', None)])
        # Sem filtro de sprint o card vivo já aparece: o retrato não o repete.
        self.assertEqual(self._nomes(todos), [('entregue', None), ('pendente', None)])

    def test_virada_nao_notifica_card_atualizado(self):
        """Mover o card de sprint não é edição de ninguém."""
        dev = User.objects.create_user(
            username='dev_cps', email='dev.cps@example.com', password='x' * 12)
        Project.objects.filter(pk=self.projeto.pk).update(gerente_atribuido=self.admin)
        Card.objects.create(
            nome='pendente', projeto=Project.objects.get(pk=self.projeto.pk),
            status=CardStatus.EM_DESENVOLVIMENTO, criado_por=self.admin, responsavel=dev)
        antes = Notification.objects.filter(tipo=NotificationType.CARD_UPDATED).count()

        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)

        self.assertEqual(
            Notification.objects.filter(tipo=NotificationType.CARD_UPDATED).count(), antes)

    def test_retrato_so_aparece_na_sprint_dele(self):
        """O card que mudou de projeto deixa o retrato no antigo, na sprint em que estava."""
        Project.objects.create(nome=self.projeto.nome, sprint=self.nova, status='criado')
        self._card('mudou de projeto', CardStatus.EM_DESENVOLVIMENTO)
        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)

        todos = '&incluir_passagens=1'
        self.assertEqual(self._nomes(todos), [('mudou de projeto', 'Nova')])
        self.assertEqual(self._nomes(f'sprint={self.velha.pk}{todos}'), [('mudou de projeto', 'Nova')])
        self.assertEqual(self._nomes(f'sprint={self.nova.pk}{todos}'), [])

    def test_o_retrato_traz_o_fechamento_da_sprint_dele(self):
        """O selo "Atrasado" do retrato é julgado por esta data (`instanteDoVeredito`, no frontend).

        Sem ela o retrato fica sem veredito, e o teste do frontend, que monta o
        card à mão, não perceberia que o servidor deixou de mandá-la.
        """
        Project.objects.create(nome=self.projeto.nome, sprint=self.nova, status='criado')
        self._card('mudou de projeto', CardStatus.EM_DESENVOLVIMENTO)
        finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)

        r = self.client.get(
            f'/api/cards/?projeto={self.projeto.pk}&page_size=200&incluir_passagens=1')
        retrato, = [c for c in r.json()['results'] if c['seguiu_para']]
        enviado = retrato['projeto_detail']['sprint_detail']
        self.assertEqual(enviado['nome'], 'Velha')
        self.assertEqual(
            dt.datetime.fromisoformat(enviado['fechamento_em']), self.velha.fechamento_em)

    # --- "Todas as sprints": um card só, na última versão -----------------------------

    def _copia_antiga(self):
        """Cópia da era anterior à virada por movimento: linha própria na sprint velha,
        ligada à versão atual (`atual`) só pela foto."""
        antiga = Card.objects.create(
            nome='v1', projeto=self.projeto, status=CardStatus.EM_DESENVOLVIMENTO,
            criado_por=self.admin)
        atual = Card.objects.create(
            nome='v2', projeto=self.projeto, status=CardStatus.EM_DESENVOLVIMENTO,
            criado_por=self.admin)
        # `save()` herda a sprint do projeto: a posição de cada versão é gravada à parte.
        Card.objects.filter(pk=antiga.pk).update(sprint=self.velha)
        Card.objects.filter(pk=atual.pk).update(sprint=self.nova)
        CardSprintHistorico.objects.create(
            card=atual, sprint=self.velha, projeto=self.projeto, card_origem_pk=antiga.pk,
            nome='v1', projeto_nome=self.projeto.nome,
            status=CardStatus.EM_DESENVOLVIMENTO, status_rotulo='Em desenvolvimento')
        return antiga, atual

    def test_todas_as_sprints_nao_repete_a_copia_antiga_do_card(self):
        self._copia_antiga()
        self.assertEqual(self._nomes('&incluir_passagens=1'), [('v2', None)])

    def test_na_sprint_a_copia_antiga_e_a_versao_final_dela(self):
        self._copia_antiga()
        velha = f'sprint={self.velha.pk}&incluir_passagens=1'
        nova = f'sprint={self.nova.pk}&incluir_passagens=1'
        self.assertEqual(self._nomes(velha), [('v1', None)])
        self.assertEqual(self._nomes(nova), [('v2', None)])

    def test_sem_incluir_passagens_a_listagem_de_trabalho_nao_e_recortada(self):
        """Quem lista cards para trabalhar (Meus Afazeres, quadro) segue vendo as linhas."""
        self._copia_antiga()
        self.assertEqual(self._nomes(''), [('v1', None), ('v2', None)])

    def test_todas_as_sprints_traz_so_o_ultimo_retrato_do_card_que_saiu(self):
        """O card que passou por duas sprints e foi para outro projeto aparece uma vez."""
        outro = Project.objects.create(nome='Outro', sprint=self.nova, setor=self.setor)
        card = Card.objects.create(
            nome='saiu', projeto=outro, status=CardStatus.EM_DESENVOLVIMENTO,
            criado_por=self.admin)
        Card.objects.filter(pk=card.pk).update(sprint=self.nova)
        antes = Sprint.objects.create(
            nome='Antes', data_inicio=self.velha.data_inicio - dt.timedelta(days=20),
            fechamento_em=self.velha.data_inicio - dt.timedelta(days=1), duracao_dias=19,
            supervisor=self.admin, setor=self.setor)
        for sprint, nome in ((antes, 'saiu (antes)'), (self.velha, 'saiu (velha)')):
            CardSprintHistorico.objects.create(
                card=card, sprint=sprint, projeto=self.projeto, card_origem_pk=card.pk,
                nome=nome, projeto_nome=self.projeto.nome,
                status=CardStatus.EM_DESENVOLVIMENTO, status_rotulo='Em desenvolvimento')
        self.assertEqual(self._nomes('&incluir_passagens=1'), [('saiu (velha)', 'Nova')])
        self.assertEqual(
            self._nomes(f'sprint={antes.pk}&incluir_passagens=1'), [('saiu (antes)', 'Nova')])
