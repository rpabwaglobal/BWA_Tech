"""Empurrar os cards atrás de um card atrasado em andamento (RF4/RF5, 15/12/2026).

O que está em jogo: só anda o card A DESENVOLVER, com data prevista e FORA do paralelo; rodar duas
vezes no mesmo dia não anda duas vezes; e o log do card diz por que a data mudou.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.accounts.models import Cargo, SetorCatalogo

from . import empurrar_atrasos
from .models import Card, CardLog, CardMudanca, Project, Sprint

D = dt.date
HOJE = D(2026, 12, 15)  # terça


class EmpurrarAtrasosTests(TestCase):
    def setUp(self):
        from django.utils import timezone
        User = get_user_model()
        self.setor = SetorCatalogo.objects.create(codename='emp_tec', nome='Tec EMP')
        self.admin = User.objects.create_superuser(username='emp_admin', email='emp@example.com', password='x' * 12)
        Cargo.objects.create(codename='emp_dev', nome='Dev EMP', permissoes_padrao=['view_content'])
        self.dev = User.objects.create_user(username='emp_dev1', email='dev_emp@example.com', password='x' * 12,
                                            first_name='Dev', role='emp_dev', setor='emp_tec')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(nome='S EMP', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
                                            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.proj = Project.objects.create(nome='Flow EMP', sprint=self.sprint, setor=self.setor)
        fuso = timezone.get_current_timezone()
        aware = lambda d, h=10: timezone.make_aware(dt.datetime.combine(d, dt.time(h)), fuso)
        mk = lambda nome, **kw: Card.objects.create(nome=nome, projeto=self.proj, responsavel=self.dev, **kw)
        # O card que segura o dev: em desenvolvimento, venceu dia 9.
        self.segura = mk('Segura', status='em_desenvolvimento', data_inicio=aware(D(2026, 12, 7)), data_fim=aware(D(2026, 12, 9)))
        # Sequenciais a desenvolver (não se sobrepõem a ninguém): andam.
        self.a = mk('A', status='a_desenvolver', data_inicio_prevista=D(2026, 12, 14), data_fim_prevista=D(2026, 12, 16))
        self.b = mk('B', status='a_desenvolver', data_inicio_prevista=D(2026, 12, 17), data_fim_prevista=D(2026, 12, 18))
        self.mk, self.aware = mk, aware

    def datas(self, card):
        card.refresh_from_db()
        return card.data_inicio_prevista, card.data_fim_prevista

    def test_ensaio_nao_grava(self):
        itens = empurrar_atrasos.calcular(HOJE)
        self.assertEqual({i['card'].nome for i in itens}, {'A', 'B'})
        self.assertEqual(self.datas(self.a), (D(2026, 12, 14), D(2026, 12, 16)))

    def test_empurra_o_que_comecaria_preso_e_a_cascata_acompanha(self):
        empurrar_atrasos.aplicar(HOJE)
        # Primeiro dia livre: quarta 16/12. A (3 dias úteis) vai de 16 a 18; B (2 dias) vai de 21 a 22.
        self.assertEqual(self.datas(self.a), (D(2026, 12, 16), D(2026, 12, 18)))
        self.assertEqual(self.datas(self.b), (D(2026, 12, 21), D(2026, 12, 22)))

    def test_rodar_de_novo_no_mesmo_dia_nao_anda_de_novo(self):
        empurrar_atrasos.aplicar(HOJE)
        antes = (self.datas(self.a), self.datas(self.b))
        self.assertEqual(empurrar_atrasos.aplicar(HOJE), [])
        self.assertEqual((self.datas(self.a), self.datas(self.b)), antes)

    def test_card_em_paralelo_nao_anda(self):
        # P cruza os dias de A: os dois são simultâneos de propósito, então nenhum dos dois é mexido.
        self.mk('P', status='a_desenvolver', data_inicio_prevista=D(2026, 12, 15), data_fim_prevista=D(2026, 12, 16))
        empurrar_atrasos.aplicar(HOJE)
        self.assertEqual(self.datas(self.a), (D(2026, 12, 14), D(2026, 12, 16)))
        self.assertEqual({c.nome for c in Card.objects.filter(data_inicio_prevista=D(2026, 12, 15))}, {'P'})

    def test_so_anda_a_desenvolver_com_data_prevista(self):
        sem_data = self.mk('Sem data', status='a_desenvolver')
        em_dev = self.mk('Em dev', status='em_desenvolvimento', data_inicio=self.aware(D(2026, 12, 17)),
                         data_fim=self.aware(D(2026, 12, 19)))
        empurrar_atrasos.aplicar(HOJE)
        self.assertEqual(self.datas(sem_data), (None, None))
        em_dev.refresh_from_db()
        self.assertEqual(em_dev.data_inicio, self.aware(D(2026, 12, 17)))

    def test_sem_card_atrasado_em_andamento_nada_anda(self):
        Card.objects.filter(pk=self.segura.pk).update(data_fim=self.aware(D(2026, 12, 22)))
        self.assertEqual(empurrar_atrasos.aplicar(HOJE), [])

    def test_a_linha_do_tempo_diz_o_motivo(self):
        empurrar_atrasos.aplicar(HOJE)
        linha = CardMudanca.objects.filter(card_pk=self.a.pk, campo='data_inicio_prevista').latest('id')
        self.assertIn('Segura', linha.motivo)
        self.assertEqual(linha.aprovado_por, 'Automático')
        # E a linha do tempo que se abre no card, com as datas PREVISTAS e o motivo.
        texto = CardLog.objects.filter(card=self.a).latest('id').descricao
        self.assertIn('Data Início Prevista: 14/12/2026', texto)
        self.assertIn('Motivo: Empurrado porque o responsável está com um card atrasado', texto)
