"""RF9, etapa 2: em quais sprints cada projeto existiu, e como estava.

É o que sobra de cada linha de projeto quando elas virarem uma só (etapa 3).
"""
import datetime as dt
import re
from importlib import import_module
from pathlib import Path

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import SetorCatalogo
from apps.projects.models import (
    Card, CardLog, CardLogEventType, CardStatus, Project, ProjetoSprint, Sprint)
from apps.projects.services import finalizar_sprint_replicacao

User = get_user_model()


class ProjetoSprintTests(TestCase):

    def setUp(self):
        self.admin = User.objects.create_user('adm_projeto_sprint', password='x', role='admin')
        self.setor = SetorCatalogo.objects.create(codename='setor_ps', nome='Projeto na sprint')
        agora = timezone.now()
        self.s1 = self._sprint('S1', agora - dt.timedelta(days=10), agora - dt.timedelta(days=1))
        self.s2 = self._sprint('S2', agora, agora + dt.timedelta(days=8))
        self.projeto = Project.objects.create(
            nome='P', descricao='antes', sprint=self.s1, setor=self.setor)

    def _sprint(self, nome, inicio, fim):
        return Sprint.objects.create(
            nome=nome, data_inicio=inicio, fechamento_em=fim, duracao_dias=9,
            supervisor=self.admin, setor=self.setor)

    def _registro(self, sprint, projeto=None):
        return ProjetoSprint.objects.filter(
            projeto=projeto or self.projeto, sprint=sprint).values_list(
            'descricao', 'arquivado').first()

    def _encerrar(self, sprint):
        sprint.finalizada = True
        sprint.save(update_fields=['finalizada', 'updated_at'])

    def test_o_projeto_nasce_registrado(self):
        self.assertEqual(self._registro(self.s1), ('antes', False))

    def test_na_sprint_aberta_o_registro_acompanha_o_projeto(self):
        self.projeto.descricao = 'depois'
        self.projeto.arquivado = True
        self.projeto.save()
        self.assertEqual(self._registro(self.s1), ('depois', True))

    def test_na_sprint_encerrada_o_registro_nao_muda(self):
        self._encerrar(self.s1)
        self.projeto.descricao = 'mexido depois do fim'
        self.projeto.save()
        self.assertEqual(self._registro(self.s1), ('antes', False))

    def test_encerrar_apanha_o_arquivamento_em_massa(self):
        """O arquivamento em massa usa `update()`, que não passa pelo `save()`."""
        Project.objects.filter(pk=self.projeto.pk).update(arquivado=True)
        self._encerrar(Sprint.objects.get(pk=self.s1.pk))
        self.assertEqual(self._registro(self.s1), ('antes', True))

    def test_corrigir_a_sprint_de_um_projeto_leva_o_registro(self):
        self.projeto.sprint = self.s2
        self.projeto.save()
        self.assertIsNone(self._registro(self.s1))
        self.assertEqual(self._registro(self.s2), ('antes', False))

    def test_sprint_encerrada_nao_perde_o_projeto_que_mudou_depois(self):
        self._encerrar(self.s1)
        self.projeto.sprint = self.s2
        self.projeto.save()
        self.assertIsNotNone(self._registro(self.s1))

    def test_depois_da_virada_todo_projeto_esta_registrado_na_sua_sprint(self):
        Card.objects.create(
            nome='Pendente', projeto=self.projeto, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)
        finalizar_sprint_replicacao(self.s1, criado_por_user=self.admin)
        self.assertTrue(Project.objects.filter(sprint=self.s2).exists())
        for projeto in Project.objects.all():
            self.assertIsNotNone(self._registro(projeto.sprint, projeto), projeto.pk)

    def test_a_migracao_registra_o_que_ja_existia(self):
        ProjetoSprint.objects.all().delete()
        migracao = import_module('apps.projects.migrations.0080_projeto_sprint_preenche')
        migracao.registrar(django_apps, None)
        migracao.registrar(django_apps, None)  # rodar de novo não duplica
        self.assertEqual(ProjetoSprint.objects.filter(projeto=self.projeto).count(), 1)
        self.assertEqual(self._registro(self.s1), ('antes', False))


