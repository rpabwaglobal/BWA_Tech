"""RF3 do PRD de dez/2026: log de mudanças do card, imutável.

O teste que mais importa é `test_nenhum_campo_novo_do_card_escapa_do_log`: ele
compara o modelo inteiro contra o que o log decide cobrir, e falha quando alguém
acrescenta um campo ao Card sem decidir se ele é auditado.
"""
import datetime as dt
import importlib
from unittest import mock

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.db import DatabaseError, connection, transaction
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Cargo, SetorCatalogo

from . import log_mudancas
from .models import (Card, CardLog, CardLogEventType, CardMudanca, CardStatus,
                     LogImutavelError, Priority, Project, Sprint)

User = get_user_model()


class _Base(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username='rf3_admin', email='rf3@example.com', password='x' * 12,
            first_name='Ana', last_name='Admin')
        self.setor = SetorCatalogo.objects.create(codename='rf3_tec', nome='Tec RF3')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='Sprint RF3', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.projeto = Project.objects.create(nome='Projeto RF3', sprint=self.sprint)
        self.outro = Project.objects.create(nome='Outro RF3', sprint=self.sprint)
        self.card = Card.objects.create(nome='Card RF3', projeto=self.projeto,
                                        prioridade=Priority.ALTA)
        # O que a criação gravou não interessa aos testes de ALTERAÇÃO.
        self.criacao = CardMudanca.objects.filter(card_pk=self.card.pk).count()

    def novas(self):
        return list(CardMudanca.objects.filter(card_pk=self.card.pk)
                    .order_by('id')[self.criacao:])

    def salvar(self, usuario=None, **campos):
        card = Card.objects.get(pk=self.card.pk)
        for k, v in campos.items():
            setattr(card, k, v)
        if usuario:
            card._request_user = usuario
        card.save()
        return card


class CoberturaTests(_Base):
    def test_nenhum_campo_novo_do_card_escapa_do_log(self):
        """Cada coluna do Card ou é coberta por um campo do log, ou está na lista
        de ignorados COM motivo. Campo novo sem decisão derruba este teste."""
        cobertos = set().union(*(c for _, c, _ in log_mudancas.CAMPOS.values()))
        cobertos |= set(log_mudancas.IGNORADOS)
        todos = {f.name for f in Card._meta.concrete_fields}
        self.assertEqual(
            todos - cobertos, set(),
            'Campo(s) do Card sem decisão no log de mudanças: decida em '
            '`log_mudancas.CAMPOS` (auditado) ou `IGNORADOS` (com motivo).')
        # e o contrário: nada coberto que não exista mais no modelo
        self.assertEqual(cobertos - todos, set())


