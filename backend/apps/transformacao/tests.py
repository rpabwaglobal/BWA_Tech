"""Transformação Digital, Fase 1: critérios de aceite do PRD e as travas.

CA-01, 02, 03, 04, 05, 10, 12 e 13 têm um teste com o número no nome. Os demais
guardam o que é fácil de quebrar sem perceber: a API comum escrevendo na TD, o
motor de feedback confundindo as duas sprints sistêmicas e um campo novo que
ninguém pôs na timeline.
"""
import datetime as dt
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.db import IntegrityError, transaction
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Cargo, SetorCatalogo
from apps.feedbacks.estrutura import garantir_estrutura_monitoramento
from apps.projects._apoio_campos_novos import CAMPOS_NOVOS_DO_CARD, simular_portal_de_contatos
from apps.projects.models import (
    Card, CardLog, CardMudanca, KanbanStage, Notification, Project, ProjectKanbanStageConfig,
    ProjetoSprint, Sprint,
)

from . import etapas as e, passagem, regras, servicos
from .campos import CARD, FORA_DA_TIMELINE, INICIATIVA
from .estrutura import garantir_estrutura
from .models import ConfiguracaoTD, Iniciativa, ItemChecklist, RespostaChecklist, VinculoCard
from .serializers import CAMPOS_DA_INICIATIVA

User = get_user_model()
HOJE = dt.date(2026, 12, 30)

# O que cada etapa exige, preenchido. (campos do card, campos da iniciativa)
PRONTO = {
    e.ENTRADA: (dict(solicitante_id='s', solicitante_nome='Fiscal', contato_id='c',
                     contato_nome='Fulano', descricao='Pedido'),
                dict(tipos_retorno=['economia_horas'])),
    e.TRIAGEM: (dict(prioridade='demais_pedidos'),
                dict(dono_processo='Dona', natureza='integracao', nota_valor=4, nota_urgencia=3,
                     nota_risco=3, esforco='M', confianca='0.5')),
    e.DESCOBERTA: ({}, dict(versao_ddo='v1', pontos_focais=['Fulano'], sistemas_envolvidos=['SCI'],
                            dados_sensiveis='nao', volume='300 empresas')),
    e.VALIDACAO: ({}, dict(horas_mes=40, base_estimativa='informado', sistema_recebe='SCI',
                           riscos='r', fora_escopo='f')),
    e.ESPECIFICACAO: (dict(area='sistema', tipo='feature', prazo_solicitante=HOJE),
                      dict(link_prd='https://exemplo.com/prd')),
    e.HOMOLOGACAO: ({}, dict(aceite_dono=True, data_implantacao=HOJE)),
    e.IMPLANTADO: ({}, dict(horas_medidas=30)),
}


class BaseTD(APITestCase):

    def setUp(self):
        simular_portal_de_contatos(self)
        self.setor = SetorCatalogo.objects.create(codename='setor_td', nome='Setor TD')
        self.admin = self._usuario('admin_td', role='admin', is_superuser=True, is_staff=True)
        Cargo.objects.create(codename='td_leitor', nome='Leitor TD', permissoes_padrao=['view_content'])
        self.leitor = self._usuario('leitor_td', role='td_leitor')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='Sprint comum', data_inicio=agora - dt.timedelta(days=1),
            fechamento_em=agora + dt.timedelta(days=7), duracao_dias=8,
            supervisor=self.admin, setor=self.setor)
        self.dev = Project.objects.create(nome='Projeto dos devs', sprint=self.sprint, setor=self.setor)

    def _usuario(self, nome, **extra):
        return User.objects.create_user(
            username=nome, email=f'{nome}@example.com', password='x' * 12, **extra)

    def preparar(self):
        self.projeto = garantir_estrutura(setor=self.setor, supervisor=self.admin)
        ConfiguracaoTD.objects.update(
            contato_id='contato-de-teste', contato_nome='Líder TD', contato_setor='TD')
        self.fila = Project.objects.create(
            nome='Sugestões', sprint=self.sprint, setor=self.setor, is_system=True)
        self.client.force_authenticate(self.admin)

    def iniciativa(self, etapa=e.ENTRADA, prontas=(), **extra):
        """Card da TD em `etapa`, com o que as etapas `prontas` exigem."""
        do_card = dict(nome='Iniciativa', descricao='', area='', tipo='', prioridade='')
        da_ini = {}
        for p in prontas:
            do_card.update(PRONTO.get(p, ({}, {}))[0])
            da_ini.update(PRONTO.get(p, ({}, {}))[1])
        da_ini.update(extra)
        card = Card.objects.create(projeto=self.projeto, status=etapa, criado_por=self.admin,
                                   responsavel=self.admin, **do_card)
        ini = Iniciativa.objects.create(card=card, **da_ini)
        if e.ESPECIFICACAO in prontas:
            Iniciativa.objects.filter(pk=ini.pk).update(projeto_destino=self.dev)
            for item in ItemChecklist.objects.all():
                RespostaChecklist.objects.create(iniciativa=ini, item=item, situacao='feito')
        return servicos.consulta().get(pk=ini.pk)

    def url(self, ini, acao=''):
        return f'/api/td/iniciativas/{ini.pk}/' + (f'{acao}/' if acao else '')

    def mover(self, ini, destino, **corpo):
        return self.client.post(self.url(ini, 'mover'), {'destino': destino, **corpo}, format='json')

    def etapa(self, ini):
        return Card.objects.get(pk=ini.pk).status

    def faltas(self, resposta):
        self.assertEqual(resposta.status_code, 409, resposta.data)
        return [x['campo'] for x in resposta.data['avaliacao']['exigencias'] if not x['ok']]