class TextoDaTransferenciaTests(TestCase):
    """A frase que a virada escreve na linha do tempo, nova e já gravada."""

    FRASE = 'Card transferido de "S1" para "S2".'

    def setUp(self):
        ProjetoSprintTests.setUp(self)
        self.card = Card.objects.create(
            nome='Pendente', projeto=self.projeto, status=CardStatus.A_DESENVOLVER,
            criado_por=self.admin)

    _sprint = ProjetoSprintTests._sprint

    def _transferencias(self):
        return list(CardLog.objects.filter(
            card=self.card, tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT)
            .values_list('descricao', flat=True))

    def test_a_virada_escreve_a_frase_curta(self):
        finalizar_sprint_replicacao(self.s1, criado_por_user=self.admin)
        self.assertEqual(self._transferencias(), [self.FRASE])

    def test_a_migracao_encurta_a_que_ja_estava_gravada(self):
        CardLog.objects.create(
            card=self.card, tipo_evento=CardLogEventType.TRANSFERIDO_SPRINT,
            descricao='Card transferido da sprint "S1" para a sprint "S2" ao finalizar a sprint anterior.')
        migracao = import_module('apps.projects.migrations.0081_texto_da_transferencia_de_sprint')
        migracao.encurtar(django_apps, None)
        self.assertEqual(self._transferencias(), [self.FRASE])


class SprintDosProjetosPeloRegistroTests(TestCase):
    """Onde o projeto está AGORA não responde que projetos uma sprint teve."""

    def setUp(self):
        ProjetoSprintTests.setUp(self)
        Card.objects.create(
            nome='Entregue', projeto=self.projeto, status=CardStatus.FINALIZADO,
            finalizado_em=timezone.now(), criado_por=self.admin)
        self.api = APIClient()
        self.api.force_authenticate(self.admin)
        ProjetoSprintTests._encerrar(self, self.s1)
        # Como fica depois da junção: o projeto seguiu, o card entregue não.
        Project.objects.filter(pk=self.projeto.pk).update(sprint=self.s2)

    _sprint = ProjetoSprintTests._sprint

    def test_a_sprint_encerrada_continua_listando_o_projeto(self):
        lista = self.api.get(f'/api/projects/?sprint={self.s1.pk}').json()['results']
        self.assertEqual([int(p['id']) for p in lista], [self.projeto.pk])
        pacote = self.api.get(f'/api/sprints/{self.s1.pk}/bundle/').json()
        self.assertIn(self.projeto.pk, [int(p['id']) for p in pacote['projects']])

    def test_a_sprint_encerrada_conta_os_cards_dela(self):
        sprint = self.api.get(f'/api/sprints/{self.s1.pk}/').json()
        self.assertEqual(sprint['cards_total'], 1)
        nova = self.api.get(f'/api/sprints/{self.s2.pk}/').json()
        self.assertEqual(nova['cards_total'], 0)


class NinguemPerguntaOsProjetosDaSprintAoProjetoTests(SimpleTestCase):
    """Guarda: a próxima consulta por sprint não pode voltar pelo caminho antigo."""

    PROIBIDO = re.compile(
        r'sprint\.projects\b|projects__|[\'"]projects\.count|Project\.objects\.filter\([^)\n]*\bsprint(_id)?(__in)?='
        # A sprint de um CARD lida pelo projeto, nas formas que escaparam antes.
        r'|(projeto|project), .sprint|projeto\.sprint\b')

    def test_nenhuma_leitura_usa_o_caminho_antigo(self):
        raiz = Path(__file__).resolve().parents[1]
        achados = []
        for arquivo in raiz.rglob('*.py'):
            partes = set(arquivo.parts)
            if (partes & {'migrations', 'commands'}) or arquivo.name.startswith(('tests', '_apoio')):
                continue
            # models.py: o encerramento registra quem está na sprint naquele instante.
            if arquivo.name in ('models.py', 'prazo.py'):
                continue
            for numero, linha in enumerate(arquivo.read_text(encoding='utf-8').splitlines(), 1):
                if (self.PROIBIDO.search(linha) and not linha.lstrip().startswith('#')
                        and 'sprint-do-projeto:' not in linha):
                    achados.append(f'{arquivo.relative_to(raiz)}:{numero}: {linha.strip()}')
        self.assertEqual(achados, [])