class CapturaTests(_Base):
    def test_mudar_um_campo_grava_uma_linha_com_antes_e_depois(self):
        self.salvar(usuario=self.admin, nome='Novo nome')
        (linha,) = self.novas()
        self.assertEqual((linha.campo, linha.valor_anterior, linha.valor_novo),
                         ('nome', 'Card RF3', 'Novo nome'))
        self.assertEqual(linha.usuario_pk, self.admin.pk)
        self.assertEqual(linha.usuario_nome, 'Ana Admin')
        self.assertEqual(linha.acao, 'alteracao')

    def test_salvar_sem_mudar_nada_nao_grava_nada(self):
        self.salvar(usuario=self.admin)
        self.assertEqual(self.novas(), [])

    def test_varios_campos_viram_varias_linhas(self):
        self.salvar(nome='Outro', status=CardStatus.EM_DESENVOLVIMENTO)
        self.assertEqual({l.campo for l in self.novas()} >= {'nome', 'status'}, True)

    def test_chave_estrangeira_mostra_o_nome_e_nao_o_id(self):
        self.salvar(responsavel=self.admin)
        l = next(x for x in self.novas() if x.campo == 'responsavel')
        self.assertEqual((l.valor_anterior, l.valor_novo), ('', 'Ana Admin'))
        self.salvar(projeto=self.outro)
        l = next(x for x in self.novas() if x.campo == 'projeto')
        self.assertEqual((l.valor_anterior, l.valor_novo), ('Projeto RF3', 'Outro RF3'))

    def test_escolha_mostra_o_rotulo(self):
        self.salvar(status=CardStatus.PARADO_PENDENCIAS)
        l = next(x for x in self.novas() if x.campo == 'status')
        self.assertEqual(l.valor_novo, 'Parado por Pendências')

    def test_tipo_de_data_real_previsto_e_o_prazo_sem_tipo(self):
        self.salvar(data_inicio_prevista=dt.date(2026, 12, 14),
                    data_fim_prevista=dt.date(2026, 12, 18),
                    prazo_solicitante=dt.date(2026, 12, 22))
        por_campo = {l.campo: l for l in self.novas()}
        self.assertEqual(por_campo['data_inicio_prevista'].tipo_data, 'prevista')
        self.assertEqual(por_campo['data_fim_prevista'].tipo_data, 'prevista')
        self.assertEqual(por_campo['prazo_solicitante'].tipo_data, '')
        self.assertEqual(por_campo['prazo_solicitante'].valor_novo, '22/12/2026')
        self.salvar(status=CardStatus.EM_DESENVOLVIMENTO,
                    data_inicio=timezone.now())
        self.assertEqual(
            next(x for x in self.novas() if x.campo == 'data_inicio').tipo_data, 'real')

    def test_solicitante_e_contato_sao_um_campo_cada(self):
        self.salvar(solicitante_id='fiscal', solicitante_nome='Fiscal',
                    contato_id='c1', contato_nome='Mariana', contato_setor='Fiscal')
        campos = [l.campo for l in self.novas()]
        self.assertEqual(campos.count('solicitante'), 1)
        self.assertEqual(campos.count('contato'), 1)
        self.assertEqual(next(l for l in self.novas() if l.campo == 'contato').valor_novo,
                         'Mariana · Fiscal')

    def test_update_fields_so_registra_o_que_foi_persistido(self):
        card = Card.objects.get(pk=self.card.pk)
        card.nome = 'Só este'
        card.descricao = 'Este não vai para o banco'
        card.save(update_fields=['nome'])
        self.assertEqual([l.campo for l in self.novas()], ['nome'])

    def test_criacao_registra_so_os_campos_preenchidos(self):
        campos = {l.campo for l in CardMudanca.objects.filter(card_pk=self.card.pk)}
        self.assertIn('nome', campos)
        self.assertIn('prioridade', campos)
        self.assertNotIn('descricao', campos)
        self.assertEqual(
            CardMudanca.objects.filter(card_pk=self.card.pk, campo='nome').first().motivo,
            'Criação do card')

    def test_motivo_acao_e_aprovador_transitorios_vao_para_a_linha(self):
        card = Card.objects.get(pk=self.card.pk)
        card.nome = 'Com motivo'
        card._log_motivo = 'Pedido do solicitante'
        card._log_acao = 'aprovacao'
        card._log_aprovado_por = 'Automático'
        card.save()
        (l,) = self.novas()
        self.assertEqual((l.motivo, l.acao, l.aprovado_por),
                         ('Pedido do solicitante', 'aprovacao', 'Automático'))

    def test_sem_usuario_a_autoria_e_sistema(self):
        self.salvar(nome='Pelo sistema')
        self.assertEqual(self.novas()[0].usuario_nome, 'Sistema')

    def test_escrita_em_massa_do_kanban_tambem_registra(self):
        from .views import _move_project_cards_status
        _move_project_cards_status(
            self.projeto, CardStatus.A_DESENVOLVER, CardStatus.EM_DESENVOLVIMENTO,
            user=self.admin)
        (l,) = [x for x in self.novas() if x.campo == 'status']
        self.assertEqual((l.valor_anterior, l.valor_novo, l.usuario_nome),
                         ('A Desenvolver', 'Em Desenvolvimento', 'Ana Admin'))
        self.assertIn('em massa', l.motivo)