class CriteriosDeAceite(BaseTD):

    def setUp(self):
        super().setUp()
        self.preparar()

    def test_ca01_pular_triagem_lista_o_que_falta_e_nao_move(self):
        ini = self.iniciativa(prontas=[e.ENTRADA])
        r = self.mover(ini, e.FILA)
        self.assertEqual(self.faltas(r), ['dono_processo', 'natureza', 'pontuacao', 'prioridade'])
        self.assertEqual(self.etapa(ini), e.ENTRADA)

    def test_ca02_pontuacao_sugere_prioridade_e_libera_a_fila(self):
        ini = self.iniciativa(e.TRIAGEM, prontas=[e.ENTRADA])
        r = self.client.patch(self.url(ini), {
            'dono_processo': 'Dona', 'natureza': 'integracao', 'nota_valor': 4,
            'nota_urgencia': 3, 'nota_risco': 3, 'esforco': 'M', 'confianca': '0.5'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data['pontuacao'], 2.5)
        self.assertEqual(r.data['prioridade'], 'melhoria_com_ganho')
        self.assertTrue(r.data['para_a_fila']['liberado'])

    def test_ca03_descoberta_cheia_segura_a_fila(self):
        for _ in range(5):
            self.iniciativa(e.DESCOBERTA)
        ini = self.iniciativa(e.FILA)
        r = self.mover(ini, e.DESCOBERTA)
        self.assertEqual(len(self.faltas(r)), 1)
        self.assertIn('Vaga', r.data['avaliacao']['exigencias'][0]['rotulo'])
        self.assertEqual(self.etapa(ini), e.FILA)
        self.client.patch('/api/td/configuracao/', {'limite_descoberta': 6}, format='json')
        self.assertEqual(self.mover(ini, e.DESCOBERTA).status_code, 200)

    def test_ca04_bloqueado_nao_avanca_mas_volta_e_inviabiliza(self):
        ini = self.iniciativa(e.DESCOBERTA, prontas=[e.DESCOBERTA])
        r = self.client.post(self.url(ini, 'bloqueio'), {'motivo': 'Sem acesso'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.post(self.url(ini, 'bloqueio'),
                             {'motivo': 'Sem acesso', 'de_quem': 'Fornecedor'}, format='json')
        self.assertEqual((r.data['etapa'], r.data['bloqueio']['dias']), (e.DESCOBERTA, 0))
        self.assertEqual(self.faltas(self.mover(ini, e.VALIDACAO)), ['bloqueio'])
        self.assertEqual(self.mover(ini, e.FILA).status_code, 200)
        self.assertEqual(self.mover(ini, e.INVIABILIZADO, motivo='sem_dono').status_code, 200)

    def test_ca05_item_parcial_recusa_a_passagem(self):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=[e.TRIAGEM, e.ESPECIFICACAO])
        item = ItemChecklist.objects.first()
        self.client.post(self.url(ini, 'checklist'), {'item': item.pk, 'situacao': 'parcial'}, format='json')
        self.assertEqual(self.faltas(self.mover(ini, e.PASSAGEM, confirmado=True)), ['checklist'])

    def test_ca10_do_aceite_ao_valor_confirmado_com_desvio(self):
        ini = self.iniciativa(e.HOMOLOGACAO, horas_mes=40)
        self.assertEqual(self.faltas(self.mover(ini, e.IMPLANTADO)), ['aceite_dono', 'data_implantacao'])
        self.client.patch(self.url(ini), {'aceite_dono': True, 'data_implantacao': '2026-12-30'}, format='json')
        self.assertEqual(self.mover(ini, e.IMPLANTADO).status_code, 200)
        self.assertEqual(self.faltas(self.mover(ini, e.VALOR)), ['horas_medidas'])
        r = self.client.patch(self.url(ini), {'horas_medidas': 30}, format='json')
        self.assertEqual(r.data['desvio_percentual'], -25)
        self.assertEqual(self.mover(ini, e.VALOR).data['etapa'], e.VALOR)

    def test_ca12_nova_demanda_exige_os_campos_e_avisa_o_lider(self):
        lider = self._usuario('lider_td')
        Project.objects.filter(pk=self.projeto.pk).update(dono=lider)
        corpo = {'nome': 'Pedido', 'descricao': 'x', 'contato_id': 'contato-de-teste',
                 'tipos_retorno': ['economia_horas']}
        r = self.client.post('/api/td/iniciativas/', corpo, format='json')
        self.assertEqual((r.status_code, list(r.data)), (400, ['solicitante_id']))
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post('/api/td/iniciativas/',
                                 {**corpo, 'solicitante_id': 'transformacao-digital'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['etapa'], r.data['solicitante_nome'], r.data['contato_nome']),
                         (e.ENTRADA, 'Transformação Digital', 'Contato de Teste'))
        # Nada que ninguém escolheu pode contar como preenchido.
        self.assertEqual((r.data['area'], r.data['tipo'], r.data['prioridade']), ('', '', ''))
        self.assertEqual(list(Notification.objects.filter(card_id=r.data['id'])
                              .values_list('usuario_id', flat=True)), [lider.pk])
        self.assertEqual(CardLog.objects.filter(card_id=r.data['id']).count(), 1)

    def test_ca13_desconsiderado_so_com_justificativa(self):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=[e.TRIAGEM, e.ESPECIFICACAO])
        item = ItemChecklist.objects.first()
        RespostaChecklist.objects.filter(iniciativa=ini, item=item).delete()
        corpo = {'item': item.pk, 'situacao': 'desconsiderado'}
        r = self.client.post(self.url(ini, 'checklist'), corpo, format='json')
        self.assertEqual((r.status_code, list(r.data)), (400, ['justificativa']))
        r = self.client.post(self.url(ini, 'checklist'), {**corpo, 'justificativa': 'Não cabe'}, format='json')
        self.assertEqual(r.data['prontidao'], {'atendidos': 10, 'total': 10, 'desconsiderados': 1})
        self.assertIn('Não cabe', CardLog.objects.filter(card_id=ini.pk).latest('id').descricao)
        r = self.mover(ini, e.PASSAGEM)
        self.assertTrue(r.data['confirmar']['liberado'])
        self.assertEqual(self.etapa(ini), e.ESPECIFICACAO)  # ainda não confirmou
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).data['etapa'], e.PASSAGEM)


