"""RF4: a conta do calendário de capacidade (`capacidade.py`)."""
import datetime as dt
from types import SimpleNamespace

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from . import capacidade as cap

D = dt.date


def card(status='a_desenvolver', **kw):
    base = dict(data_inicio=None, data_fim=None, data_inicio_prevista=None, data_fim_prevista=None)
    return SimpleNamespace(status=status, **{**base, **kw})


class DiasTests(TestCase):  # lê os feriados cadastrados, então precisa do banco
    def test_pula_fim_de_semana_e_feriado(self):
        # 24/12/2026 (quinta) a 28/12 (segunda): 25/12 é Natal, 26 e 27 são fim de semana.
        self.assertEqual(cap.dias_uteis(D(2026, 12, 24), D(2026, 12, 28)), [D(2026, 12, 24), D(2026, 12, 28)])

    def test_proximos_sete_dias_uteis_atravessam_a_virada(self):
        dias = cap.proximos_dias_uteis(D(2026, 12, 23))  # quarta
        self.assertEqual(len(dias), 7)
        self.assertEqual(dias[0], D(2026, 12, 23))
        self.assertNotIn(D(2026, 12, 25), dias)
        self.assertTrue(all(d.weekday() < 5 for d in dias))


class IntervaloTests(SimpleTestCase):
    def test_em_andamento_usa_as_datas_reais_e_a_desenvolver_as_previstas(self):
        em = card('em_desenvolvimento', data_inicio=dt.datetime(2026, 12, 15, 10), data_fim=dt.datetime(2026, 12, 18, 17),
                  data_inicio_prevista=D(2026, 12, 1), data_fim_prevista=D(2026, 12, 2))
        self.assertEqual(cap.intervalo_do_card(em), (D(2026, 12, 15), D(2026, 12, 18)))
        fila = card('a_desenvolver', data_inicio=dt.datetime(2026, 12, 15, 10),
                    data_inicio_prevista=D(2026, 12, 21), data_fim_prevista=D(2026, 12, 22))
        self.assertEqual(cap.intervalo_do_card(fila), (D(2026, 12, 21), D(2026, 12, 22)))

    def test_ponta_so_ocupa_o_dia_e_sem_datas_fica_de_fora(self):
        self.assertEqual(cap.intervalo_do_card(card(data_fim_prevista=D(2026, 12, 22))), (D(2026, 12, 22), D(2026, 12, 22)))
        self.assertIsNone(cap.intervalo_do_card(card()))

    def test_em_andamento_sem_prazo_real_usa_o_fim_previsto(self):
        c = card('em_desenvolvimento', data_inicio=dt.datetime(2026, 12, 15, 10), data_fim_prevista=D(2026, 12, 17))
        self.assertEqual(cap.intervalo_do_card(c), (D(2026, 12, 15), D(2026, 12, 17)))


class AtrasadoEmAndamentoTests(SimpleTestCase):
    HOJE = D(2026, 12, 15)

    def test_em_andamento_vencido_segue_ocupando_ate_hoje(self):
        c = card('em_homologacao', data_inicio=dt.datetime(2026, 12, 8, 10), data_fim=dt.datetime(2026, 12, 9, 17))
        self.assertEqual(cap.intervalo_do_card(c), (D(2026, 12, 8), D(2026, 12, 9)))
        self.assertEqual(cap.intervalo_do_card(c, self.HOJE), (D(2026, 12, 8), self.HOJE))

    def test_a_desenvolver_vencido_nao_estica(self):
        c = card('a_desenvolver', data_inicio_prevista=D(2026, 12, 8), data_fim_prevista=D(2026, 12, 9))
        self.assertEqual(cap.intervalo_do_card(c, self.HOJE), (D(2026, 12, 8), D(2026, 12, 9)))

    def test_prazo_no_futuro_nao_muda(self):
        c = card('em_desenvolvimento', data_inicio=dt.datetime(2026, 12, 14, 10), data_fim=dt.datetime(2026, 12, 18, 17))
        self.assertEqual(cap.intervalo_do_card(c, self.HOJE), (D(2026, 12, 14), D(2026, 12, 18)))