class ImutabilidadeTests(_Base):
    """Imutável nas três camadas: instância, queryset e BANCO (gatilho)."""

    def setUp(self):
        super().setUp()
        self.salvar(nome='Para o log')
        self.linha = self.novas()[0]

    def test_instancia_nao_edita_nem_apaga(self):
        self.linha.motivo = 'adulterado'
        with self.assertRaises(LogImutavelError):
            self.linha.save()
        with self.assertRaises(LogImutavelError):
            self.linha.delete()

    def test_queryset_nao_edita_nem_apaga_em_massa(self):
        qs = CardMudanca.objects.filter(card_pk=self.card.pk)
        with self.assertRaises(LogImutavelError):
            qs.update(motivo='x')
        with self.assertRaises(LogImutavelError):
            qs.delete()
        with self.assertRaises(LogImutavelError):
            qs.bulk_update([self.linha], ['motivo'])

    def test_o_banco_barra_update_e_delete_em_sql_cru(self):
        """É o que protege do /admin, do shell e de qualquer script: sem o gatilho
        da migração 0071, os testes de cima passariam e o log seria editável."""
        for sql in ("UPDATE projects_cardmudanca SET motivo = 'x'",
                    "DELETE FROM projects_cardmudanca"):
            with self.assertRaises(DatabaseError):
                with transaction.atomic(), connection.cursor() as c:
                    c.execute(sql)
        self.assertTrue(CardMudanca.objects.filter(pk=self.linha.pk, motivo='').exists())

    def test_apagar_o_card_ou_o_usuario_nao_apaga_o_log(self):
        autor = User.objects.create_user(username='rf3_autor', password='x' * 12,
                                         first_name='Bia', last_name='Autora')
        self.salvar(usuario=autor, nome='Pelo autor')
        pk = self.card.pk  # `delete()` zera o pk da instância
        antes = CardMudanca.objects.filter(card_pk=pk).count()
        autor.delete()
        self.card.delete()
        self.assertEqual(CardMudanca.objects.filter(card_pk=pk).count(), antes)
        self.assertTrue(CardMudanca.objects.filter(
            card_pk=pk, usuario_nome='Bia Autora').exists())

    def test_o_admin_nao_escreve_no_log(self):
        from django.contrib import admin
        adm = admin.site._registry[CardMudanca]
        self.assertFalse(adm.has_add_permission(None))
        self.assertFalse(adm.has_change_permission(None))
        self.assertFalse(adm.has_delete_permission(None))


class AtomicidadeTests(_Base):
    def test_se_o_log_falha_a_mudanca_do_card_nao_e_gravada(self):
        """Requisito do PRD: mudança e linha de log entram juntas ou nenhuma."""
        with mock.patch.object(log_mudancas.CardMudanca.objects, 'bulk_create',
                               side_effect=RuntimeError('falha no log')):
            with self.assertRaises(RuntimeError):
                self.salvar(nome='Não pode gravar')
        self.assertEqual(Card.objects.get(pk=self.card.pk).nome, 'Card RF3')
        self.assertEqual(self.novas(), [])


class ApiTests(_Base):
    def _url(self):
        return f'/api/cards/{self.card.pk}/log-mudancas/'

    def _usuario(self, perm=None, cargo='rf3_cargo'):
        c = Cargo.objects.create(
            codename=cargo, nome=cargo,
            permissoes_padrao=['view_content'] + ([perm] if perm else []))
        return User.objects.create_user(username=f'u_{cargo}', password='x' * 12, role=cargo)

    def test_quem_tem_a_permissao_le_o_log(self):
        self.salvar(nome='Mudou')
        self.client.force_authenticate(self._usuario('view_card_log', 'com_log'))
        r = self.client.get(self._url())
        self.assertEqual(r.status_code, 200, r.content)
        campos = [x['campo'] for x in r.json()['results']]
        self.assertIn('nome', campos)

    def test_quem_nao_tem_a_permissao_recebe_403(self):
        self.client.force_authenticate(self._usuario(None, 'sem_log'))
        self.assertEqual(self.client.get(self._url()).status_code, 403)

    def test_admin_le_o_log_e_vem_mais_recente_primeiro(self):
        self.salvar(nome='Um')
        self.salvar(nome='Dois')
        self.client.force_authenticate(self.admin)
        nomes = [x['valor_novo'] for x in self.client.get(self._url()).json()['results']
                 if x['campo'] == 'nome']
        self.assertEqual(nomes[:2], ['Dois', 'Um'])

    def test_a_rota_so_aceita_leitura(self):
        self.client.force_authenticate(self.admin)
        for metodo in ('post', 'put', 'patch', 'delete'):
            self.assertEqual(getattr(self.client, metodo)(self._url(), {}).status_code, 405)

    def test_editar_pela_api_grava_a_linha_com_o_autor(self):
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {'nome': 'Pela API'},
                              format='json')
        self.assertEqual(r.status_code, 200, r.content)
        l = CardMudanca.objects.filter(card_pk=self.card.pk, campo='nome').first()
        self.assertEqual((l.valor_novo, l.usuario_pk), ('Pela API', self.admin.pk))