class Movimentos(BaseTD):

    def setUp(self):
        super().setUp()
        self.preparar()

    def test_pendencia_bloqueante_so_trava_a_especificacao(self):
        ini = self.iniciativa(e.VALIDACAO, prontas=list(PRONTO))
        r = self.client.post(self.url(ini, 'pendencias'), {
            'descricao': 'Falta acesso', 'de_quem': 'TI', 'bloqueia': True}, format='json')
        self.assertEqual(r.data['pendencias'][0]['codigo'], 'P-01')
        self.assertEqual(self.mover(ini, e.ESPECIFICACAO).status_code, 200)
        self.assertEqual(self.faltas(self.mover(ini, e.PASSAGEM, confirmado=True)), ['pendencias'])
        p = r.data['pendencias'][0]['id']
        self.client.patch(self.url(ini, f'pendencias/{p}'), {'resolvida': True}, format='json')
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).status_code, 200)

    def test_ninguem_pula_o_desenvolvimento(self):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=list(PRONTO))
        for destino in (e.DESENVOLVIMENTO, e.HOMOLOGACAO, e.IMPLANTADO, e.VALOR):
            r = self.mover(ini, destino, confirmado=True)
            self.assertEqual((r.status_code, r.data['avaliacao']['tipo']), (409, 'recusado'), destino)

    def test_etapa_automatica_nao_anda_a_mao(self):
        for etapa, destino in ((e.PASSAGEM, e.DESENVOLVIMENTO), (e.DESENVOLVIMENTO, e.HOMOLOGACAO)):
            ini = self.iniciativa(etapa)
            r = self.mover(ini, destino, confirmado=True)
            self.assertEqual((r.status_code, r.data['avaliacao']['tipo']), (409, 'recusado'))
            self.assertEqual(self.mover(ini, e.ESPECIFICACAO).status_code, 200)

    def test_nao_volta_para_etapa_automatica_que_ja_se_cumpriu(self):
        ini = self.iniciativa(e.HOMOLOGACAO)
        VinculoCard.objects.create(iniciativa=ini, card=Card.objects.create(
            nome='D', projeto=self.dev, status='finalizado', criado_por=self.admin))
        for destino in (e.PASSAGEM, e.DESENVOLVIMENTO):
            self.assertEqual(self.mover(ini, destino).status_code, 409, destino)
        self.assertEqual(self.mover(ini, e.ESPECIFICACAO).status_code, 200)

    def test_inviabilizar_exige_motivo_trava_a_edicao_e_reabre_na_entrada(self):
        ini = self.iniciativa(e.VALIDACAO)
        self.assertEqual(self.mover(ini, e.INVIABILIZADO).status_code, 400)
        r = self.mover(ini, e.INVIABILIZADO, motivo='sem_retorno')
        self.assertEqual(r.data['inviabilizacao']['motivo_nome'], 'Sem retorno suficiente')
        self.assertEqual(self.client.patch(self.url(ini), {'nome': 'X'}, format='json').status_code, 400)
        self.assertEqual(self.mover(ini, e.VALIDACAO).status_code, 409)
        self.assertIsNone(self.mover(ini, e.ENTRADA).data['inviabilizacao'])

    def test_cada_movimento_deixa_uma_linha_com_autor(self):
        ini = self.iniciativa(e.VALIDACAO)
        self.mover(ini, e.TRIAGEM)
        log = CardLog.objects.get(card_id=ini.pk, tipo_evento='movimentado')
        self.assertEqual(log.descricao, 'Status alterado de "Em Validação" para "Triagem"')
        self.assertEqual(log.usuario, self.admin)
        mudanca = CardMudanca.objects.filter(card_pk=ini.pk, campo='status').first()
        self.assertEqual((mudanca.valor_anterior, mudanca.valor_novo), ('Em Validação', 'Triagem'))

    def test_prioridade_trocada_a_mao_nao_volta_a_ser_sugerida(self):
        ini = self.iniciativa(e.TRIAGEM, prontas=[e.TRIAGEM], prioridade_automatica=True)
        r = self.client.patch(self.url(ini), {'nota_urgencia': 5}, format='json')
        self.assertEqual(r.data['prioridade'], 'urgente')
        self.client.patch(self.url(ini), {'prioridade': 'prioridade_bwa'}, format='json')
        r = self.client.patch(self.url(ini), {'nota_urgencia': 1}, format='json')
        self.assertEqual(r.data['prioridade'], 'prioridade_bwa')

    def test_uma_edicao_e_uma_linha_so_na_timeline(self):
        ini = self.iniciativa()
        self.client.patch(self.url(ini), {'nome': 'Novo', 'volume': '10'}, format='json')
        log = CardLog.objects.get(card_id=ini.pk, tipo_evento__in=['atualizado', 'alteracao'])
        self.assertEqual(log.descricao, 'Nome: Iniciativa → Novo\nVolume afetado: (vazio) → 10')

    def test_links_do_card_se_editam_entram_na_timeline_e_vao_para_os_devs(self):
        ini = self.iniciativa(e.ESPECIFICACAO)
        rota = f'/api/td/iniciativas/{ini.pk}/'
        links = [{'url': 'https://exemplo.com/fluxo', 'label': 'Fluxo'}]
        r = self.client.patch(rota, {'links': links}, format='json')
        self.assertEqual((r.status_code, r.data['links']), (200, links))
        self.assertIn('Links: (vazio) → Fluxo (https://exemplo.com/fluxo)',
                      CardLog.objects.filter(card=ini.card).latest('id').descricao)
        for ruim in ('javascript:alert(1)', 'ftp://exemplo.com/a', 'sem esquema'):
            r = self.client.patch(rota, {'links': [{'url': ruim}]}, format='json')
            self.assertEqual(r.status_code, 400, ruim)
        ini = servicos.consulta().get(pk=ini.pk)
        dados = passagem.dados_para_os_devs(ini, [], ConfiguracaoTD.carregar())
        self.assertIn({'rotulo': 'Fluxo', 'valor': 'Abrir', 'url': links[0]['url']}, dados)

    def test_medir_zero_horas_vale_como_medido(self):
        ini = self.iniciativa(e.IMPLANTADO, horas_medidas=0)
        self.assertEqual(self.mover(ini, e.VALOR).status_code, 200)

    def test_banco_recusa_bloqueio_sem_motivo(self):
        ini = self.iniciativa()
        with self.assertRaises(IntegrityError), transaction.atomic():
            Iniciativa.objects.filter(pk=ini.pk).update(bloqueado=True)


