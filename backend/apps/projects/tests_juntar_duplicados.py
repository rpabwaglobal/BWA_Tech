"""Juntar cards duplicados (15/12/2026): o log do antigo vai para o novo, e o antigo some.

O que está em jogo: só se junta o que é de fato o mesmo trabalho (mesmo projeto, sprint, nome e
responsável); nunca se apaga um duplicado que tenha dado que a linha de log não carrega; o ensaio
não grava; e o dev não recebe "card deletado" por um card que continua existindo.
"""
import datetime as dt
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import Cargo, SetorCatalogo

from . import juntar_duplicados
from .models import Card, CardLog, CardLogEventType, Notification, Project, Sprint


class JuntarDuplicadosTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.setor = SetorCatalogo.objects.create(codename='jd_tec', nome='Tec JD')
        self.admin = User.objects.create_superuser(username='jd_admin', email='jd@example.com', password='x' * 12)
        Cargo.objects.create(codename='jd_dev', nome='Dev JD', permissoes_padrao=['view_content'])
        self.dev = User.objects.create_user(username='jd_dev1', email='dev_jd@example.com', password='x' * 12,
                                            first_name='Dev', role='jd_dev', setor='jd_tec')
        self.outro = User.objects.create_user(username='jd_dev2', email='dev2_jd@example.com', password='x' * 12,
                                              first_name='Outro', role='jd_dev', setor='jd_tec')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(nome='S JD', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
                                            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.proj = Project.objects.create(nome='Flow JD', sprint=self.sprint, setor=self.setor)
        mk = lambda: Card.objects.create(nome='Layout', projeto=self.proj, responsavel=self.dev,
                                         status='finalizado', descricao='mesma coisa')
        self.antigo = mk()
        self.novo = mk()
        # created_at é auto_now_add: força o antigo a ser mesmo o mais velho.
        Card.objects.filter(pk=self.antigo.pk).update(created_at=timezone.now() - dt.timedelta(days=1))
        CardLog.objects.create(card=self.antigo, tipo_evento=CardLogEventType.COMENTARIO,
                               descricao='primeira versao do layout', usuario=self.dev)

    def junta(self, **kw):
        return juntar_duplicados.juntar(self.novo.pk, self.antigo.pk, **kw)

    def test_ensaio_nao_grava_nada(self):
        self.junta(executar=False)
        self.assertTrue(Card.objects.filter(pk=self.antigo.pk).exists())
        self.assertFalse(self.novo.logs.filter(descricao__contains='juntado').exists())

    def test_executar_leva_o_log_do_antigo_para_o_novo_e_apaga_o_antigo(self):
        self.junta(executar=True)
        self.assertFalse(Card.objects.filter(pk=self.antigo.pk).exists())
        log = self.novo.logs.get(descricao__contains='juntado')
        self.assertIn(f'#{self.antigo.pk}', log.descricao)
        self.assertIn('primeira versao do layout', log.descricao)  # a linha do log do antigo sobrevive em texto

    def test_nao_avisa_o_dev_de_que_o_card_foi_deletado(self):
        Notification.objects.all().delete()
        self.junta(executar=True)
        self.assertFalse(Notification.objects.filter(titulo='Card Deletado').exists())

    def test_recusa_responsavel_diferente(self):
        Card.objects.filter(pk=self.novo.pk).update(responsavel=self.outro)
        with self.assertRaises(juntar_duplicados.JuncaoRecusada):
            self.junta(executar=True)
        self.assertTrue(Card.objects.filter(pk=self.antigo.pk).exists())

    def test_recusa_sprint_diferente(self):
        outra = Sprint.objects.create(nome='S JD 2', data_inicio=timezone.now(), fechamento_em=timezone.now() + dt.timedelta(days=14),
                                      duracao_dias=15, supervisor=self.admin, setor=self.setor)
        Card.objects.filter(pk=self.novo.pk).update(sprint=outra)
        with self.assertRaises(juntar_duplicados.JuncaoRecusada):
            self.junta()

    def test_recusa_duplicado_com_comentario_que_o_log_nao_carrega(self):
        Card.objects.filter(pk=self.antigo.pk).update(card_comment='observacao importante')
        with self.assertRaises(juntar_duplicados.JuncaoRecusada) as erro:
            self.junta(executar=True)
        self.assertIn('comentário', str(erro.exception))
        self.assertTrue(Card.objects.filter(pk=self.antigo.pk).exists())

    def test_recusa_se_o_que_fica_e_o_mais_velho(self):
        # Fica o MAIS NOVO. Par invertido (o antigo como base) é erro de quem digitou.
        with self.assertRaises(juntar_duplicados.JuncaoRecusada):
            juntar_duplicados.juntar(self.antigo.pk, self.novo.pk, executar=True)

    def test_comando_valida_tudo_antes_de_gravar_qualquer_par(self):
        with self.assertRaises(CommandError):
            call_command('juntar_cards_duplicados', '--par', f'{self.novo.pk}:{self.antigo.pk}',
                         '--par', '999999:999998', '--executar', stdout=StringIO())
        self.assertTrue(Card.objects.filter(pk=self.antigo.pk).exists())  # o par bom NÃO foi feito
