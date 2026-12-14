"""RF1 do PRD de dez/2026: campos novos do card e a regra de quando são exigidos.

A regra (ver `campos_novos`): card NOVO criado por pessoa exige os cinco campos;
card existente só os exige quando o salvamento o deixa numa coluna em que ele é
TRABALHADO (Em Desenvolvimento, Parado, Em Homologação); "A Desenvolver",
Finalizado e Inviabilizado ficam livres; projeto de SISTEMA é isento.

Cada regra é afirmada nos dois sentidos (exige E dispensa), porque um teste só do
lado "exige" passa igualmente bem numa API que recusa tudo.
"""
import datetime as dt
from unittest import mock

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import SetorCatalogo
from apps.formularios import portal_catalogo as pc

from .models import (AREAS_ATUAIS, PRIORIDADE_PESO, PRIORIDADES_ATUAIS,
                     TIPOS_ATUAIS, Card, CardArea, CardStatus, CardType,
                     Priority, Project, Sprint)

User = get_user_model()

COMPLETO = {
    'prioridade': 'urgente', 'area': 'painel', 'tipo': 'novo_painel',
    'solicitante_id': 'transformacao-digital', 'contato_id': 'c1',
}
CONTATO = {'id': 'c1', 'nome': 'Mariana Costa', 'setor': 'Fiscal'}


def _contato_valido(valor_id):
    return CONTATO if valor_id == 'c1' else None


class _Base(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username='rf1_admin', email='rf1@example.com', password='x' * 12)
        self.setor = SetorCatalogo.objects.create(codename='rf1_tec', nome='Tec RF1')
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='Sprint RF1', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.projeto = Project.objects.create(nome='Projeto RF1', sprint=self.sprint)
        self.sistema = Project.objects.create(
            nome='Sugestões RF1', sprint=self.sprint, is_system=True)
        self.client.force_authenticate(self.admin)

        for alvo, efeito in (('contato_valido', _contato_valido),):
            p = mock.patch.object(pc, alvo, side_effect=efeito)
            p.start()
            self.addCleanup(p.stop)

    def _criar(self, projeto=None, **campos):
        corpo = {'nome': 'Card RF1', 'projeto': (projeto or self.projeto).pk, **campos}
        return self.client.post('/api/cards/', corpo, format='json')

    def _legado(self, status=CardStatus.A_DESENVOLVER, projeto=None, **extra):
        """Card ANTIGO: valores legados e sem solicitante/contato, criado pelo ORM
        (que é como eles existem hoje no banco)."""
        return Card.objects.create(
            nome='Card antigo', projeto=projeto or self.projeto, status=status,
            prioridade=Priority.ALTA, area=CardArea.BACKEND, tipo=CardType.OTIMIZACAO_PROCESSO,
            **extra)

    def _patch(self, card, **corpo):
        return self.client.patch(f'/api/cards/{card.pk}/', corpo, format='json')


class CriacaoTests(_Base):

    def test_card_novo_completo_e_criado_com_os_nomes_gravados_pelo_servidor(self):
        r = self._criar(**COMPLETO)
        self.assertEqual(r.status_code, 201, r.content)
        card = Card.objects.get(pk=r.json()['id'])
        self.assertEqual(card.solicitante_nome, 'Transformação Digital')
        self.assertEqual((card.contato_nome, card.contato_setor), ('Mariana Costa', 'Fiscal'))

    def test_card_novo_sem_os_campos_e_recusado_apontando_cada_um(self):
        r = self._criar()
        self.assertEqual(r.status_code, 400, r.content)
        self.assertEqual(set(r.json()),
                         {'prioridade', 'area', 'tipo', 'solicitante_id', 'contato_id'})

    def test_card_novo_com_valor_legado_e_recusado(self):
        for campo, legado in (('prioridade', 'absoluta'), ('area', 'backend'),
                              ('tipo', 'teste_software')):
            r = self._criar(**{**COMPLETO, campo: legado})
            self.assertEqual(r.status_code, 400, (campo, r.content))
            self.assertIn(campo, r.json())

    def test_projeto_de_sistema_e_isento(self):
        """O lado que dispensa: o card que o sistema gera não tem quem escolha."""
        r = self._criar(projeto=self.sistema)
        self.assertEqual(r.status_code, 201, r.content)

    def test_o_nome_do_solicitante_nao_vem_do_cliente(self):
        r = self._criar(**COMPLETO, solicitante_nome='Inventado', contato_nome='Outro')
        self.assertEqual(r.status_code, 201, r.content)
        card = Card.objects.get(pk=r.json()['id'])
        self.assertEqual(card.solicitante_nome, 'Transformação Digital')
        self.assertEqual(card.contato_nome, 'Mariana Costa')

    def test_id_inexistente_de_solicitante_ou_contato_e_recusado(self):
        for campo, msg in (('solicitante_id', 'inválido'), ('contato_id', 'inválido')):
            with mock.patch.object(pc, 'solicitante_valido', return_value=None):
                r = self._criar(**{**COMPLETO, campo: 'nao-existe'})
            self.assertEqual(r.status_code, 400, (campo, r.content))
            self.assertIn(msg, r.json()[campo][0])