class Permissao(BaseTD):

    def setUp(self):
        super().setUp()
        self.preparar()

    def test_sem_a_permissao_le_e_nao_escreve_em_rota_nenhuma(self):
        ini = self.iniciativa()
        item = ItemChecklist.objects.first()
        self.client.force_authenticate(self.leitor)
        self.assertEqual(self.client.get('/api/td/iniciativas/').status_code, 200)
        self.assertFalse(self.client.get('/api/td/configuracao/').data['pode_editar'])
        i = f'/api/td/iniciativas/{ini.pk}/'
        for metodo, url in [
                ('post', '/api/td/iniciativas/'), ('patch', i), ('post', i + 'mover/'),
                ('post', i + 'bloqueio/'), ('delete', i + 'bloqueio/'), ('post', i + 'pendencias/'),
                ('patch', i + 'pendencias/1/'), ('post', i + 'checklist/'),
                ('post', i + 'vinculos/'), ('post', i + 'correcao/'), ('delete', i + 'vinculos/1/'),
                ('patch', '/api/td/configuracao/'), ('post', '/api/td/checklist-itens/'),
                ('patch', f'/api/td/checklist-itens/{item.pk}/')]:
            r = getattr(self.client, metodo)(url, {}, format='json')
            self.assertEqual(r.status_code, 403, f'{metodo} {url}')

    def test_a_api_comum_nao_escreve_em_card_da_td_nem_com_admin(self):
        ini = self.iniciativa()
        comum = Card.objects.create(nome='Comum', projeto=self.dev, criado_por=self.admin)
        casos = [
            ('patch', f'/api/cards/{ini.pk}/', {'status': 'finalizado'}),
            ('delete', f'/api/cards/{ini.pk}/', {}),
            ('patch', f'/api/cards/{comum.pk}/', {'projeto': self.projeto.pk}),
            ('post', '/api/cards/', {'nome': 'X', 'projeto': self.projeto.pk, **CAMPOS_NOVOS_DO_CARD}),
            ('patch', f'/api/projects/{self.projeto.pk}/', {'sprint': self.sprint.pk}),
            ('post', f'/api/projects/{self.projeto.pk}/kanban-config/add/', {'label': 'Nova'}),
            ('post', f'/api/projects/{self.projeto.pk}/kanban-config/remove/', {'stage_key': e.FILA}),
            ('post', f'/api/projects/{self.projeto.pk}/kanban-config/reorder/', {'stage_keys_order': []}),
            ('post', f'/api/projects/{self.projeto.pk}/kanban-config/move-cards/',
             {'from_stage_key': e.ENTRADA, 'to_stage_key': e.FILA}),
        ]
        for metodo, url, corpo in casos:
            r = getattr(self.client, metodo)(url, corpo, format='json')
            self.assertEqual(r.status_code, 403, f'{metodo} {url}: {getattr(r, "data", "")}')
        self.assertEqual(self.etapa(ini), e.ENTRADA)
        self.assertEqual(self.client.get(f'/api/cards/{ini.pk}/').status_code, 200)


class ForaDoCicloDeSprints(BaseTD):

    def test_estrutura_e_idempotente_e_nao_se_mistura_com_o_feedback(self):
        self.preparar()
        self.assertEqual(garantir_estrutura().pk, self.projeto.pk)
        feedback = garantir_estrutura_monitoramento(self.admin)
        self.assertNotEqual(feedback.pk, self.projeto.pk)
        # A segunda chamada é a que achava duas sprints sistêmicas.
        self.assertEqual(garantir_estrutura_monitoramento(self.admin).pk, feedback.pk)
        self.assertEqual(self.projeto.kanban_stage_configs.count(), 12)
        self.assertEqual(ItemChecklist.objects.count(), 10)

    def test_a_td_nao_aparece_dentro_de_sprint_nenhuma(self):
        self.preparar()
        self.iniciativa()
        r = self.client.get(f'/api/sprints/{self.sprint.pk}/bundle/')
        self.assertEqual(r.status_code, 200)
        self.assertNotIn(self.projeto.pk, [p['id'] for p in r.data['projects']])

    def test_filtros_e_colunas_da_tela_de_cards(self):
        self.preparar()
        ini = self.iniciativa(prontas=[e.TRIAGEM], tipos_retorno=['economia_horas'])
        Card.objects.create(nome='Comum', projeto=self.dev, criado_por=self.admin)
        for filtro in ('td_natureza=integracao', 'td_tipos_retorno=economia_horas',
                       'td_bloqueado=nao', 'td_dono_processo=don'):
            linhas = self.client.get(f'/api/cards/tabela/?{filtro}').data['results']
            self.assertEqual([x['id'] for x in linhas], [ini.pk], filtro)
        self.assertEqual((linhas[0]['td']['natureza'], linhas[0]['td']['pontuacao'],
                          linhas[0]['status_display']), ('Integração', '2,5', 'Entrada'))
        todos = self.client.get('/api/cards/tabela/').data['results']
        self.assertEqual([x['td'] for x in todos if x['nome'] == 'Comum'], [None])


