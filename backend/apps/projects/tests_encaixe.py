"""RF5 do PRD de dez/2026: o encaixe de card.

Duas camadas: a conta pura (`encaixe.py`) e a rota que grava (`cards/encaixar/`),
onde o que importa é tudo-ou-nada, o servidor refazer a conta e a trava de datas
(RF2) não barrar quem é empurrado.
"""
import datetime as dt

from django.test import TestCase

from . import encaixe
from .encaixe import CardNoDev

SEG = dt.date(2026, 12, 14)  # segunda-feira


def card(id, ini, fim):
    return CardNoDev(id, f'c{id}', ini, fim)


class ContaTests(TestCase):  # TestCase: os feriados vêm do banco
    def test_deslocar_pula_fim_de_semana(self):
        self.assertEqual(encaixe.deslocar(dt.date(2026, 12, 18), 1), dt.date(2026, 12, 21))
        self.assertEqual(encaixe.deslocar(dt.date(2026, 12, 19), 0), dt.date(2026, 12, 21))

    def test_duracao_conta_so_dia_util_e_vale_pelo_menos_um(self):
        self.assertEqual(encaixe.duracao_em_dias_uteis(dt.date(2026, 12, 17), dt.date(2026, 12, 21)), 3)
        self.assertEqual(encaixe.duracao_em_dias_uteis(dt.date(2026, 12, 19), dt.date(2026, 12, 20)), 1)

    def test_agora_empurra_quem_nao_comecou_inteiro_e_quem_esta_em_curso_so_o_fim(self):
        cards = [card(1, dt.date(2026, 12, 11), dt.date(2026, 12, 15)),   # em curso
                 card(2, dt.date(2026, 12, 16), dt.date(2026, 12, 17)),   # futuro
                 card(3, dt.date(2026, 12, 1), dt.date(2026, 12, 4))]     # já terminou
        p = encaixe.proposta(cards, SEG, 2, True)
        self.assertEqual((p['inicio'], p['fim']), (SEG, dt.date(2026, 12, 15)))
        por_id = {e['id']: e for e in p['empurrados']}
        self.assertEqual(set(por_id), {1, 2})
        self.assertEqual(por_id[1]['inicio_depois'], dt.date(2026, 12, 11))
        self.assertEqual(por_id[1]['fim_depois'], dt.date(2026, 12, 17))
        self.assertEqual(por_id[2]['inicio_depois'], dt.date(2026, 12, 18))
        self.assertEqual(por_id[2]['fim_depois'], dt.date(2026, 12, 21))

    def test_agora_e_paralelo_aceitam_o_dia_escolhido_na_grade_e_dia_passado_vale_hoje(self):
        cards = [card(1, dt.date(2026, 12, 17), dt.date(2026, 12, 18))]
        dia = dt.date(2026, 12, 16)
        p = encaixe.proposta_do_modo(cards, 'paralelo', SEG, 2, dia)
        self.assertEqual((p['inicio'], p['empurrados']), (dia, []))
        p = encaixe.proposta_do_modo(cards, 'agora', SEG, 2, dia)
        self.assertEqual(p['inicio'], dia)
        self.assertEqual([e['id'] for e in p['empurrados']], [1])
        self.assertEqual(encaixe.proposta_do_modo(cards, 'paralelo', SEG, 2, dt.date(2026, 12, 1))['inicio'], SEG)
        self.assertEqual(encaixe.proposta_do_modo(cards, 'agora', SEG, 2)['inicio'], SEG)

    def test_paralelo_nao_empurra_ninguem(self):
        p = encaixe.proposta_do_modo([card(1, SEG, SEG)], 'paralelo', SEG, 3)
        self.assertEqual(p['empurrados'], [])
        self.assertEqual(p['inicio'], SEG)

    def test_fila_comeca_no_dia_util_depois_do_ultimo_card(self):
        p = encaixe.proposta_do_modo([card(1, SEG, dt.date(2026, 12, 18))], 'fila', SEG, 2)
        self.assertEqual(p['inicio'], dt.date(2026, 12, 21))
        self.assertEqual(p['fim'], dt.date(2026, 12, 22))
        self.assertEqual(p['empurrados'], [])

    def test_fila_de_dev_livre_comeca_hoje(self):
        self.assertEqual(encaixe.proposta_do_modo([], 'fila', SEG, 1)['inicio'], SEG)

    def test_sugestoes(self):
        devs = {
            1: [card(1, SEG, dt.date(2026, 12, 18)), card(2, SEG, dt.date(2026, 12, 18))],
            2: [card(3, SEG, dt.date(2026, 12, 22))],
            3: [],
        }
        s = encaixe.sugestoes(devs, SEG, 2)
        self.assertEqual(s['fica_livre_mais_cedo']['dev'], 3)   # livre hoje
        self.assertEqual(s['menor_impacto']['dev'], 3)          # ninguém para empurrar
        s2 = encaixe.sugestoes({1: devs[1], 2: devs[2]}, SEG, 2)
        self.assertEqual(s2['menor_impacto']['dev'], 2)         # empurra 1, e não 2
        self.assertEqual(s2['fica_livre_mais_cedo']['dev'], 1)  # a fila do 1 acaba antes do 2
        self.assertEqual(encaixe.sugestoes({}, SEG, 1),
                         {'fica_livre_mais_cedo': None, 'menor_impacto': None})

    def test_empate_nao_sugere_sempre_o_menor_id_e_sim_o_menos_carregado(self):
        # Os três "entregam" no mesmo dia (nenhum tem card datado à frente), mas o 1 tem 7 cards
        # abertos sem data e o 2 tem um vencido; o 3 só tem um card aberto.
        devs = {1: [], 2: [card(9, dt.date(2026, 12, 1), dt.date(2026, 12, 2))], 3: []}
        s = encaixe.sugestoes(devs, SEG, 2, abertos={1: 7, 2: 1, 3: 1})
        self.assertEqual(s['fica_livre_mais_cedo']['dev'], 3)
        self.assertEqual(s['menor_impacto']['dev'], 3)
        self.assertEqual([a['dev'] for a in s['fica_livre_mais_cedo']['alternativas']], [1, 2])  # vencido pesa mais que carga
        self.assertEqual(s['fica_livre_mais_cedo']['abertos'], 1)
        # sem a contagem total, só os datados valem e o desempate cai no id
        self.assertEqual(encaixe.sugestoes({1: [], 3: []}, SEG, 2)['fica_livre_mais_cedo']['dev'], 1)