class LinhasTests(SimpleTestCase):
    def test_cards_em_paralelo_ficam_em_linhas_separadas(self):
        itens = [
            {'id': 1, 'inicio': D(2026, 12, 15), 'fim': D(2026, 12, 18)},
            {'id': 2, 'inicio': D(2026, 12, 16), 'fim': D(2026, 12, 17)},
            {'id': 3, 'inicio': D(2026, 12, 19), 'fim': D(2026, 12, 21)},
        ]
        linhas = {i['id']: i['linha'] for i in cap.distribuir_em_linhas(itens)}
        self.assertEqual(linhas, {1: 0, 2: 1, 3: 0})

    def test_um_card_que_comeca_quando_o_outro_acaba_ainda_e_paralelo(self):
        itens = [
            {'id': 1, 'inicio': D(2026, 12, 15), 'fim': D(2026, 12, 16)},
            {'id': 2, 'inicio': D(2026, 12, 16), 'fim': D(2026, 12, 17)},
        ]
        self.assertEqual({i['id']: i['linha'] for i in cap.distribuir_em_linhas(itens)}, {1: 0, 2: 1})


class LivreEmTests(SimpleTestCase):
    def test_livre_no_fim_do_ultimo_card_ou_ja_livre(self):
        hoje = D(2026, 12, 15)
        self.assertEqual(cap.livre_em([D(2026, 12, 18), D(2026, 12, 22)], hoje), D(2026, 12, 22))
        self.assertIsNone(cap.livre_em([], hoje))
        self.assertIsNone(cap.livre_em([D(2026, 12, 10)], hoje))