class Migracao(BaseTD):

    def setUp(self):
        super().setUp()
        self.td = Project.objects.create(nome='Transformação Digital', sprint=self.sprint, setor=self.setor)
        for i, (key, label) in enumerate([('demandas', 'Demandas Recebidas'), ('descob', 'Em Descoberta'),
                                          ('valid', 'Em Validação')]):
            s = KanbanStage.objects.create(key=key, label=label, projeto=self.td)
            ProjectKanbanStageConfig.objects.create(project=self.td, stage=s, stage_key=key, order=i)

        def card(nome, status):
            return Card.objects.create(nome=nome, status=status, projeto=self.td,
                                       criado_por=self.admin, prioridade='alta')
        self.pedido, self.concluido = card('Pedido', 'demandas'), card('Entregue', 'finalizado')
        self.parado = card('Parado', 'valid')
        self.parado.status = 'parado_pendencias'
        self.parado.save()
        self.do_dev = Card.objects.create(nome='Do dev', projeto=self.dev, criado_por=self.admin)

    def rodar(self, *args):
        saida = StringIO()
        call_command('migrar_transformacao_digital', '--projeto', str(self.td.pk), *args, stdout=saida)
        return saida.getvalue()

    def test_simular_mostra_tudo_e_nao_grava_nada(self):
        texto = self.rodar()
        self.assertIn('Demandas Recebidas -> Entrada', texto)
        self.assertIn('SIMULAÇÃO', texto)
        self.assertFalse(Iniciativa.objects.exists())
        self.assertFalse(Project.objects.exclude(fluxo='').exists())
        self.assertEqual(Card.objects.get(pk=self.pedido.pk).status, 'demandas')

    def test_aplicar_leva_os_cards_e_mantem_a_historia(self):
        Notification.objects.all().delete()
        logs = CardLog.objects.filter(card=self.parado).count()
        self.rodar('--aplicar', '--vinculo', f'{self.concluido.pk}:{self.do_dev.pk}',
                   '--dono', self.leitor.username)
        self.td.refresh_from_db()
        self.assertEqual((self.td.fluxo, self.td.is_system, self.td.dono), (e.FLUXO_TD, True, self.leitor))
        etapas = dict(Card.objects.filter(projeto=self.td).values_list('nome', 'status'))
        self.assertEqual(etapas, {'Pedido': e.ENTRADA, 'Entregue': e.DESENVOLVIMENTO, 'Parado': e.VALIDACAO})
        self.assertEqual(set(Card.objects.filter(projeto=self.td).values_list('sprint_id', 'prioridade')),
                         {(self.td.sprint_id, 'alta')})
        self.assertTrue(Iniciativa.objects.get(pk=self.parado.pk).bloqueado)
        parado = Iniciativa.objects.get(pk=self.parado.pk)
        self.assertEqual([(p.etapa, p.ate) for p in parado.percurso.all()], [(e.VALIDACAO, None)])
        self.assertEqual(VinculoCard.objects.get().iniciativa_id, self.concluido.pk)
        self.assertEqual(CardLog.objects.filter(card=self.parado).count(), logs + 1)
        self.assertFalse(ProjetoSprint.objects.filter(projeto=self.td, sprint=self.sprint).exists())
        self.assertFalse(Notification.objects.exists())
        with self.assertRaises(CommandError):
            self.rodar('--aplicar')

    def test_migrado_com_os_devs_prontos_segue_para_homologacao(self):
        outro = Card.objects.create(nome='Outro', projeto=self.dev, criado_por=self.admin)
        Card.objects.filter(pk=self.do_dev.pk).update(status='finalizado')
        v = lambda c: ('--vinculo', f'{self.concluido.pk}:{c.pk}')  # noqa: E731
        self.rodar(*v(self.do_dev), *v(outro))  # simulação: um em aberto segura
        Card.objects.filter(pk=outro.pk).update(status='finalizado')
        self.rodar('--aplicar', *v(self.do_dev), *v(outro))
        self.assertEqual(self.etapa(Iniciativa(pk=self.concluido.pk)), e.HOMOLOGACAO)

    def test_coluna_desconhecida_para_tudo_ate_alguem_decidir(self):
        Card.objects.filter(pk=self.pedido.pk).update(status='coluna_estranha')
        with self.assertRaisesMessage(CommandError, 'coluna_estranha'):
            self.rodar('--aplicar')
        self.rodar('--aplicar', '--etapa', f'{self.pedido.pk}:{e.TRIAGEM}')
        self.assertEqual(Card.objects.get(pk=self.pedido.pk).status, e.TRIAGEM)