class RegraDeColunaTests(_Base):

    def test_card_antigo_em_a_desenvolver_fica_livre(self):
        card = self._legado()
        self.assertEqual(self._patch(card, nome='Só renomeei').status_code, 200)
        self.assertEqual(self._patch(card, descricao='texto').status_code, 200)

    def test_arrastar_card_antigo_para_coluna_de_trabalho_exige_os_campos(self):
        for status in ('em_desenvolvimento', 'parado_pendencias', 'em_homologacao'):
            card = self._legado()
            r = self._patch(card, status=status)
            self.assertEqual(r.status_code, 400, (status, r.content))
            self.assertIn('prioridade', r.json())
            card.refresh_from_db()
            self.assertEqual(card.status, CardStatus.A_DESENVOLVER)

    def test_com_os_campos_o_card_antigo_vai_para_a_coluna_de_trabalho(self):
        card = self._legado()
        r = self._patch(card, status='em_desenvolvimento', **COMPLETO)
        self.assertEqual(r.status_code, 200, r.content)
        card.refresh_from_db()
        self.assertEqual((card.status, card.prioridade, card.solicitante_nome),
                         ('em_desenvolvimento', 'urgente', 'Transformação Digital'))

    def test_card_ja_completo_edita_outros_campos_sem_reenviar_os_novos(self):
        card = self._legado()
        self._patch(card, status='em_desenvolvimento', **COMPLETO)
        r = self._patch(card, nome='Renomeado depois')
        self.assertEqual(r.status_code, 200, r.content)

    def test_card_em_coluna_de_trabalho_com_valor_legado_pede_reclassificacao(self):
        """"Na hora em que forem desenvolvidos": quem mexe num card que já está em
        desenvolvimento com valor antigo tem de reclassificá-lo."""
        card = self._legado(status=CardStatus.EM_DESENVOLVIMENTO)
        r = self._patch(card, nome='Mexi')
        self.assertEqual(r.status_code, 400, r.content)

    def test_finalizado_e_inviabilizado_nao_exigem_nada(self):
        for status in (CardStatus.FINALIZADO, CardStatus.INVIABILIZADO):
            card = self._legado(status=status)
            self.assertEqual(self._patch(card, nome='Ajuste').status_code, 200, status)

    def test_projeto_de_sistema_nao_exige_nem_na_coluna_de_trabalho(self):
        card = self._legado(projeto=self.sistema)
        r = self._patch(card, status='em_desenvolvimento')
        self.assertEqual(r.status_code, 200, r.content)

    def test_salvar_sem_mexer_em_solicitante_nao_depende_do_portal(self):
        card = self._legado()
        self._patch(card, status='em_desenvolvimento', **COMPLETO)
        with mock.patch.object(pc, 'contato_valido', side_effect=pc.CatalogoIndisponivel), \
                mock.patch.object(pc, 'solicitante_valido', side_effect=pc.CatalogoIndisponivel):
            # O id vai junto, igual ao que já está gravado: o Portal não é consultado.
            r = self._patch(card, nome='Com o Portal fora', solicitante_id='transformacao-digital',
                            contato_id='c1')
        self.assertEqual(r.status_code, 200, r.content)

    def test_trocar_o_contato_com_o_portal_fora_e_sem_lista_da_erro_claro(self):
        card = self._legado()
        self._patch(card, status='em_desenvolvimento', **COMPLETO)
        with mock.patch.object(pc, 'contato_valido', side_effect=pc.CatalogoIndisponivel):
            r = self._patch(card, contato_id='outro')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('Portal', r.json()['contato_id'][0])


class DatasPrevistasTests(_Base):

    def test_fim_antes_do_inicio_e_recusado(self):
        r = self._criar(**COMPLETO, data_inicio_prevista='2026-12-20', data_fim_prevista='2026-12-10')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('data_fim_prevista', r.json())

    def test_datas_validas_e_prazo_do_solicitante_sao_gravados(self):
        r = self._criar(**COMPLETO, data_inicio_prevista='2026-12-10',
                        data_fim_prevista='2026-12-20', prazo_solicitante='2026-12-22')
        self.assertEqual(r.status_code, 201, r.content)
        corpo = r.json()
        self.assertEqual((corpo['data_inicio_prevista'], corpo['data_fim_prevista'],
                          corpo['prazo_solicitante']),
                         ('2026-12-10', '2026-12-20', '2026-12-22'))

    def test_as_datas_previstas_sao_opcionais(self):
        self.assertEqual(self._criar(**COMPLETO).status_code, 201)

    def test_o_banco_tambem_barra_fim_antes_do_inicio(self):
        """A API não é a única que grava (admin, script, virada de sprint)."""
        with self.assertRaises(IntegrityError), transaction.atomic():
            Card.objects.create(
                nome='X', projeto=self.projeto,
                data_inicio_prevista=dt.date(2026, 12, 20), data_fim_prevista=dt.date(2026, 12, 10))