class ImportacaoDoHistoricoTests(_Base):
    def test_importa_uma_vez_e_preserva_data_e_autor(self):
        log = CardLog.objects.create(
            card=self.card, tipo_evento=CardLogEventType.MOVIMENTADO,
            descricao='Antigo: A → B', usuario=self.admin)
        mig = importlib.import_module(
            'apps.projects.migrations.0072_importa_historico_para_o_log_de_mudancas')
        mig.importar(django_apps, None)
        mig.importar(django_apps, None)  # repetir não duplica
        linhas = CardMudanca.objects.filter(origem_cardlog=log.pk)
        self.assertEqual(linhas.count(), 1)
        l = linhas.get()
        self.assertEqual((l.acao, l.valor_novo, l.usuario_nome, l.criado_em),
                         ('historico_importado', 'Antigo: A → B', 'Ana Admin', log.data))
        self.assertTrue(CardLog.objects.filter(pk=log.pk).exists())  # a Timeline segue


class MotivoDeInviabilizacaoTests(_Base):
    """PRD RF1: ao mover para Inviabilizado o motivo é obrigatório e vai para o log."""

    def _patch(self, card, **corpo):
        self.client.force_authenticate(self.admin)
        return self.client.patch(f'/api/cards/{card.pk}/', corpo, format='json')

    def test_sem_motivo_a_api_recusa_e_o_card_nao_muda(self):
        r = self._patch(self.card, status='inviabilizado')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('motivo_inviabilizacao', r.json())
        self.assertEqual(Card.objects.get(pk=self.card.pk).status, CardStatus.A_DESENVOLVER)

    def test_motivo_so_com_espacos_tambem_e_recusado(self):
        r = self._patch(self.card, status='inviabilizado', motivo_inviabilizacao='   ')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Card.objects.get(pk=self.card.pk).status, CardStatus.A_DESENVOLVER)

    def test_com_motivo_inviabiliza_e_o_motivo_vai_para_o_log(self):
        r = self._patch(self.card, status='inviabilizado',
                        motivo_inviabilizacao='  Cliente cancelou o pedido  ')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(Card.objects.get(pk=self.card.pk).status, CardStatus.INVIABILIZADO)
        linha = next(l for l in self.novas() if l.campo == 'status')
        self.assertEqual((linha.valor_anterior, linha.valor_novo, linha.motivo),
                         ('A Desenvolver', 'Inviabilizado', 'Cliente cancelou o pedido'))
        self.assertEqual(linha.usuario_pk, self.admin.pk)

    def test_o_motivo_nao_volta_na_resposta_e_nao_e_coluna_do_card(self):
        r = self._patch(self.card, status='inviabilizado', motivo_inviabilizacao='Motivo X')
        self.assertNotIn('motivo_inviabilizacao', r.json())
        self.assertNotIn('motivo_inviabilizacao', {f.name for f in Card._meta.concrete_fields})

    def test_outras_colunas_nao_pedem_motivo(self):
        # Com os campos do RF1 (Parado por Pendências é coluna de trabalho): o que
        # este teste afirma é que NÃO se pede motivo, e não a regra dos campos.
        Card.objects.filter(pk=self.card.pk).update(
            prioridade='urgente', area='painel', tipo='feature',
            solicitante_id='transformacao-digital', solicitante_nome='Transformação Digital',
            contato_id='c1', contato_nome='Mariana Costa', contato_setor='Fiscal')
        r = self._patch(self.card, status='parado_pendencias')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual([l.motivo for l in self.novas() if l.campo == 'status'], [''])

    def test_projeto_de_sistema_e_isento(self):
        sistema = Project.objects.create(nome='Sistema RF3', sprint=self.sprint, is_system=True)
        card = Card.objects.create(nome='Do fluxo', projeto=sistema)
        r = self._patch(card, status='inviabilizado')
        self.assertEqual(r.status_code, 200, r.content)

    def test_motivo_enviado_sem_mudar_para_inviabilizado_nao_gruda_no_log(self):
        """Um motivo solto, em PATCH que não inviabiliza, não pode contaminar a linha."""
        r = self._patch(self.card, nome='Só renomear', motivo_inviabilizacao='Perdido')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual([l.motivo for l in self.novas()], [''])


