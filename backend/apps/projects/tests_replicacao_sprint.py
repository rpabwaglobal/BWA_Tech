"""A virada da sprint MOVE o card pendente, e a sprint fechada não muda (RF9).

Até dezembro/2026 a virada criava uma cópia, e a cada campo novo do `Card` havia
o risco de ele ficar para trás (foi assim que os links e o score se perderam).
Movendo, não há o que copiar; o risco passa a ser o inverso: a sprint que fechou
perder o card. Os dois testes que mais importam aqui comparam TUDO, e não uma
lista escolhida:

- `test_mover_nao_altera_nada_alem_do_projeto_e_da_sprint`: o modelo inteiro e
  todas as relações reversas, por introspecção;
- `test_a_sprint_fechada_mostra_o_mesmo_que_mostrava_antes_de_virar`: quadro,
  contagens e projeto, pela API, antes e depois.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo
from apps.projects.historico_sprint import cards_que_seguiram, gravar
from apps.projects.models import (
    Card, CardAnexo, CardLogEventType, CardScore, CardSprintHistorico, CardStatus,
    Project, Sprint,
)
from apps.projects.services import finalizar_sprint_replicacao, reancorar_card_na_sprint

User = get_user_model()

# O que a virada tem licença para mudar no card. `data_inicio` entra à parte:
# card que ainda está em "A Desenvolver" não a tem.
MUDA_NA_VIRADA = {'projeto', 'sprint', 'updated_at'}


class ViradaDeSprintTests(APITestCase):

    def setUp(self):
        self.admin = User.objects.create_user(
            username='admin_virada', email='admin.virada@example.com',
            password='x' * 12, role='admin', is_superuser=True, is_staff=True)
        self.dev = User.objects.create_user(
            username='dev_virada', email='dev.virada@example.com',
            password='x' * 12, role='desenvolvedor')
        self.setor = SetorCatalogo.objects.create(codename='setor_virada', nome='Virada')
        self.convidado = SetorCatalogo.objects.create(codename='setor_visita', nome='Visita')

        agora = timezone.now()
        self.velha = Sprint.objects.create(
            nome='Sprint que encerra', data_inicio=agora - dt.timedelta(days=10),
            fechamento_em=agora - dt.timedelta(minutes=5), duracao_dias=9,
            supervisor=self.admin, setor=self.setor)
        self.nova = Sprint.objects.create(
            nome='Sprint seguinte', data_inicio=agora - dt.timedelta(minutes=1),
            fechamento_em=agora + dt.timedelta(days=7), duracao_dias=8,
            supervisor=self.admin, setor=self.setor)
        self.projeto = Project.objects.create(nome='Projeto', sprint=self.velha, setor=self.setor)
        self.client.force_authenticate(self.admin)

    def _card(self, **extra):
        campos = dict(
            nome='Card que atravessa', descricao='segue na próxima sprint',
            projeto=self.projeto, status=CardStatus.EM_DESENVOLVIMENTO,
            responsavel=self.dev, criado_por=self.admin,
        )
        campos.update(extra)
        return Card.objects.create(**campos)

    def _virar(self):
        return finalizar_sprint_replicacao(self.velha, criado_por_user=self.admin)

    def _retrato(self, card):
        """Todos os campos e a contagem de cada relação do card."""
        card = Card.objects.get(pk=card.pk)
        campos, relacoes = {}, {}
        for f in Card._meta.get_fields():
            if f.many_to_many and not f.auto_created:
                campos[f.name] = sorted(getattr(card, f.name).values_list('pk', flat=True))
            elif f.concrete:
                campos[f.name] = getattr(card, f.attname)
            else:
                modelo = f.related_model
                relacoes[f.get_accessor_name()] = modelo._default_manager.filter(
                    **{f.field.name: card}).count()
        return campos, relacoes

    # -- o card é o mesmo ------------------------------------------------

    def test_mover_nao_altera_nada_alem_do_projeto_e_da_sprint(self):
        card = self._card(
            links=[{'url': 'https://exemplo.com/prd.pdf', 'label': 'PRD'}],
            card_comment='comentário', gerar_formulario_feedback=True,
            data_inicio=timezone.now() - dt.timedelta(days=3),
            data_fim=timezone.now() + dt.timedelta(days=3))
        card.setores_compartilhados.set([self.convidado])
        CardAnexo.objects.create(
            card=card, arquivo=SimpleUploadedFile('prd.txt', b'x'),
            nome_original='prd.txt', tamanho=1, enviado_por=self.dev)
        CardScore.objects.create(
            card=card, score_final=7, setor_solicitante='comercial', criado_por=self.admin)
        campos_antes, relacoes_antes = self._retrato(card)

        resultado = self._virar()

        campos, relacoes = self._retrato(card)
        self.assertEqual(resultado['cards_copiados'], 1)
        self.assertEqual(Card.objects.count(), 1, 'a virada não pode criar card')
        self.assertEqual(
            {n for n in campos if campos[n] != campos_antes[n]} - MUDA_NA_VIRADA, set())
        card.refresh_from_db()
        self.assertEqual(card.projeto.sprint, self.nova)
        self.assertEqual(card.sprint, self.nova)
        # Só entram a linha da transferência na timeline e o registro da sprint.
        ganhou = {n: relacoes[n] - relacoes_antes[n]
                  for n in relacoes if relacoes[n] != relacoes_antes[n]}
        self.assertEqual(ganhou, {'logs': 1, 'historico_sprints': 1})
        self.assertIn(
            CardLogEventType.TRANSFERIDO_SPRINT,
            card.logs.values_list('tipo_evento', flat=True))

    def test_card_fechado_fica_na_sprint_mas_tambem_e_registrado(self):
        feito = self._card(nome='Feito', status=CardStatus.FINALIZADO)

        self._virar()

        feito.refresh_from_db()
        self.assertEqual(feito.sprint, self.velha)
        self.assertEqual(
            list(CardSprintHistorico.objects.values_list('card_id', 'status')),
            [(feito.pk, 'finalizado')])

    # -- a sprint fechada não muda ---------------------------------------

    def _como_a_sprint_aparece(self):
        sprint = next(
            s for s in self.client.get('/api/sprints/').json()['results']
            if str(s['id']) == str(self.velha.pk))
        pacote = self.client.get(f'/api/sprints/{self.velha.pk}/bundle/').json()
        projeto = next(p for p in pacote['projects'] if str(p['id']) == str(self.projeto.pk))
        return {
            'contagens': {k: v for k, v in sprint.items() if k.startswith('cards_')},
            'contagens_do_projeto': {k: v for k, v in projeto.items() if k.startswith('cards_')},
            'quadro': sorted(
                (str(c['id']), str(c['projeto']), c['status'], str(c['responsavel']), c['data_fim'])
                for c in pacote['cards']),
        }

    def _cenario_variado(self):
        ontem = timezone.now() - dt.timedelta(days=2)
        self._card(nome='Atrasado', data_fim=ontem)
        self._card(nome='Parado', status=CardStatus.PARADO_PENDENCIAS)
        self._card(nome='A fazer', status=CardStatus.A_DESENVOLVER, responsavel=None)
        self._card(nome='Feito', status=CardStatus.FINALIZADO)
        self._card(nome='Descartado', status=CardStatus.INVIABILIZADO)

    def test_a_sprint_fechada_mostra_o_mesmo_que_mostrava_antes_de_virar(self):
        self._cenario_variado()
        antes = self._como_a_sprint_aparece()

        self._virar()
        # O trabalho segue andando na sprint nova: nada disso é da sprint velha.
        for card in Card.objects.filter(sprint=self.nova):
            card.status = CardStatus.FINALIZADO
            card.responsavel = self.admin
            card.save()

        self.assertEqual(self._como_a_sprint_aparece(), antes)

    def _relatorio(self, modulo, **filtros):
        from apps.reports.models import ReportJob

        job = ReportJob(user=self.admin, type=modulo.__name__.rsplit('.', 1)[-1],
                        format='xlsx', filters=filtros)
        relatorio = modulo.Report(job)
        return relatorio.table_rows(relatorio.fetch_data())

    def test_os_relatorios_da_sprint_fechada_listam_o_mesmo_depois_de_virar(self):
        from apps.reports.generators import cards, sprint

        self._cenario_variado()

        def como_saem():
            return {
                nome: sorted((l['nome'], l['status']) for l in self._relatorio(modulo, **filtro))
                for nome, modulo, filtro in (
                    ('cards', cards, {'sprint_id': self.velha.pk}),
                    ('cards por status', cards,
                     {'sprint_ids': [self.velha.pk], 'status': 'parado_pendencias'}),
                    ('sprint', sprint, {'sprint_id': self.velha.pk}),
                )
            }

        antes = como_saem()
        self.assertEqual(len(antes['cards']), 5)

        self._virar()

        self.assertEqual(como_saem(), antes)

    def test_so_o_retrato_vem_marcado_e_sem_pontuacao(self):
        card = self._card()
        CardScore.objects.create(
            card=card, score_final=7, setor_solicitante='comercial', criado_por=self.admin)
        self._virar()

        velha = self.client.get(f'/api/sprints/{self.velha.pk}/bundle/').json()['cards']
        nova = self.client.get(f'/api/sprints/{self.nova.pk}/bundle/').json()['cards']

        self.assertEqual([(c['seguiu_para'], c['score_final']) for c in velha],
                         [('Sprint seguinte', None)])
        self.assertEqual([c['seguiu_para'] for c in nova], [None])
        self.assertIsNotNone(nova[0]['score_final'])

    def test_lista_do_projeto_so_traz_o_retrato_quando_pedida(self):
        self._card()
        self._virar()
        base = f'/api/cards/?projeto={self.projeto.pk}'

        # O card seguiu no MESMO projeto: a lista dele o mostra vivo, uma vez
        # só — o retrato ao lado seria o mesmo card duas vezes.
        for url in (base, base + '&incluir_passagens=1'):
            linhas = self.client.get(url).json()['results']
            self.assertEqual([c['seguiu_para'] for c in linhas], [None])

    def test_quem_mudou_de_projeto_aparece_no_antigo_quando_pedido(self):
        outro = Project.objects.create(nome=self.projeto.nome, sprint=self.nova, status='criado')
        self._card()
        self._virar()
        base = f'/api/cards/?projeto={self.projeto.pk}'

        self.assertEqual(self.client.get(base).json()['results'], [])
        com = self.client.get(base + '&incluir_passagens=1').json()['results']
        self.assertEqual([c['seguiu_para'] for c in com], ['Sprint seguinte'])
        self.assertEqual(Card.objects.get().projeto_id, outro.pk)

    def test_o_retrato_nao_se_grava(self):
        """Um `save()` no retrato devolveria o card para a sprint velha."""
        self._card()
        self._virar()

        retrato, = cards_que_seguiram(Card.objects.all(), sprint_id=self.velha.pk)

        with self.assertRaises(RuntimeError):
            retrato.save()

    def test_reabrir_um_concluido_nao_o_tira_da_sprint_em_que_concluiu(self):
        card = self._card(status=CardStatus.FINALIZADO)
        self._virar()
        card.refresh_from_db()

        reancorar_card_na_sprint(card, self.nova)
        card.status = CardStatus.A_DESENVOLVER
        card.save()

        retrato, = cards_que_seguiram(Card.objects.all(), sprint_id=self.velha.pk)
        self.assertEqual(retrato.status, CardStatus.FINALIZADO)

    def test_reabrir_de_sprint_fechada_sem_virada_tambem_registra(self):
        card = self._card(status=CardStatus.FINALIZADO)
        Sprint.objects.filter(pk=self.velha.pk).update(finalizada=True)
        card = Card.objects.get(pk=card.pk)

        reancorar_card_na_sprint(card, self.nova)
        card.save()

        self.assertEqual(CardSprintHistorico.objects.get().sprint, self.velha)

    def test_refazer_o_historico_antigo_nao_apaga_o_que_a_virada_registrou(self):
        self._card()
        self._virar()

        gravar([])

        self.assertEqual(CardSprintHistorico.objects.count(), 1)

    def test_o_card_mostra_as_sprints_por_onde_passou(self):
        card = self._card()
        self._virar()

        itens = self.client.get(f'/api/cards/{card.pk}/historico-sprints/').json()

        self.assertEqual([(i['sprint'], i['atual'], i['aberta_aqui']) for i in itens],
                         [('Sprint que encerra', False, False), ('Sprint seguinte', True, True)])

    # -- o que já acompanhava o trabalho ---------------------------------

    def test_a_coluna_personalizada_vai_junto_com_o_card(self):
        from apps.projects.models import KanbanStage, ProjectKanbanStageConfig

        etapa = KanbanStage.objects.create(key='em_revisao', label='Em revisão', projeto=self.projeto)
        ProjectKanbanStageConfig.objects.create(project=self.projeto, stage=etapa, order=2)
        card = self._card(status='em_revisao')

        self._virar()

        card.refresh_from_db()
        self.assertEqual(card.status, 'em_revisao')
        self.assertTrue(ProjectKanbanStageConfig.objects.filter(
            project=card.projeto, stage__key='em_revisao').exists())