class ListasDoPrdTests(_Base):
    """Guardas contra a PRÓXIMA mudança: valor novo de enum sem decisão."""

    def test_quantidades_batem_com_o_prd(self):
        self.assertEqual((len(PRIORIDADES_ATUAIS), len(AREAS_ATUAIS), len(TIPOS_ATUAIS)), (4, 6, 14))

    def test_toda_prioridade_tem_peso_de_ordenacao(self):
        """Prioridade nova sem peso cairia no fim da lista em silêncio (era assim:
        cada tela tinha o seu dicionário e valor desconhecido virava 99)."""
        faltando = [p for p in Priority if p not in PRIORIDADE_PESO]
        self.assertEqual(faltando, [])

    def test_os_valores_atuais_existem_nos_enums_e_cabem_no_campo(self):
        for atuais, enum, campo in (
            (PRIORIDADES_ATUAIS, Priority, 'prioridade'),
            (AREAS_ATUAIS, CardArea, 'area'),
            (TIPOS_ATUAIS, CardType, 'tipo'),
        ):
            limite = Card._meta.get_field(campo).max_length
            for valor in atuais:
                self.assertIn(valor, enum)
                self.assertLessEqual(len(valor.value), limite, valor)

    def test_valores_legados_continuam_legiveis(self):
        """O PRD manda não mexer em card antigo: o rótulo dele tem de continuar saindo."""
        card = self._legado(status=CardStatus.FINALIZADO)
        corpo = self.client.get(f'/api/cards/{card.pk}/').json()
        self.assertEqual((corpo['prioridade_display'], corpo['area_display']), ('Alta', 'Backend'))


class PrazoDoSolicitanteTests(_Base):
    """O prazo é preenchido na criação por quem cria; depois só muda com a permissão
    `edit_prazo_solicitante` (supervisor e admin por padrão). Autorização por
    permissão, nunca por nome de cargo."""

    def setUp(self):
        super().setUp()
        from apps.accounts.models import Cargo
        # Cargo próprio do teste: o banco de teste não herda os cargos de produção.
        Cargo.objects.get_or_create(
            codename='dev_rf1', defaults={
                'nome': 'Dev RF1',
                'permissoes_padrao': ['view_content', 'manage_others_cards']})
        self.dev = User.objects.create_user(
            username='rf1_dev', email='dev@example.com', password='x' * 12,
            role='dev_rf1', setor=self.setor)

    def _card_com_prazo(self):
        r = self._criar(**COMPLETO, prazo_solicitante='2026-12-22')
        self.assertEqual(r.status_code, 201, r.content)
        return Card.objects.get(pk=r.json()['id'])

    def test_quem_nao_tem_a_permissao_cria_o_card_com_o_prazo(self):
        self.client.force_authenticate(self.dev)
        r = self._criar(**COMPLETO, prazo_solicitante='2026-12-22')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['prazo_solicitante'], '2026-12-22')

    def test_quem_nao_tem_a_permissao_nao_altera_depois(self):
        card = self._card_com_prazo()
        self.client.force_authenticate(self.dev)
        r = self._patch(card, prazo_solicitante='2026-12-30')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('prazo_solicitante', r.json())
        card.refresh_from_db()
        self.assertEqual(card.prazo_solicitante, dt.date(2026, 12, 22))

    def test_reenviar_o_mesmo_prazo_nao_conta_como_alteracao(self):
        """O formulário devolve o card inteiro; o prazo igual não pode travar quem edita outro campo."""
        card = self._card_com_prazo()
        self.client.force_authenticate(self.dev)
        r = self._patch(card, prazo_solicitante='2026-12-22', nome='Outro nome')
        self.assertEqual(r.status_code, 200, r.content)

    def test_quem_tem_a_permissao_altera(self):
        card = self._card_com_prazo()
        r = self._patch(card, prazo_solicitante='2026-12-30')  # admin
        self.assertEqual(r.status_code, 200, r.content)
        card.refresh_from_db()
        self.assertEqual(card.prazo_solicitante, dt.date(2026, 12, 30))

    def test_permissao_concedida_por_cargo_vale_sem_depender_do_nome(self):
        from apps.accounts.models import Cargo
        Cargo.objects.create(
            codename='coordenacao_rf1', nome='Coordenação RF1',
            permissoes_padrao=['edit_prazo_solicitante', 'manage_others_cards', 'view_content'])
        card = self._card_com_prazo()
        coord = User.objects.create_user(
            username='rf1_coord', email='coord@example.com', password='x' * 12,
            role='coordenacao_rf1', setor=self.setor)
        self.client.force_authenticate(coord)
        self.assertEqual(self._patch(card, prazo_solicitante='2026-12-31').status_code, 200)

    def test_o_supervisor_recebe_a_permissao_do_catalogo(self):
        from apps.accounts.models import Cargo
        sup = Cargo.objects.filter(codename='supervisor').first()
        if sup is None:
            self.skipTest('cargo supervisor não semeado neste banco de teste')
        self.assertIn('edit_prazo_solicitante', sup.permissoes_padrao)