from unittest import mock  # noqa: E402

from django.contrib.auth import get_user_model  # noqa: E402
from django.utils import timezone  # noqa: E402
from rest_framework.test import APITestCase  # noqa: E402

from apps.accounts.models import Cargo, SetorCatalogo  # noqa: E402
from apps.formularios import portal_catalogo as pc  # noqa: E402

from .models import Card, CardMudanca, Project, Sprint  # noqa: E402

COMPLETO = {
    'prioridade': 'urgente', 'area': 'painel', 'tipo': 'novo_painel',
    'solicitante_id': 'transformacao-digital', 'contato_id': 'c1',
}


class EncaixeApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        p = mock.patch.object(pc, 'contato_valido', side_effect=lambda i: (
            {'id': 'c1', 'nome': 'Mariana', 'setor': 'Fiscal'} if i == 'c1' else None))
        p.start()
        self.addCleanup(p.stop)
        self.setor = SetorCatalogo.objects.create(codename='enc_tec', nome='Tec ENC')
        self.admin = User.objects.create_superuser(
            username='enc_admin', email='enc@example.com', password='x' * 12)
        Cargo.objects.create(codename='enc_dev', nome='Dev ENC', permissoes_padrao=['view_content'])
        self.ana = User.objects.create_user(username='enc_ana', email='ana_enc@example.com',
                                            password='x' * 12, first_name='Ana', role='enc_dev',
                                            setor='enc_tec')
        self.beto = User.objects.create_user(username='enc_beto', email='beto_enc@example.com',
                                             password='x' * 12, first_name='Beto', role='enc_dev',
                                             setor='enc_tec')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='S ENC', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.proj = Project.objects.create(nome='Flow ENC', sprint=self.sprint, setor=self.setor)
        self.hoje = timezone.localdate()
        # Um card futuro da Ana, só com datas previstas: é o que o encaixe agora empurra.
        d = self.hoje + dt.timedelta(days=7)
        self.futuro = Card.objects.create(
            nome='Futuro', projeto=self.proj, responsavel=self.ana, status='a_desenvolver',
            data_inicio_prevista=d, data_fim_prevista=d + dt.timedelta(days=1))
        self.client.force_authenticate(self.admin)

    def _corpo(self, **extra):
        return {'nome': 'Encaixado', 'projeto': self.proj.pk, 'responsavel': self.ana.pk,
                'modo': 'agora', 'duracao': 2, **COMPLETO, **extra}

    def test_simular_nao_grava_nada(self):
        antes = (Card.objects.count(), CardMudanca.objects.count())
        r = self.client.post('/api/capacidade/encaixe/', self._corpo(), format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([e['id'] for e in r.data['empurrados']], [self.futuro.pk])
        self.assertIsNotNone(r.data['sugestoes']['menor_impacto'])
        self.assertEqual((Card.objects.count(), CardMudanca.objects.count()), antes)

    def test_modo_ou_dev_invalido_e_recusado(self):
        self.assertEqual(self.client.post('/api/capacidade/encaixe/', self._corpo(modo='x'),
                                          format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/capacidade/encaixe/',
                                          self._corpo(responsavel=self.admin.pk),
                                          format='json').status_code, 400)

    def test_encaixar_agora_cria_o_card_com_datas_reais_e_empurra_o_futuro_com_log(self):
        r = self.client.post('/api/cards/encaixar/', self._corpo(), format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['empurrados'], 1)
        novo = Card.objects.get(nome='Encaixado')
        self.assertEqual(novo.status, 'em_desenvolvimento')
        self.assertIsNotNone(novo.data_inicio)
        self.assertEqual(novo.responsavel_id, self.ana.pk)
        self.futuro.refresh_from_db()
        self.assertEqual(self.futuro.data_inicio_prevista, encaixe.deslocar(self.hoje + dt.timedelta(days=7), 2))
        # a trava de datas (RF2) não barrou o empurrão, e o log diz que foi encaixe
        linhas = CardMudanca.objects.filter(card_pk=self.futuro.pk, acao='encaixe')
        self.assertTrue(linhas.filter(campo='data_inicio_prevista', aprovado_por='Automático').exists())
        self.assertTrue(linhas.filter(campo='encaixe', valor_novo='empurrado').exists())
        self.assertTrue(CardMudanca.objects.filter(
            card_pk=novo.pk, campo='encaixe', valor_novo='criado').exists())

    def test_linha_do_tempo_do_card_empurrado_diz_as_datas_e_o_motivo(self):
        """O log de mudanças tem o motivo, mas quem abre o card lê a LINHA DO TEMPO (CardLog):
        ela mostrava a data nova sem dizer por que ela andou."""
        from .models import CardLog
        r = self.client.post('/api/cards/encaixar/', self._corpo(), format='json')
        self.assertEqual(r.status_code, 201, r.data)
        texto = '\n'.join(CardLog.objects.filter(card=self.futuro).values_list('descricao', flat=True))
        self.assertIn('Data Início Prevista', texto)
        self.assertIn('Data Fim Prevista', texto)
        self.assertIn('Motivo: Empurrado pelo encaixe do card "Encaixado"', texto)

    def test_paralelo_num_dia_futuro_da_grade_cria_a_desenvolver_com_datas_previstas(self):
        dia = encaixe.primeiro_util(self.hoje + dt.timedelta(days=3))
        r = self.client.post('/api/cards/encaixar/', self._corpo(modo='paralelo', inicio=str(dia)), format='json')
        self.assertEqual(r.status_code, 201, r.data)
        novo = Card.objects.get(nome='Encaixado')
        self.assertEqual(novo.status, 'a_desenvolver')
        self.assertEqual(novo.data_inicio_prevista, dia)
        self.assertIsNone(novo.data_inicio)
        self.assertEqual(r.data['empurrados'], 0)

    def test_na_fila_cria_a_desenvolver_com_datas_previstas_e_nao_empurra(self):
        r = self.client.post('/api/cards/encaixar/', self._corpo(modo='fila'), format='json')
        self.assertEqual(r.status_code, 201, r.data)
        novo = Card.objects.get(nome='Encaixado')
        self.assertEqual(novo.status, 'a_desenvolver')
        self.assertIsNone(novo.data_inicio)
        self.assertGreater(novo.data_inicio_prevista, self.futuro.data_fim_prevista)
        self.assertEqual(r.data['empurrados'], 0)

    def test_o_corpo_nao_escolhe_as_datas(self):
        r = self.client.post('/api/cards/encaixar/', self._corpo(
            modo='paralelo', data_inicio_prevista='2030-01-01', status='finalizado'), format='json')
        self.assertEqual(r.status_code, 201, r.data)
        novo = Card.objects.get(nome='Encaixado')
        self.assertEqual(novo.status, 'em_desenvolvimento')
        self.assertIsNone(novo.data_inicio_prevista)

    def test_dados_do_card_invalidos_nao_empurram_nada(self):
        # Sem Área o serializer recusa, e nada pode ter sido empurrado antes disso.
        corpo = self._corpo(area='')
        corpo['solicitante_id'] = ''
        r = self.client.post('/api/cards/encaixar/', corpo, format='json')
        self.assertEqual(r.status_code, 400)
        self.futuro.refresh_from_db()
        self.assertEqual(self.futuro.data_inicio_prevista, self.hoje + dt.timedelta(days=7))
        self.assertFalse(Card.objects.filter(nome='Encaixado').exists())

    # A duração sai das datas: de hoje até a data de fim escolhida, em dias úteis.
    def test_duracao_vem_da_data_de_fim(self):
        fim = encaixe.deslocar(self.hoje, 4)  # 5 dias úteis contando hoje
        corpo = self._corpo(modo='paralelo', data_fim=fim.isoformat())
        corpo.pop('duracao')
        r = self.client.post('/api/capacidade/encaixe/', corpo, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['duracao'], 5)

    def test_data_de_fim_antes_de_hoje_e_recusada(self):
        corpo = self._corpo(data_fim=(self.hoje - dt.timedelta(days=1)).isoformat())
        corpo.pop('duracao')
        self.assertEqual(self.client.post('/api/capacidade/encaixe/', corpo, format='json').status_code, 400)


    def test_empurrar_card_de_projeto_so_de_leitura_e_barrado_e_desfaz_tudo(self):
        from rest_framework.exceptions import PermissionDenied
        with mock.patch('apps.projects.views.checar_escrita_no_pai',
                        side_effect=[None, PermissionDenied('só leitura')]):
            r = self.client.post('/api/cards/encaixar/', self._corpo(), format='json')
        self.assertEqual(r.status_code, 403, r.data)
        self.assertFalse(Card.objects.filter(nome='Encaixado').exists())
        self.futuro.refresh_from_db()
        self.assertEqual(self.futuro.data_inicio_prevista, self.hoje + dt.timedelta(days=7))
