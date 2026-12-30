"""Transformação Digital: tempos por etapa, revisões do ganho, lembretes e a tela de cards.

Os prazos são testados no dia que ainda não vale e no primeiro que vale: "mais de 7"
e "7 ou mais" diferem só ali.
"""
import datetime as dt
from unittest import mock

from django.test import SimpleTestCase
from django.utils import timezone

from apps.projects.models import Card, Notification, Project

from . import etapas as e, lembretes, regras, servicos, tabela
from .campos import INICIATIVA
from .models import Iniciativa, Lembrete, Pendencia
from .tests import BaseTD


class Percurso(BaseTD):

    def setUp(self):
        super().setUp()
        self.preparar()

    def test_criar_e_mover_deixam_uma_permanencia_aberta_so(self):
        ini = servicos.criar({'nome': 'Nova'}, {}, self.admin)
        self.assertEqual([(p.etapa, p.ate) for p in ini.percurso.all()], [(e.ENTRADA, None)])
        ini = servicos.mudar_etapa(ini, e.TRIAGEM, self.admin, 'x')
        ini = servicos.mudar_etapa(ini, e.ENTRADA, self.admin, 'x')
        linhas = list(ini.percurso.all())
        self.assertEqual([p.etapa for p in linhas], [e.ENTRADA, e.TRIAGEM, e.ENTRADA])
        self.assertEqual([p.ate for p in linhas], [linhas[1].desde, linhas[2].desde, None])
        self.assertEqual(linhas[-1].desde, ini.etapa_desde)

    def test_movimento_recusado_nao_mexe_no_percurso(self):
        ini = servicos.criar({'nome': 'Nova'}, {}, self.admin)
        self.assertEqual(self.mover(ini, e.FILA).status_code, 409)
        self.assertEqual(ini.percurso.count(), 1)

    def test_a_api_entrega_percurso_revisao_e_prazos(self):
        ini = servicos.criar({'nome': 'Nova'}, {}, self.admin)
        r = self.client.get('/api/td/iniciativas/')
        dado = next(x for x in r.data if x['id'] == ini.pk)
        self.assertEqual([p['etapa'] for p in dado['percurso']], [e.ENTRADA])
        self.assertIsNone(dado['revisao'])
        self.assertEqual(self.client.get('/api/td/configuracao/').data['prazos'], regras.PRAZOS)


class Revisao(SimpleTestCase):

    def test_cada_prazo_no_dia_certo(self):
        hoje = dt.date(2026, 12, 30)

        def em(dias, status=e.IMPLANTADO, medidas=None):
            r = regras.revisao(Iniciativa(
                card=Card(status=status), data_implantacao=hoje - dt.timedelta(days=dias),
                horas_medidas=medidas), hoje)
            return r and r['situacao']
        self.assertEqual([em(d) for d in (0, 30, 31, 90, 91)],
                         ['no_prazo', 'no_prazo', 'revisao_30', 'revisao_30', 'revisao_90'])
        self.assertEqual(em(200, medidas=0), 'feita')
        self.assertEqual(em(200, status=e.VALOR), 'feita')
        self.assertIsNone(em(200, status=e.HOMOLOGACAO))


class Lembretes(BaseTD):

    def setUp(self):
        super().setUp()
        self.preparar()
        Project.objects.filter(pk=self.projeto.pk).update(dono=self.leitor)
        self.hoje = timezone.localdate()
        Notification.objects.all().delete()

    def ha(self, dias):
        return self.hoje - dt.timedelta(days=dias)

    def enviar(self, hoje=None):
        """Títulos que saíram AGORA, e sempre para o dono do projeto."""
        Notification.objects.all().delete()
        n = lembretes.enviar(hoje)
        saidas = list(Notification.objects.values_list('usuario_id', 'titulo'))
        self.assertEqual(len(saidas), n)
        self.assertEqual({u for u, _t in saidas} - {self.leitor.pk}, set())
        return sorted(t for _u, t in saidas)

    def test_pendencia_bloqueante_depois_de_sete_dias_uma_vez(self):
        ini = self.iniciativa(e.VALIDACAO)
        p = Pendencia.objects.create(iniciativa=ini, numero=1, descricao='x', de_quem='TI',
                                     bloqueia=True, aberta_em=self.ha(7))
        Pendencia.objects.create(iniciativa=ini, numero=2, descricao='y', de_quem='TI',
                                 bloqueia=False, aberta_em=self.ha(90))
        self.assertEqual(self.enviar(), [])
        amanha = self.hoje + dt.timedelta(days=1)
        self.assertEqual(self.enviar(amanha), ['Pendência bloqueante sem resposta'])
        self.assertEqual(self.enviar(amanha), [])
        Pendencia.objects.filter(pk=p.pk).update(resolvida_em=timezone.now())
        Lembrete.objects.all().delete()
        self.assertEqual(self.enviar(amanha), [])

    def test_parado_ha_mais_de_catorze_dias_e_de_novo_na_etapa_seguinte(self):
        ini = self.iniciativa(e.TRIAGEM)
        Iniciativa.objects.filter(pk=ini.pk).update(etapa_desde=timezone.now() - dt.timedelta(days=14))
        self.assertEqual(self.enviar(), [])
        Iniciativa.objects.filter(pk=ini.pk).update(etapa_desde=timezone.now() - dt.timedelta(days=15))
        self.assertEqual(self.enviar(), ['Card parado na mesma etapa'])
        self.assertEqual(self.enviar(), [])
        Iniciativa.objects.filter(pk=ini.pk).update(etapa_desde=timezone.now() - dt.timedelta(days=16))
        self.assertEqual(self.enviar(), ['Card parado na mesma etapa'])

    def test_revisao_de_30_e_depois_a_de_90(self):
        ini = self.iniciativa(e.IMPLANTADO, data_implantacao=self.ha(29))
        Iniciativa.objects.filter(pk=ini.pk).update(etapa_desde=timezone.now() - dt.timedelta(days=60))
        self.assertEqual(self.enviar(), [])
        self.assertEqual(self.enviar(self.hoje + dt.timedelta(days=1)), ['Revisão de 30 dias do ganho'])
        self.assertEqual(self.enviar(self.hoje + dt.timedelta(days=61)), ['Revisão de 90 dias do ganho'])
        self.assertEqual(self.enviar(self.hoje + dt.timedelta(days=62)), [])

    def test_card_que_ja_chega_com_90_dias_recebe_um_aviso_so(self):
        self.iniciativa(e.IMPLANTADO, data_implantacao=self.ha(120))
        self.assertEqual(self.enviar(), ['Revisão de 90 dias do ganho'])

    def test_encerrado_e_medido_nao_recebem_nada(self):
        antigo = timezone.now() - dt.timedelta(days=200)
        for etapa, extra in ((e.VALOR, {}), (e.INVIABILIZADO, {}), (e.IMPLANTADO, {'horas_medidas': 0})):
            ini = self.iniciativa(etapa, data_implantacao=self.ha(200), **extra)
            Iniciativa.objects.filter(pk=ini.pk).update(etapa_desde=antigo)
        self.assertEqual(self.enviar(), [])

    def test_um_card_com_defeito_nao_cala_os_outros(self):
        ruim, bom = (self.iniciativa(e.IMPLANTADO, data_implantacao=self.ha(40)) for _ in range(2))
        original = lembretes.do_card

        def do_card(ini, hoje):
            if ini.pk == ruim.pk:
                raise RuntimeError('defeito')
            return original(ini, hoje)
        with self.assertLogs('apps.transformacao.lembretes', 'ERROR'), \
                mock.patch.object(lembretes, 'do_card', do_card):
            self.assertEqual(self.enviar(), ['Revisão de 30 dias do ganho'])
        self.assertEqual(Lembrete.objects.get().iniciativa_id, bom.pk)


