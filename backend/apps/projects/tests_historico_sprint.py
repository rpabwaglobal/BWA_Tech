"""RF9: reconstrução do histórico de sprints a partir das cópias da virada.

O risco aqui é juntar trabalhos diferentes: uma junção errada mistura o passado
de dois cards, e depois que as cópias forem apagadas não há como separar.
"""
import datetime as dt
import os
import tempfile
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import SetorCatalogo
from apps.projects.historico_sprint import fotografar
from apps.projects.models import (
    Card, CardLog, CardLogEventType, CardSprintHistorico, CardStatus, Project, Sprint,
)

User = get_user_model()


class HistoricoSprintTests(TestCase):

    def setUp(self):
        self.dono = User.objects.create_user('dono_hist', password='x', role='admin')
        self.setor = SetorCatalogo.objects.create(codename='setor_hist', nome='Histórico')
        agora = timezone.now()
        self.sprints, self.projetos = [], []
        for i in range(3):
            sprint = Sprint.objects.create(
                nome=f'H{i + 1}', data_inicio=agora - dt.timedelta(days=30 - 10 * i),
                fechamento_em=agora - dt.timedelta(days=21 - 10 * i), duracao_dias=9,
                supervisor=self.dono, setor=self.setor, finalizada=i < 2)
            self.sprints.append(sprint)
            self.projetos.append(Project.objects.create(
                nome='Portal', sprint=sprint, gerente_atribuido=self.dono))

    def _card(self, i, nome='Card', descricao='', status=CardStatus.A_DESENVOLVER):
        return Card.objects.create(
            nome=nome, descricao=descricao, status=status,
            projeto=self.projetos[i], responsavel=self.dono)

    def _virar(self, card, i):
        """Imita a virada ANTIGA, que deixou o acervo cheio de cópias: card novo
        na sprint seguinte, com a mesma data de criação e a timeline copiada."""
        card = Card.objects.get(pk=card.pk)
        copia = Card.objects.create(
            nome=card.nome, descricao=card.descricao, status=card.status,
            projeto=self.projetos[i], responsavel=card.responsavel)
        Card.objects.filter(pk=copia.pk).update(created_at=card.created_at)
        for log in card.logs.all():
            novo = CardLog.objects.create(
                card=copia, tipo_evento=log.tipo_evento, descricao=log.descricao)
            CardLog.objects.filter(pk=novo.pk).update(data=log.data)
        copia.refresh_from_db()
        return copia

    def _rodar(self, *args):
        saida = StringIO()
        call_command('reconstruir_historico_sprints', *args, stdout=saida)
        return saida.getvalue()

    def _fotos(self, card):
        return [(f.sprint.nome, f.status)
                for f in CardSprintHistorico.objects.filter(card=card)]

    def test_copias_da_virada_viram_um_card_com_o_estado_de_cada_sprint(self):
        c1 = self._card(0)
        c2 = self._virar(c1, 1)
        Card.objects.filter(pk=c2.pk).update(status=CardStatus.EM_DESENVOLVIMENTO)
        c2.refresh_from_db()
        c3 = self._virar(c2, 2)

        self._rodar('--aplicar')

        # A sprint aberta não tem foto: o estado dela é o do próprio card.
        self.assertEqual(self._fotos(c3), [
            ('H1', 'a_desenvolver'), ('H2', 'em_desenvolvimento')])
        self.assertEqual(CardSprintHistorico.objects.count(), 2)

    def test_liga_as_copias_antigas_a_um_card_que_a_virada_ja_moveu(self):
        """A ordem em produção não pode importar: se a primeira virada nova
        acontecer antes do comando, o passado continua sendo recuperável."""
        c1 = self._card(0, descricao='Rotina de vendas')
        c2 = self._card(1, descricao='Rotina de vendas')
        fotografar(Card.objects.filter(pk=c2.pk), self.sprints[1])
        c2.projeto = self.projetos[2]
        c2.save()

        self._rodar('--aplicar')

        self.assertEqual(
            list(CardSprintHistorico.objects.filter(card=c2)
                 .values_list('sprint__nome', 'card_origem_pk')),
            [('H1', c1.pk), ('H2', c2.pk)])

    def test_api_mostra_o_mesmo_historico_no_card_atual_e_na_copia_antiga(self):
        c1 = self._card(0)
        c2 = self._virar(c1, 1)
        c3 = self._virar(c2, 2)
        self._rodar('--aplicar')
        api = APIClient()
        api.force_authenticate(self.dono)

        atual = api.get(f'/api/cards/{c3.pk}/historico-sprints/').json()
        antigo = api.get(f'/api/cards/{c1.pk}/historico-sprints/').json()

        self.assertEqual([i['sprint'] for i in atual], ['H1', 'H2', 'H3'])
        self.assertEqual([i['atual'] for i in atual], [False, False, True])
        self.assertEqual([i['aberta_aqui'] for i in atual], [False, False, True])
        self.assertEqual([i['aberta_aqui'] for i in antigo], [True, False, False])

    def test_data_de_conclusao_so_aparece_na_sprint_em_que_concluiu(self):
        c1 = self._card(0)
        c2 = self._virar(c1, 1)
        c2.status = CardStatus.FINALIZADO
        c2.save()
        self._rodar('--aplicar')
        api = APIClient()
        api.force_authenticate(self.dono)

        itens = api.get(f'/api/cards/{c1.pk}/historico-sprints/').json()

        self.assertEqual([bool(i['finalizado_em']) for i in itens], [False, True])

    def test_card_que_nunca_saiu_da_sprint_nao_tem_historico(self):
        card = self._card(2)
        api = APIClient()
        api.force_authenticate(self.dono)

        self.assertEqual(api.get(f'/api/cards/{card.pk}/historico-sprints/').json(), [])

    def test_eventos_copiados_ligam_o_card_mesmo_renomeado(self):
        c1 = self._card(0)
        CardLog.objects.create(
            card=c1, tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT, descricao='marca')
        c2 = self._virar(c1, 1)
        Card.objects.filter(pk=c2.pk).update(
            nome='Outro nome', created_at=timezone.now())

        self._rodar('--aplicar')

        self.assertEqual(self._fotos(c2), [('H1', 'a_desenvolver'), ('H2', 'a_desenvolver')])

    def test_copia_antiga_liga_pela_descricao(self):
        self._card(0, descricao='Relatório de vendas por loja')
        novo = self._card(1, descricao='Relatório de vendas por loja')

        self._rodar('--aplicar')

        self.assertEqual(len(self._fotos(novo)), 2)

    def test_mesmo_nome_nao_basta(self):
        self._card(0, nome='Diagnóstico', descricao='Loja A')
        self._card(1, nome='Diagnóstico', descricao='Loja B')
        self._card(0, nome='Sem texto')
        self._card(1, nome='Sem texto')

        self.assertIn('Cards únicos: 4', self._rodar())

    def test_card_fechado_nao_gera_continuacao_pela_descricao(self):
        self._card(0, descricao='Rotina mensal', status=CardStatus.FINALIZADO)
        self._card(1, descricao='Rotina mensal')

        self.assertIn('Cards únicos: 2', self._rodar())

    def test_par_confirmado_no_csv_junta_e_o_nao_confirmado_fica_separado(self):
        a = self._card(0, nome='Agente IRPF')
        b = self._card(1, nome='Agente de IRPF')
        c = self._card(0, nome='X')
        d = self._card(1, nome='Y')
        fd, caminho = tempfile.mkstemp(suffix='.csv')
        with os.fdopen(fd, 'w', encoding='cp1252') as arquivo:
            arquivo.write('n;MESMO_CARD (sim/nao);anterior_card;seguinte_card\n'
                          f'1;SIM;{a.pk};{b.pk}\n2;nao;{c.pk};{d.pk}\n')
        self.addCleanup(os.remove, caminho)

        self._rodar('--revisao', caminho, '--aplicar')

        self.assertEqual(len(self._fotos(b)), 2)
        self.assertEqual(len(self._fotos(d)), 1)

    def test_prova_vale_mais_que_a_revisao(self):
        antigo = self._card(0, nome='Painel')
        continuacao = self._virar(antigo, 1)
        Card.objects.filter(pk=continuacao.pk).update(nome='Painel - Elogios')
        outro = self._card(1, nome='Painel')
        fd, caminho = tempfile.mkstemp(suffix='.csv')
        with os.fdopen(fd, 'w', encoding='utf-8') as arquivo:
            arquivo.write('MESMO_CARD;anterior_card;seguinte_card\n'
                          f'sim;{antigo.pk};{outro.pk}\n')
        self.addCleanup(os.remove, caminho)

        saida = self._rodar('--revisao', caminho, '--aplicar')

        self.assertIn('Par recusado', saida)
        self.assertEqual(len(self._fotos(continuacao)), 2)
        self.assertEqual(len(self._fotos(outro)), 1)

    def test_sem_aplicar_nao_grava_e_nao_sobrescreve_sem_pedir(self):
        self._card(0)
        self._rodar()
        self.assertEqual(CardSprintHistorico.objects.count(), 0)
        self._rodar('--aplicar')
        with self.assertRaises(CommandError):
            self._rodar('--aplicar')
        self._rodar('--aplicar', '--refazer')
        self.assertEqual(CardSprintHistorico.objects.count(), 1)