class LoteParaInviabilizadoTests(_Base):
    """Movimentação em MASSA para Inviabilizado: um motivo único para o lote.

    Os dois caminhos que movem cards em massa são afirmados: remover uma coluna
    que tem cards (`kanban-config/remove`, com `move_to_key`) e `kanban-config/move-cards`.
    """

    def setUp(self):
        super().setUp()
        from .models import KanbanStage, ProjectKanbanStageConfig
        self.client.force_authenticate(self.admin)
        for ordem, (chave, rotulo) in enumerate((
                ('a_desenvolver', 'A Desenvolver'), ('backlog_x', 'Backlog X'),
                ('inviabilizado', 'Inviabilizado'))):
            etapa, _ = KanbanStage.objects.get_or_create(
                key=chave, projeto=None, defaults={'label': rotulo})
            ProjectKanbanStageConfig.objects.get_or_create(
                project=self.projeto, stage=etapa,
                defaults={'order': ordem, 'stage_key': chave})
        self.c1 = Card.objects.create(nome='Lote 1', projeto=self.projeto, status='backlog_x')
        self.c2 = Card.objects.create(nome='Lote 2', projeto=self.projeto, status='backlog_x')
        self.url_mover = f'/api/projects/{self.projeto.pk}/kanban-config/move-cards/'
        self.url_remover = f'/api/projects/{self.projeto.pk}/kanban-config/remove/'

    def _mover(self, **extra):
        return self.client.post(
            self.url_mover,
            {'from_stage_key': 'backlog_x', 'to_stage_key': 'inviabilizado', **extra},
            format='json')

    def _status(self, *cards):
        return [Card.objects.get(pk=c.pk).status for c in cards]

    def test_mover_em_massa_para_inviabilizado_sem_motivo_e_recusado(self):
        r = self._mover()
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('motivo_inviabilizacao', r.json())
        self.assertEqual(self._status(self.c1, self.c2), ['backlog_x', 'backlog_x'])

    def test_mover_em_massa_com_motivo_inviabiliza_todos_e_grava_o_motivo_em_cada_um(self):
        r = self._mover(motivo_inviabilizacao='  Projeto cancelado  ')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._status(self.c1, self.c2), ['inviabilizado', 'inviabilizado'])
        for card in (self.c1, self.c2):
            linha = CardMudanca.objects.get(card_pk=card.pk, campo='status',
                                            valor_novo='Inviabilizado')
            self.assertEqual(linha.motivo, 'Projeto cancelado')
            self.assertEqual(linha.usuario_pk, self.admin.pk)
            # a Timeline antiga também leva o motivo
            self.assertIn('Projeto cancelado', CardLog.objects.filter(
                card=card, tipo_evento=CardLogEventType.MOVIMENTADO).latest('data').descricao)

    def test_remover_coluna_movendo_para_inviabilizado_tambem_exige_o_motivo(self):
        corpo = {'stage_key': 'backlog_x', 'move_to_key': 'inviabilizado'}
        r = self.client.post(self.url_remover, corpo, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('motivo_inviabilizacao', r.json())
        self.assertEqual(self._status(self.c1, self.c2), ['backlog_x', 'backlog_x'])
        r = self.client.post(self.url_remover,
                             {**corpo, 'motivo_inviabilizacao': 'Coluna extinta'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._status(self.c1, self.c2), ['inviabilizado', 'inviabilizado'])
        self.assertEqual(
            CardMudanca.objects.get(card_pk=self.c1.pk, valor_novo='Inviabilizado').motivo,
            'Coluna extinta')

    def test_outros_destinos_nao_pedem_motivo(self):
        r = self.client.post(
            self.url_mover, {'from_stage_key': 'backlog_x', 'to_stage_key': 'a_desenvolver'},
            format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._status(self.c1, self.c2), ['a_desenvolver', 'a_desenvolver'])
        self.assertTrue(all(
            l.motivo == 'Movimentação em massa de coluna'
            for l in CardMudanca.objects.filter(card_pk=self.c1.pk, campo='status')
            if l.valor_novo == 'A Desenvolver'))

    def test_projeto_de_sistema_e_isento(self):
        from .models import KanbanStage, ProjectKanbanStageConfig
        sistema = Project.objects.create(nome='Sistema Lote', sprint=self.sprint, is_system=True)
        for ordem, chave in enumerate(('backlog_x', 'inviabilizado')):
            etapa = KanbanStage.objects.get(key=chave, projeto=None)
            ProjectKanbanStageConfig.objects.create(
                project=sistema, stage=etapa, order=ordem, stage_key=chave)
        card = Card.objects.create(nome='Do fluxo', projeto=sistema, status='backlog_x')
        r = self.client.post(
            f'/api/projects/{sistema.pk}/kanban-config/move-cards/',
            {'from_stage_key': 'backlog_x', 'to_stage_key': 'inviabilizado'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(Card.objects.get(pk=card.pk).status, 'inviabilizado')