class CapacidadeApiTests(TestCase):
    """A rota: devs, calendário, "Livre em", sem data e as abas."""

    def setUp(self):
        import datetime as dt

        from django.contrib.auth import get_user_model
        from django.utils import timezone
        from rest_framework.test import APIClient

        from apps.accounts.models import Cargo, SetorCatalogo
        from .models import Card, Project, Sprint

        User = get_user_model()
        self.setor = SetorCatalogo.objects.create(codename='cap_tec', nome='Tec CAP')
        self.admin = User.objects.create_superuser(
            username='cap_admin', email='cap@example.com', password='x' * 12)
        Cargo.objects.create(codename='cap_dev', nome='Dev CAP', permissoes_padrao=['view_content'])
        self.ana = User.objects.create_user(
            username='cap_ana', email='ana_cap@example.com', password='x' * 12,
            first_name='Ana', role='cap_dev', setor='cap_tec')
        self.beto = User.objects.create_user(
            username='cap_beto', email='beto_cap@example.com', password='x' * 12,
            first_name='Beto', role='cap_dev', setor='cap_tec')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='S CAP', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.velha = Sprint.objects.create(
            nome='Velha CAP', data_inicio=agora - dt.timedelta(days=40),
            fechamento_em=agora - dt.timedelta(days=26), duracao_dias=15,
            supervisor=self.admin, setor=self.setor, finalizada=True)
        self.proj = Project.objects.create(nome='Flow CAP', sprint=self.sprint, setor=self.setor)
        hoje = timezone.localdate()
        self.hoje = hoje
        mk = lambda nome, **kw: Card.objects.create(nome=nome, projeto=self.proj, **kw)
        self.c1 = mk('Em curso', responsavel=self.ana, status='em_desenvolvimento',
                     data_inicio=agora, data_fim=agora + dt.timedelta(days=3))
        self.c2 = mk('Paralelo', responsavel=self.ana, status='em_desenvolvimento',
                     data_inicio=agora, data_fim=agora + dt.timedelta(days=1))
        self.c3 = mk('Sem data', responsavel=self.ana, status='a_desenvolver')
        self.c4 = mk('Sem dono', status='a_desenvolver', prazo_solicitante=hoje + dt.timedelta(days=5),
                     prioridade='urgente')
        self.c5 = mk('Sem dono sem prazo', status='a_desenvolver', prioridade='urgente')
        self.c6 = mk('Sem dono mais perto', status='a_desenvolver',
                     prazo_solicitante=hoje + dt.timedelta(days=2), prioridade='demais_pedidos')
        self.copia = mk('Copia antiga', responsavel=self.beto, status='em_desenvolvimento')
        Card.objects.filter(pk=self.copia.pk).update(sprint=self.velha)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _dev(self, dados, nome):
        return next(d for d in dados['devs'] if d['nome'].startswith(nome))

    def test_calendario_tem_uma_linha_por_dev_e_os_cards_em_paralelo_em_linhas_separadas(self):
        r = self.client.get('/api/capacidade/')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(len(r.data['dias']), 7)
        ana = self._dev(r.data, 'Ana')
        self.assertEqual(ana['linhas'], 2)
        self.assertEqual({c['nome'] for c in ana['cards']}, {'Em curso', 'Paralelo'})
        self.assertEqual(ana['sem_data'], 1)
        self.assertIsNotNone(ana['livre_em'])
        beto = self._dev(r.data, 'Beto')
        self.assertEqual(beto['cards'], [])
        self.assertIsNone(beto['livre_em'])

    def test_com_sprint_mostra_os_dias_dela_e_o_filtro_de_responsavel_vale(self):
        r = self.client.get('/api/capacidade/', {'sprint': self.sprint.pk, 'periodo': 'sprint', 'responsavel': self.ana.pk})
        self.assertEqual(r.data['sprint']['id'], self.sprint.pk)
        self.assertEqual([d['nome'][:3] for d in r.data['devs']], ['Ana'])

    def test_backlog_ordena_por_prazo_do_solicitante_e_depois_prioridade(self):
        r = self.client.get('/api/capacidade/backlog/')
        self.assertEqual([c['nome'] for c in r.data],
                         ['Sem dono mais perto', 'Sem dono', 'Sem dono sem prazo'])

    def test_cards_dos_devs_poe_o_sem_data_primeiro_e_ignora_copia_de_sprint_encerrada(self):
        r = self.client.get('/api/capacidade/cards-dos-devs/')
        nomes = [c['nome'] for c in r.data]
        self.assertEqual(nomes[0], 'Sem data')
        self.assertNotIn('Copia antiga', nomes)
        self.assertTrue(r.data[0]['sem_data_prevista'])

    def test_terceira_sprint_conta_as_passagens(self):
        from .models import CardSprintHistorico
        outra = type(self.sprint).objects.create(
            nome='Outra CAP', data_inicio=self.sprint.data_inicio, fechamento_em=self.sprint.fechamento_em,
            duracao_dias=15, supervisor=self.admin, setor=self.setor, finalizada=True)
        for s in (self.velha, outra):
            CardSprintHistorico.objects.create(
                card=self.c1, sprint=s, card_origem_pk=self.c1.pk, nome=self.c1.nome,
                projeto_nome='Flow CAP', status='em_desenvolvimento', status_rotulo='Em Desenvolvimento')
        r = self.client.get('/api/capacidade/terceira-sprint/')
        self.assertEqual([(c['nome'], c['sprints']) for c in r.data], [('Em curso', 3)])

    def test_suporte_lista_so_chamados_abertos(self):
        r = self.client.get('/api/capacidade/suporte/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data, [])

    def test_backlog_ignora_o_filtro_de_responsavel(self):
        r = self.client.get('/api/capacidade/backlog/', {'responsavel': self.ana.pk})
        self.assertEqual(len(r.data), 3)

    def test_filtro_de_sprint_recorta_os_cards_e_o_periodo_define_os_dias(self):
        from .models import Card
        outra = type(self.sprint).objects.create(
            nome='Outra aberta CAP', data_inicio=self.sprint.data_inicio,
            fechamento_em=self.sprint.fechamento_em, duracao_dias=15,
            supervisor=self.admin, setor=self.setor)
        Card.objects.filter(pk=self.c1.pk).update(sprint=outra)
        r = self.client.get('/api/capacidade/', {'sprint': self.sprint.pk, 'periodo': 'semana'})
        ana = next(d for d in r.data['devs'] if d['nome'].startswith('Ana'))
        self.assertNotIn('Em curso', {c['nome'] for c in ana['cards']})
        self.assertLessEqual(len(r.data['dias']), 5)

    def test_card_em_andamento_vencido_aparece_ate_hoje_mas_continua_vencido(self):
        import datetime as dt

        from django.utils import timezone

        from .models import Card
        agora = timezone.now()
        Card.objects.create(nome='Atrasado CAP', projeto=self.proj, responsavel=self.beto,
                            status='em_desenvolvimento', sprint=self.sprint,
                            data_inicio=agora - dt.timedelta(days=9), data_fim=agora - dt.timedelta(days=6))
        r = self.client.get('/api/capacidade/', {'periodo': 'semana'})
        beto = next(d for d in r.data['devs'] if d['id'] == self.beto.pk)
        item = next(c for c in beto['cards'] if c['nome'] == 'Atrasado CAP')
        self.assertEqual(item['fim'], self.hoje)
        self.assertEqual(item['fim_original'], timezone.localtime(agora - dt.timedelta(days=6)).date())
        self.assertEqual(beto['atrasados'], 1)
        self.assertGreater(beto['livre_em'], self.hoje)

    def test_calendario_diz_ate_quando_vale_a_sprint_de_referencia(self):
        # Mesmo num período curto (que não é "sprint inteira"), a tela precisa saber onde a sprint
        # termina para explicar se um card encaixado cai fora dela.
        r = self.client.get('/api/capacidade/', {'sprint': self.sprint.pk, 'periodo': 'semana'})
        ref = r.data['sprint_referencia']
        self.assertEqual(ref['nome'], self.sprint.nome)
        self.assertEqual(ref['fim'], timezone.localtime(self.sprint.fechamento_em).date())

    def test_sprint_sistemica_nao_vira_calendario_de_100_anos(self):
        from django.utils import timezone
        type(self.sprint).objects.create(
            nome='Sistêmica CAP', data_inicio=timezone.now() - dt.timedelta(days=200),
            fechamento_em=timezone.now() + dt.timedelta(days=36500), duracao_dias=15,
            supervisor=self.admin, setor=self.setor, is_system=True)
        r = self.client.get('/api/capacidade/', {'periodo': 'sprint'})
        self.assertEqual(r.data['sprint']['id'], self.sprint.pk)
        self.assertLessEqual(len(r.data['dias']), 60)

    def test_periodos_do_calendario(self):
        semana = self.client.get('/api/capacidade/', {'periodo': 'semana'}).data['dias']
        self.assertLessEqual(len(semana), 5)
        d15 = self.client.get('/api/capacidade/', {'periodo': '15'}).data['dias']
        d30 = self.client.get('/api/capacidade/', {'periodo': '30'}).data['dias']
        self.assertGreater(len(d30), len(d15))
        self.assertGreater(len(d15), 7)
        padrao = self.client.get('/api/capacidade/').data['dias']
        self.assertEqual(len(padrao), 7)
        sprint = self.client.get('/api/capacidade/', {'periodo': 'sprint'}).data
        self.assertEqual(sprint['sprint']['id'], self.sprint.pk)

    def test_card_aberto_vencido_deixa_o_dev_em_atraso_e_nao_livre(self):
        from django.utils import timezone
        from .models import Card
        d = timezone.localdate() - dt.timedelta(days=5)
        Card.objects.filter(pk__in=[self.c1.pk, self.c2.pk]).update(
            data_inicio=timezone.now() - dt.timedelta(days=9), data_fim=timezone.now() - dt.timedelta(days=5))
        r = self.client.get('/api/capacidade/')
        ana = next(x for x in r.data['devs'] if x['nome'].startswith('Ana'))
        self.assertEqual(ana['atrasados'], 2)
        # Em andamento e vencidos: seguem ocupando o dev até hoje, então ele só fica livre depois.
        from .encaixe import primeiro_util
        self.assertEqual(ana['livre_em'], primeiro_util(timezone.localdate() + dt.timedelta(days=1)))
        beto = next(x for x in r.data['devs'] if x['nome'].startswith('Beto'))
        self.assertEqual(beto['atrasados'], 0)
        self.assertGreater(d, d - dt.timedelta(days=1))

    def test_livre_em_e_o_dia_util_depois_do_ultimo_card(self):
        from django.utils import timezone
        from .encaixe import primeiro_util
        r = self.client.get('/api/capacidade/')
        ana = next(x for x in r.data['devs'] if x['nome'].startswith('Ana'))
        ultimo = timezone.localtime(self.c1.data_fim).date()
        self.assertEqual(ana['livre_em'], primeiro_util(ultimo + dt.timedelta(days=1)))