class OProjetoSegueTests(TestCase):
    """RF9, etapa 3: a virada leva o MESMO cadastro de projeto adiante."""

    def setUp(self):
        ProjetoSprintTests.setUp(self)
        self.entregue = self._card('Entregue', CardStatus.FINALIZADO, finalizado_em=timezone.now())
        self.pendente = self._card('Pendente', CardStatus.EM_DESENVOLVIMENTO)
        self.api = APIClient()
        self.api.force_authenticate(self.admin)
        finalizar_sprint_replicacao(self.s1, criado_por_user=self.admin)
        self.projeto.refresh_from_db()

    _sprint = ProjetoSprintTests._sprint

    def _card(self, nome, status, **extra):
        return Card.objects.create(
            nome=nome, projeto=self.projeto, status=status, criado_por=self.admin, **extra)

    def _sprint_de(self, card):
        return Card.objects.get(pk=card.pk).sprint_id

    def test_nenhum_cadastro_novo_e_criado(self):
        self.assertEqual(Project.objects.count(), 1)
        self.assertEqual(self.projeto.sprint_id, self.s2.pk)
        self.assertEqual(self._sprint_de(self.pendente), self.s2.pk)
        self.assertEqual(self._sprint_de(self.entregue), self.s1.pk)

    def test_salvar_o_card_entregue_nao_o_arrasta_para_a_sprint_nova(self):
        card = Card.objects.get(pk=self.entregue.pk)
        card.descricao = 'anotação posterior'
        card.save()
        self.assertEqual(self._sprint_de(self.entregue), self.s1.pk)

    def test_o_card_entregue_continua_trancado(self):
        from apps.projects.views import _card_edicao_restrita
        card = Card.objects.get(pk=self.entregue.pk)
        card.status = CardStatus.A_DESENVOLVER  # sem o estado terminal, só a sprint tranca
        self.assertTrue(_card_edicao_restrita(card))

    def test_cada_sprint_lista_o_projeto_com_os_seus_cards(self):
        for sprint, total, nomes in ((self.s1, 2, {'Entregue', 'Pendente'}), (self.s2, 1, {'Pendente'})):
            pacote = self.api.get(f'/api/sprints/{sprint.pk}/bundle/').json()
            projetos = {int(p['id']): p for p in pacote['projects']}
            self.assertEqual(list(projetos), [self.projeto.pk], sprint.nome)
            self.assertEqual(int(projetos[self.projeto.pk]['sprint']), sprint.pk)
            self.assertEqual({c['nome'] for c in pacote['cards']}, nomes, sprint.nome)
            self.assertEqual(pacote['sprint']['cards_total'], total, sprint.nome)
            self.assertEqual(pacote['sprint']['projects_count'], 1, sprint.nome)
            lista = self.api.get(f'/api/projects/?sprint={sprint.pk}').json()['results']
            self.assertEqual(int(lista[0]['sprint']), sprint.pk)

    def test_o_total_do_projeto_dentro_da_sprint_e_so_o_dela(self):
        for sprint, total in ((self.s1, 2), (self.s2, 1)):
            pacote = self.api.get(f'/api/sprints/{sprint.pk}/bundle/').json()
            self.assertEqual(pacote['projects'][0]['cards_count'], total, sprint.nome)
        inteiro = self.api.get('/api/projects/').json()['results'][0]
        self.assertEqual(inteiro['cards_count'], 2)
        self.assertEqual(sorted(inteiro['sprints']), sorted([self.s1.pk, self.s2.pk]))

    def test_o_projeto_do_card_e_visto_da_sprint_do_card(self):
        """É por aqui que a tela sabe que o card entregue está em sprint encerrada."""
        for card, sprint in ((self.entregue, self.s1), (self.pendente, self.s2)):
            projeto = self.api.get(f'/api/cards/{card.pk}/').json()['projeto_detail']
            self.assertEqual(int(projeto['sprint']), sprint.pk, card.nome)
            self.assertEqual(int(projeto['sprint_detail']['id']), sprint.pk, card.nome)

    def test_arquivar_depois_nao_tira_o_projeto_da_sprint_encerrada(self):
        Project.objects.filter(pk=self.projeto.pk).update(arquivado=True)
        pacote = self.api.get(f'/api/sprints/{self.s1.pk}/bundle/').json()
        self.assertEqual(len(pacote['projects']), 1)
        self.assertEqual(self.api.get(f'/api/sprints/{self.s2.pk}/bundle/').json()['projects'], [])

    def test_a_lista_de_sprints_do_projeto_deixa_de_fora_onde_ele_estava_arquivado(self):
        def sprints():
            linhas = self.api.get('/api/projects/?arquivado=all').json()['results']
            return sorted(linhas[0]['sprints'])

        Project.objects.filter(pk=self.projeto.pk).update(arquivado=True)
        self.assertEqual(sprints(), [self.s1.pk])
        ProjetoSprint.objects.filter(sprint=self.s1).update(arquivado=True)
        Project.objects.filter(pk=self.projeto.pk).update(arquivado=False)
        self.assertEqual(sprints(), [self.s2.pk])

    def test_apagar_a_sprint_nova_nao_apaga_o_projeto(self):
        Sprint.objects.get(pk=self.s2.pk).delete()
        self.projeto.refresh_from_db()
        self.assertEqual(self.projeto.sprint_id, self.s1.pk)
        self.assertEqual(
            set(Card.objects.values_list('nome', flat=True)), {'Entregue'})

    def test_pendencia_de_projeto_que_ja_esta_adiante_tambem_anda(self):
        """Reabriu um card na sprint atual de um projeto já planejado para depois:
        a virada tem de levar o card, sem puxar o projeto de volta."""
        em = lambda dias: timezone.now() + dt.timedelta(days=dias)
        s3, s4 = self._sprint('S3', em(14), em(20)), self._sprint('S4', em(21), em(28))
        projeto = Project.objects.create(nome='Adiantado', sprint=s4, setor=self.setor)
        ProjetoSprint.registrar(projeto, self.s2.pk)
        card = Card.objects.create(
            nome='Voltou', projeto=projeto, status=CardStatus.EM_DESENVOLVIMENTO,
            criado_por=self.admin)
        Card.objects.filter(pk=card.pk).update(sprint=self.s2)

        finalizar_sprint_replicacao(Sprint.objects.get(pk=self.s2.pk), criado_por_user=self.admin)

        self.assertEqual(self._sprint_de(card), s3.pk)
        projeto.refresh_from_db()
        self.assertEqual(projeto.sprint_id, s4.pk)
        self.assertIn(projeto.pk, [r['projeto_id'] for r in ProjetoSprint.projetos_de([s3.pk])])

    def test_emprestar_uma_sprint_nao_empresta_as_outras(self):
        """O projeto é um só em todas as sprints: o empréstimo da sprint não
        pode abrir os cards que o mesmo projeto tem nas demais."""
        from apps.accounts.models import UserSetor
        from apps.accounts.scoping import nivel_de_acesso, scope_cards
        from apps.projects.models import SprintCompartilhamento

        outro = SetorCatalogo.objects.create(codename='setor_ps2', nome='De fora')
        visita = User.objects.create_user('visita_ps', password='x')
        UserSetor.objects.create(user=visita, setor=outro)
        SprintCompartilhamento.objects.create(sprint=self.s1, setor=outro)

        with self.settings(SETOR_SCOPING_ENABLED=True):
            self.assertEqual(
                [c.nome for c in scope_cards(Card.objects.all(), visita)], ['Entregue'])
            self.assertIsNotNone(nivel_de_acesso(visita, Card.objects.get(pk=self.entregue.pk)))
            self.assertIsNone(nivel_de_acesso(visita, Card.objects.get(pk=self.pendente.pk)))

    def test_criar_um_projeto_que_ja_existe_traz_o_mesmo(self):
        s3 = self._sprint('S3', timezone.now() + dt.timedelta(days=14),
                          timezone.now() + dt.timedelta(days=20))
        r = self.api.post('/api/projects/', {'nome': ' p ', 'sprint': s3.pk}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(int(r.json()['id']), self.projeto.pk)
        self.assertEqual(Project.objects.count(), 1)
        self.projeto.refresh_from_db()
        # A sprint em andamento continua sendo onde ele está; a S3 é planejada.
        self.assertEqual(self.projeto.sprint_id, self.s2.pk)
        self.assertEqual(self.projeto.descricao, 'antes')
        self.assertEqual(self._sprint_de(self.pendente), self.s2.pk)

        # Card criado na tela da sprint planejada nasce nela; sem dizer, na atual.
        def novo_card(**extra):
            card = Card.objects.create(
                nome='n', projeto=self.projeto, status=CardStatus.A_DESENVOLVER,
                criado_por=self.admin, **extra)
            return card.sprint_id

        self.assertEqual(novo_card(sprint=s3), s3.pk)
        self.assertEqual(novo_card(), self.s2.pk)

    def test_card_pela_api_nasce_na_sprint_pedida_so_se_o_projeto_esta_nela(self):
        s3 = self._sprint('S3', timezone.now() + dt.timedelta(days=14),
                          timezone.now() + dt.timedelta(days=20))
        # Projeto de sistema dispensa os campos do card, que nao sao o assunto aqui.
        Project.objects.filter(pk=self.projeto.pk).update(is_system=True)
        dados = {'nome': 'n', 'projeto': self.projeto.pk, 'status': 'a_desenvolver', 'na_sprint': s3.pk}
        self.assertEqual(self.api.post('/api/cards/', dados, format='json').status_code, 400)
        ProjetoSprint.registrar(self.projeto, s3.pk)
        r = self.api.post('/api/cards/', dados, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(self._sprint_de(Card(pk=r.json()['id'])), s3.pk)
        dados['na_sprint'] = self.s1.pk  # encerrada
        self.assertEqual(self.api.post('/api/cards/', dados, format='json').status_code, 400)

    def _arquivar_com_entrega_na_sprint_atual(self):
        Card.objects.filter(pk=self.pendente.pk).update(
            status=CardStatus.FINALIZADO, finalizado_em=timezone.now())
        r = self.api.post('/api/projects/bulk-archive/', {'ids': [self.projeto.pk]}, format='json')
        self.assertEqual(r.json()['arquivados'], 1, r.content)
        self.projeto.refresh_from_db()

    def test_arquivado_continua_na_sprint_aberta_pelo_que_entregou_nela(self):
        from apps.projects.historico_sprint import cards_fora_do_arquivo

        self._arquivar_com_entrega_na_sprint_atual()

        pacote = self.api.get(f'/api/sprints/{self.s2.pk}/bundle/').json()
        self.assertEqual([int(p['id']) for p in pacote['projects']], [self.projeto.pk])
        self.assertEqual([c['nome'] for c in pacote['cards']], ['Pendente'])
        linha = self.api.get('/api/projects/?arquivado=all').json()['results'][0]
        self.assertIn(self.s2.pk, linha['sprints'])
        self.assertTrue(Card.objects.filter(
            pk__in=cards_fora_do_arquivo(), sprint=self.s2).exists())
        resumo = self.api.get('/api/dashboard/resumo/').json()
        self.assertEqual(resumo['cards']['entregues_total'], 2)

    def test_arquivado_com_entrega_fica_no_historico_e_nao_segue(self):
        self._arquivar_com_entrega_na_sprint_atual()
        s3 = self._sprint('S3', timezone.now() + dt.timedelta(days=14),
                          timezone.now() + dt.timedelta(days=20))

        finalizar_sprint_replicacao(Sprint.objects.get(pk=self.s2.pk), criado_por_user=self.admin)

        self.assertFalse(ProjetoSprint.objects.get(sprint=self.s2, projeto=self.projeto).arquivado)
        self.assertFalse(ProjetoSprint.objects.filter(sprint=s3, projeto=self.projeto).exists())
        self.assertEqual(
            len(self.api.get(f'/api/sprints/{self.s2.pk}/bundle/').json()['projects']), 1)

    def test_projeto_arquivado_nao_recebe_card_nem_reabre(self):
        self._arquivar_com_entrega_na_sprint_atual()

        r = self.api.post('/api/cards/', {
            'nome': 'Novo', 'projeto': self.projeto.pk, 'status': 'a_desenvolver'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('arquivado', str(r.json()).lower())
        r = self.api.patch(f'/api/cards/{self.pendente.pk}/',
                           {'status': 'em_desenvolvimento'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('arquivado', str(r.json()).lower())

    def test_o_painel_conta_so_os_cards_das_sprints_em_andamento(self):
        """O projeto é um só: a pendência presa numa sprint antiga não entra."""
        Card.objects.filter(pk=self.entregue.pk).update(status=CardStatus.EM_DESENVOLVIMENTO)
        resumo = self.api.get('/api/dashboard/resumo/').json()
        self.assertEqual(resumo['cards']['em_desenvolvimento'], 1)

    def test_o_projeto_segue_ate_ser_arquivado(self):
        """PRD RF9: concluído também segue; arquivado fica onde está."""
        s3 = self._sprint('S3', timezone.now() + dt.timedelta(days=14),
                          timezone.now() + dt.timedelta(days=20))
        pronto = Project.objects.create(
            nome='Pronto', sprint=self.s2, setor=self.setor, status='entregue')
        guardado = Project.objects.create(
            nome='Guardado', sprint=self.s2, setor=self.setor, arquivado=True)
        finalizar_sprint_replicacao(Sprint.objects.get(pk=self.s2.pk), criado_por_user=self.admin)
        pronto.refresh_from_db()
        guardado.refresh_from_db()
        self.assertEqual((pronto.sprint_id, guardado.sprint_id), (s3.pk, self.s2.pk))

    def test_nao_arquiva_com_card_em_aberto_e_desarquivar_volta_na_sprint_atual(self):
        def chamar(acao):
            r = self.api.post(f'/api/projects/{acao}/', {'ids': [self.projeto.pk]}, format='json')
            self.assertEqual(r.status_code, 200, r.content)
            return r.json()

        self.assertEqual(chamar('bulk-archive')['com_cards_em_aberto'], ['P'])
        self.assertFalse(Project.objects.get(pk=self.projeto.pk).arquivado)

        # O entregue na sprint encerrada não impede; o pendente, concluído, libera.
        Card.objects.filter(pk=self.pendente.pk).update(status=CardStatus.FINALIZADO)
        self.assertEqual(chamar('bulk-archive')['arquivados'], 1)

        Sprint.objects.filter(pk=self.s2.pk).update(
            data_inicio=timezone.now() - dt.timedelta(days=9),
            fechamento_em=timezone.now() - dt.timedelta(hours=1), finalizada=True)
        s3 = self._sprint('S3', timezone.now() - dt.timedelta(minutes=30),
                          timezone.now() + dt.timedelta(days=7))
        chamar('bulk-unarchive')
        self.assertEqual(Project.objects.get(pk=self.projeto.pk).sprint_id, s3.pk)

    def test_apagar_a_unica_sprint_do_projeto_apaga_o_projeto(self):
        outro = Project.objects.create(nome='So na S2', sprint=self.s2, setor=self.setor)
        Sprint.objects.get(pk=self.s2.pk).delete()
        self.assertFalse(Project.objects.filter(pk=outro.pk).exists())