class Contratos(SimpleTestCase):
    """Pegam a próxima regressão, e não a anterior."""

    def test_todo_campo_da_iniciativa_vai_para_a_timeline_ou_foi_dispensado(self):
        campos = {f.name for f in Iniciativa._meta.concrete_fields}
        self.assertEqual(campos, set(INICIATIVA) | FORA_DA_TIMELINE)
        self.assertEqual(set(CAMPOS_DA_INICIATIVA), set(INICIATIVA))

    def test_toda_etapa_cabe_na_coluna_status_e_tem_fase(self):
        tamanho = Card._meta.get_field('status').max_length
        self.assertTrue(all(len(x.key) <= tamanho for x in e.ETAPAS))
        self.assertEqual({x.fase for x in e.ETAPAS}, {f for f, _ in e.FASES})
        self.assertEqual(len(e.FUNIL), 11)

    def test_pontuacao_arredonda_como_gente(self):
        ini = Iniciativa(nota_valor=1, nota_urgencia=1, nota_risco=1, esforco='M', confianca='0.5')
        self.assertEqual(str(regras.pontuacao(ini)), '0.8')  # 0,75
        ini.nota_risco = None
        self.assertIsNone(regras.pontuacao(ini))

    def test_card_e_iniciativa_nao_repetem_rotulo(self):
        self.assertFalse(set(CARD.values()) & set(INICIATIVA.values()))


class LimiteConcorrente(BaseTD):

    def test_mover_trava_a_configuracao_antes_de_contar_vagas(self):
        self.preparar()
        ini = self.iniciativa(e.FILA)
        with mock.patch.object(ConfiguracaoTD, 'carregar', wraps=ConfiguracaoTD.carregar) as carregar:
            servicos.mover(ini, e.DESCOBERTA, self.admin)
        carregar.assert_any_call(travar=True)