class TelaDeCards(BaseTD):

    def ids(self, filtro):
        r = self.client.get(f'/api/cards/tabela/?{filtro}')
        self.assertEqual(r.status_code, 200, filtro)
        return [x['id'] for x in r.data['results']]

    def test_todo_campo_da_iniciativa_tem_filtro_e_coluna(self):
        filtrados = {*tabela.IGUAIS, *tabela.IDS, *tabela.CONTEM, *tabela.LISTAS, *tabela.SIM_OU_NAO,
                     *tabela.MINIMOS, *tabela.PERIODOS, *tabela.TEXTOS, *tabela.TEXTOS_EM_LISTA}
        self.assertEqual(set(INICIATIVA) - filtrados, set())
        self.assertEqual(set(INICIATIVA) - set(tabela.COLUNAS), set())

    def test_cada_filtro_acha_o_card_certo_e_so_ele(self):
        self.preparar()
        certo = self.iniciativa(
            natureza='ia', unidade='', dados_sensiveis='nao', base_estimativa='medido', esforco='G',
            confianca='0.8', sistema_recebe='SCI', dono_processo='Dona Processo', tipos_retorno=['receita'],
            sistemas_envolvidos=['Omie'], aceite_dono=True, horas_mes=40, nota_valor=4,
            data_implantacao=dt.date(2026, 12, 10), proximo_passo='Falar com a área',
            pontos_focais=['João'], responsavel_tecnico=self.leitor, projeto_destino=self.dev)
        self.iniciativa(natureza='integracao', horas_mes=39, nota_valor=3,
                        data_implantacao=dt.date(2026, 12, 9))
        for filtro in ('td_natureza=ia', 'td_dados_sensiveis=nao', 'td_base_estimativa=medido', 'td_esforco=G',
                       'td_confianca=0.8', 'td_sistema_recebe=SCI', 'td_dono_processo=processo',
                       'td_tipos_retorno=receita', 'td_sistemas_envolvidos=Omie', 'td_aceite_dono=sim',
                       'td_horas_mes_min=40', 'td_nota_valor_min=4', 'td_data_implantacao_de=2026-12-10',
                       'td_texto=falar com', 'td_texto=João',
                       f'td_responsavel_tecnico={self.leitor.pk}', f'td_projeto_destino={self.dev.pk}',
                       'td_natureza=ia&td_horas_mes_min=1'):
            self.assertEqual(self.ids(filtro), [certo.pk], filtro)
        self.assertEqual(self.ids('td_natureza=ia&td_nota_valor_min=5'), [])

    def test_valor_invalido_e_ignorado_e_nao_derruba(self):
        self.preparar()
        self.iniciativa()
        for filtro in ('td_horas_mes_min=NaN', 'td_horas_mes_min=Infinity', 'td_horas_mes_min=abc',
                       'td_data_implantacao_de=ontem', 'td_responsavel_tecnico=x', 'td_aceite_dono=talvez'):
            self.assertEqual(len(self.ids(filtro)), 1, filtro)

    def test_toda_ordenacao_responde(self):
        self.preparar()
        self.iniciativa()
        for chave in tabela.ORDENAVEIS_TD:
            for sinal in ('', '-'):
                self.assertEqual(len(self.ids(f'ordem={sinal}{chave}')), 1, chave)