class PassagemParaOsDevs(BaseTD):
    """Fase 2: CA-06 a CA-09 e o que acontece em volta deles."""

    def setUp(self):
        super().setUp()
        self.preparar()
        Project.objects.filter(pk=self.projeto.pk).update(dono=self.leitor)
        self.outro = Project.objects.create(nome='Outro dos devs', sprint=self.sprint, setor=self.setor)

    def passar(self, **extra):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=list(PRONTO), **extra)
        r = self.mover(ini, e.PASSAGEM, confirmado=True)
        self.assertEqual(r.status_code, 200, r.data)
        return ini, Card.objects.get(pk=r.data['passagem']['demanda'])

    def aceitar(self, demanda, *cards, **extra):
        cards = cards or (('A', self.dev), ('B', self.outro))
        corpo = {'sprint': self.sprint.pk, 'cards': [
            {'nome': n, 'projeto': p.pk, 'responsavel': self.admin.pk} for n, p in cards], **extra}
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f'/api/cards/{demanda.pk}/aceitar/', corpo, format='json')

    def recusar(self, demanda, **corpo):
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f'/api/cards/{demanda.pk}/recusar/', corpo, format='json')

    def status_dev(self, card_id, status):
        """Pela API comum, como o dev faz: é o caminho que tem de disparar a TD."""
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.patch(f'/api/cards/{card_id}/', {'status': status}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def avisos(self):
        return list(Notification.objects.filter(usuario=self.leitor).values_list('titulo', flat=True))

    def ultimo_log(self, ini):
        return CardLog.objects.filter(card_id=ini.pk).latest('id').descricao

    def test_ca06_a_passagem_cria_a_demanda_com_os_campos(self):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=list(PRONTO), link_ddo='https://exemplo.com/ddo')
        r = self.mover(ini, e.PASSAGEM)
        conferencia = {x['rotulo']: x['valor'] for x in r.data['conferencia']}
        self.assertEqual((conferencia['Contato'], conferencia['Projeto sugerido'],
                          conferencia['Ganho estimado']), ('Líder TD', self.dev.nome, '40 h por mês'))
        self.assertFalse(Card.objects.filter(projeto=self.fila).exists())  # só conferiu
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).data['etapa'], e.PASSAGEM)
        d = Card.objects.get(projeto=self.fila)
        self.assertEqual(
            (d.status, d.solicitante_nome, d.contato_nome, d.prioridade, d.prazo_solicitante, d.area),
            ('a_desenvolver', 'Fiscal', 'Líder TD', 'demais_pedidos', HOJE, 'sistema'))
        self.assertEqual([x['label'] for x in d.links], ['PRD', 'DDO v1'])

    def test_ca07_o_aceite_cria_dois_cards_vinculados(self):
        ini, demanda = self.passar()
        r = self.aceitar(demanda)
        self.assertEqual(r.status_code, 200, r.data)
        a, b = Card.objects.filter(vinculos_td__iniciativa=ini).order_by('nome')
        self.assertEqual((a.pk, a.projeto, b.projeto), (demanda.pk, self.dev, self.outro))
        for c in (a, b):
            self.assertEqual(
                (c.sprint, c.responsavel, c.contato_nome, c.prazo_solicitante, c.links[0]['label'],
                 c.gerar_formulario_feedback, c.status),
                (self.sprint, self.admin, 'Líder TD', HOJE, 'PRD', True, 'a_desenvolver'))
        origem = self.client.get(f'/api/td/origem/?cards={a.pk},{b.pk}').data
        self.assertEqual([origem[str(c.pk)][0]['id'] for c in (a, b)], [ini.pk, ini.pk])
        self.assertIn('Demanda aceita pela Tecnologia', self.avisos())
        self.assertEqual(self.etapa(ini), e.PASSAGEM)
        self.assertEqual(self.aceitar(demanda).status_code, 400)  # duplo clique

    def test_ca08_o_card_da_td_segue_os_dos_devs(self):
        ini, demanda = self.passar()
        a, b = [c['id'] for c in self.aceitar(demanda).data]
        self.status_dev(a, 'em_desenvolvimento')
        self.assertEqual(self.etapa(ini), e.DESENVOLVIMENTO)
        log = CardLog.objects.filter(card_id=ini.pk, descricao__contains='→ Em Desenvolvimento').get()
        self.assertEqual(log.usuario, self.admin)
        self.status_dev(a, 'finalizado')
        self.assertEqual(self.etapa(ini), e.DESENVOLVIMENTO)
        self.assertNotIn('Cards dos devs concluídos', self.avisos())
        self.status_dev(b, 'finalizado')
        self.assertEqual(self.etapa(ini), e.HOMOLOGACAO)
        self.assertIn('Cards dos devs concluídos', self.avisos())

    def test_ca09_a_recusa_devolve_com_motivo(self):
        ini, demanda = self.passar()
        self.assertEqual(self.recusar(demanda).status_code, 400)
        self.assertEqual(self.etapa(ini), e.PASSAGEM)
        self.assertEqual(self.recusar(demanda, motivo='Falta o layout').status_code, 200)
        self.assertEqual(self.etapa(ini), e.ESPECIFICACAO)
        self.assertIn('Motivo: Falta o layout', self.ultimo_log(ini))
        self.assertIn('Demanda devolvida pela Tecnologia', self.avisos())
        demanda.refresh_from_db()
        self.assertEqual((demanda.projeto.nome, demanda.status), ('Projetos Descartados', 'inviabilizado'))
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).status_code, 200)  # passa de novo

    def test_toda_saida_da_passagem_recolhe_a_demanda(self):
        for destino, extra in ((e.ESPECIFICACAO, {}), (e.TRIAGEM, {}),
                               (e.INVIABILIZADO, {'motivo': 'sem_retorno'})):
            ini, demanda = self.passar()
            self.assertEqual(self.mover(ini, destino, **extra).data['passagem']['situacao'], 'recolhida')
            self.assertEqual(self.aceitar(demanda).status_code, 400, destino)
            self.assertFalse(Card.objects.filter(projeto=self.fila).exists())

    def test_a_demanda_da_td_so_responde_a_aceitar_e_recusar(self):
        ini, demanda = self.passar()
        url = f'/api/cards/{demanda.pk}/'
        self.assertEqual(self.client.patch(url, {'projeto': self.dev.pk}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.aceitar(demanda)
        self.assertEqual(self.client.patch(url, {'nome': 'Agora sim'}, format='json').status_code, 200)

    def test_aceite_confere_sprint_responsavel_e_permissao(self):
        ini, demanda = self.passar()
        fora = Project.objects.create(nome='Fora', sprint=self.projeto.sprint, setor=self.setor)
        self.assertEqual(self.aceitar(demanda, ('A', fora)).status_code, 400)
        self.assertEqual(self.aceitar(demanda, cards=[]).status_code, 400)
        self.assertEqual(self.aceitar(
            demanda, cards=[{'nome': 'A', 'projeto': self.dev.pk}]).status_code, 400)
        self.client.force_authenticate(self.leitor)
        self.assertEqual(self.aceitar(demanda).status_code, 403)
        demanda.refresh_from_db()
        self.assertEqual(demanda.projeto, self.fila)

    def test_demanda_comum_continua_sem_motivo_e_sem_responsavel(self):
        def nova():
            return Card.objects.create(nome='Comum', projeto=self.fila, criado_por=self.leitor)
        self.assertEqual(self.recusar(nova()).status_code, 200)
        d = nova()
        r = self.aceitar(d, cards=[{'nome': 'Comum', 'projeto': self.dev.pk}])
        self.assertEqual(r.status_code, 200, r.data)
        d.refresh_from_db()
        self.assertEqual((d.projeto, d.gerar_formulario_feedback), (self.dev, False))
        self.assertFalse(VinculoCard.objects.exists())

    def test_movimento_em_massa_tambem_anda_o_card(self):
        ini, demanda = self.passar()
        self.aceitar(demanda, ('A', self.dev))
        from apps.projects.views import _move_project_cards_status
        _move_project_cards_status(self.dev, 'a_desenvolver', 'em_desenvolvimento', self.admin)
        self.assertEqual(self.etapa(ini), e.DESENVOLVIMENTO)
        _move_project_cards_status(self.dev, 'em_desenvolvimento', 'finalizado', self.admin)
        self.assertEqual(self.etapa(ini), e.HOMOLOGACAO)

    def test_bloqueio_e_demanda_em_espera_seguram_o_avanco(self):
        ini, demanda = self.passar()
        andando = Card.objects.create(nome='Outro', projeto=self.dev, criado_por=self.admin,
                                      status='em_desenvolvimento')
        self.client.post(self.url(ini, 'vinculos'), {'card': andando.pk}, format='json')
        self.assertEqual(self.etapa(ini), e.PASSAGEM)
        self.client.post(self.url(ini, 'bloqueio'), {'motivo': 'm', 'de_quem': 'TI'}, format='json')
        self.aceitar(demanda)
        self.assertEqual(self.etapa(ini), e.PASSAGEM)
        self.client.delete(self.url(ini, 'bloqueio'))
        self.assertEqual(self.etapa(ini), e.DESENVOLVIMENTO)

    def test_excluir_ou_desvincular_o_ultimo_em_aberto_conclui(self):
        for por_exclusao in (True, False):
            ini = self.iniciativa(e.DESENVOLVIMENTO)
            pronto, aberto = [Card.objects.create(
                nome=s, projeto=self.dev, criado_por=self.admin, status=s)
                for s in ('finalizado', 'em_desenvolvimento')]
            for c in (aberto, pronto):  # nesta ordem: só o pronto já concluiria
                self.client.post(self.url(ini, 'vinculos'), {'card': c.pk}, format='json')
            self.assertEqual(self.etapa(ini), e.DESENVOLVIMENTO)
            if por_exclusao:
                r = self.client.delete(f'/api/cards/{aberto.pk}/')
                self.assertEqual(r.status_code, 204)
                excluiu, moveu = CardLog.objects.filter(card_id=ini.pk).order_by('id').reverse()[:2][::-1]
                self.assertIn('Card dos devs excluído', excluiu.descricao)
                self.assertEqual((excluiu.usuario, moveu.usuario), (self.admin, self.admin))
            else:
                self.client.delete(self.url(ini, f'vinculos/{aberto.pk}'))
            self.assertEqual(self.etapa(ini), e.HOMOLOGACAO)

    def test_so_inviabilizado_nao_conta_como_comecar_nem_concluir(self):
        ini, demanda = self.passar()
        self.aceitar(demanda, ('A', self.dev))
        c = Card.objects.get(pk=demanda.pk)
        c.status = 'inviabilizado'
        c.save()
        self.assertEqual(self.etapa(ini), e.PASSAGEM)

    def test_reabrir_em_homologacao_avisa_e_nao_volta(self):
        ini = self.iniciativa(e.HOMOLOGACAO)
        c = Card.objects.create(nome='D', projeto=self.dev, criado_por=self.admin, status='finalizado')
        VinculoCard.objects.create(iniciativa=ini, card=c)
        c.status = 'em_desenvolvimento'
        with self.captureOnCommitCallbacks(execute=True):
            c.save()
        self.assertEqual(self.etapa(ini), e.HOMOLOGACAO)
        self.assertIn('Card dos devs reaberto', self.avisos())

    def test_defeito_na_td_nao_impede_o_dev_de_mover(self):
        ini, demanda = self.passar()
        self.aceitar(demanda)
        with mock.patch('apps.transformacao.passagem.sincronizar', side_effect=RuntimeError), \
                self.assertLogs('apps.transformacao.passagem', 'ERROR'):
            self.status_dev(demanda.pk, 'em_desenvolvimento')
        demanda.refresh_from_db()
        self.assertEqual(demanda.status, 'em_desenvolvimento')

    def test_correcao_nasce_bug_vinculada_e_nao_segura_o_implantado(self):
        ini = self.iniciativa(e.HOMOLOGACAO, prontas=[e.ESPECIFICACAO, e.HOMOLOGACAO])
        corpo = {'nome': 'Soma errada', 'descricao': 'Total diverge'}
        self.assertEqual(self.client.post(self.url(ini, 'correcao'), corpo, format='json').status_code, 400)
        VinculoCard.objects.create(iniciativa=ini, card=Card.objects.create(
            nome='D', projeto=self.dev, criado_por=self.admin, status='finalizado'))
        r = self.client.post(self.url(ini, 'correcao'), corpo, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        bug = Card.objects.get(nome='Soma errada')
        self.assertEqual((bug.tipo, bug.projeto, bug.sprint, bug.status, bug.contato_nome),
                         ('bug', self.dev, self.sprint, 'a_desenvolver', 'Líder TD'))
        self.assertEqual(len(r.data['vinculos']), 2)
        self.assertEqual(self.etapa(ini), e.HOMOLOGACAO)
        self.assertEqual(self.mover(ini, e.IMPLANTADO).status_code, 200)

    def test_envio_direto_da_triagem_e_a_volta(self):
        ini = self.iniciativa(e.TRIAGEM, prontas=[e.ENTRADA])
        self.assertEqual(self.faltas(self.mover(ini, '', direto=True, confirmado=True)),
                         ['prioridade', 'area', 'tipo'])
        self.client.patch(self.url(ini), {'prioridade': 'urgente', 'area': 'sistema', 'tipo': 'bug'},
                          format='json')
        r = self.mover(ini, '', direto=True, confirmado=True)
        self.assertEqual((r.data['etapa'], r.data['passagem']['direto']), (e.PASSAGEM, True))
        self.recusar(Card.objects.get(pk=r.data['passagem']['demanda']), motivo='Não é bug')
        self.assertEqual(self.etapa(ini), e.TRIAGEM)
        de_fora = self.iniciativa(e.FILA, prontas=list(PRONTO))
        self.assertEqual(self.mover(de_fora, '', direto=True, confirmado=True).status_code, 409)

    def test_sem_contato_da_td_nao_passa(self):
        ini = self.iniciativa(e.ESPECIFICACAO, prontas=list(PRONTO))
        ConfiguracaoTD.objects.update(contato_id='')
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).status_code, 409)
        r = self.client.patch('/api/td/configuracao/', {'contato_id': 'ninguem'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch('/api/td/configuracao/', {'contato_id': 'contato-de-teste'}, format='json')
        self.assertEqual(r.data['contato_nome'], 'Contato de Teste')
        self.assertEqual(self.mover(ini, e.PASSAGEM, confirmado=True).status_code, 200)

    def test_rf39_a_td_nao_entra_nos_numeros_dos_devs(self):
        def numeros():
            return [self.client.get(u).data for u in
                    ('/api/cards/indicadores/', '/api/dashboard/resumo/')]
        antes = numeros()
        self.assertIsNotNone(antes[0])
        for etapa in e.FUNIL:
            self.iniciativa(etapa, prontas=list(PRONTO))
        self.assertEqual(numeros(), antes)
        linhas = [c for c in self.client.get('/api/cards/metrics/').data
                  if c['projeto'] == self.projeto.pk]
        self.assertTrue(linhas)
        self.assertTrue(all(c['projeto_is_system'] for c in linhas))  # a tela filtra por isto
