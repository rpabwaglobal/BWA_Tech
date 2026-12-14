"""Listas do Portal para Solicitante e Contato (RF1 do PRD de dez/2026).

Nenhum teste fala com o Portal de verdade: `_get` é trocado por respostas
montadas aqui. O que se afirma é o COMPORTAMENTO ao redor dele — o que vai para a
tela, o que fica guardado e o que acontece quando o Portal cai.

Os três que mais importam:
- o colaborador sai SEM CPF, data de nascimento e e-mail (o Portal os devolve);
- Portal fora do ar com cópia guardada = a lista continua saindo, marcada como
  desatualizada, em vez de ninguém conseguir criar card;
- a cópia é do BANCO, não da memória — por isso o teste limpa a memória e a lista
  ainda aparece.
"""
import datetime as dt
from unittest import mock

import requests
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import SetorCatalogo

from . import portal_catalogo as pc
from .models import PortalSnapshot
from .portal_disjuntor import PortalIndisponivel

User = get_user_model()


def _pagina(items, proximo=None):
    return {'items': items, 'has_next': proximo is not None, 'next_cursor': proximo,
            'prev_cursor': None}


SETORES_PORTAL = [
    {'uuid': 's1', 'nome': 'CONTÁBIL', 'ativo': True},
    {'uuid': 's2', 'nome': 'TIC', 'ativo': True},
    {'uuid': 's3', 'nome': 'GESTÃO DE GENTE', 'ativo': True},
]

PESSOAS_PORTAL = [
    {'uuid': 'u1', 'nome_completo': 'Mariana Costa Souza', 'nome_exibicao': 'Mariana Costa',
     'email': 'mariana@bwa.global', 'cpf': '111.222.333-44', 'data_nascimento': '1990-01-01',
     'ativo': True, 'setor': {'uuid': 's1', 'nome': 'FISCAL', 'ativo': True}},
    {'uuid': 'u2', 'nome_completo': 'Álvaro Mário Lima', 'nome_exibicao': '',
     'email': 'mario@bwa.global', 'cpf': '555.666.777-88', 'data_nascimento': '1985-05-05',
     'ativo': True, 'setor': {'uuid': 's2', 'nome': 'TIC', 'ativo': True}},
]


def _portal_ok(path, params):
    if 'listar-setores' in path:
        return _pagina(SETORES_PORTAL)
    return _pagina(PESSOAS_PORTAL)


class _Base(TestCase):
    def setUp(self):
        # A memória do Django é do processo e sobrevive entre testes.
        cache.clear()
        self.addCleanup(cache.clear)


class NomeDeSetorTests(TestCase):

    def test_converte_caixa_alta_mantendo_siglas_e_preposicoes(self):
        casos = {
            'CONTÁBIL': 'Contábil',
            'GESTÃO DE GENTE': 'Gestão de Gente',
            'PROJETOS E MARKETING': 'Projetos e Marketing',
            'TIC': 'TIC',
            'BPO FINANCEIRO': 'BPO Financeiro',
            'DE LUXO': 'De Luxo',  # preposição na primeira palavra continua maiúscula
        }
        for entrada, esperado in casos.items():
            self.assertEqual(pc.normalizar_nome_setor(entrada), esperado, entrada)

    def test_nome_ja_em_caixa_mista_nao_e_mexido(self):
        self.assertEqual(pc.normalizar_nome_setor('Transformação Digital'), 'Transformação Digital')
        self.assertEqual(pc.normalizar_nome_setor('iFood Parcerias'), 'iFood Parcerias')


class IdaAoPortalTests(_Base):

    def test_colaborador_sai_sem_cpf_nascimento_e_email(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            itens = pc.obter(pc.COLABORADORES)['itens']
        self.assertEqual(len(itens), 2)
        for c in itens:
            self.assertEqual(set(c), {'id', 'nome', 'setor'})
        # E o que foi GUARDADO também está limpo.
        guardado = PortalSnapshot.objects.get(chave=pc.COLABORADORES).payload
        self.assertNotIn('111.222.333-44', str(guardado))
        self.assertNotIn('mariana@bwa.global', str(guardado))
        self.assertNotIn('1990-01-01', str(guardado))

    def test_usa_nome_de_exibicao_e_cai_no_completo(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            por_id = {c['id']: c for c in pc.obter(pc.COLABORADORES)['itens']}
        self.assertEqual(por_id['u1']['nome'], 'Mariana Costa')
        self.assertEqual(por_id['u2']['nome'], 'Álvaro Mário Lima')
        self.assertEqual(por_id['u1']['setor'], 'Fiscal')  # convertido

    def test_segue_o_cursor_ate_o_fim(self):
        paginas = [_pagina([SETORES_PORTAL[0]], proximo='c2'), _pagina(SETORES_PORTAL[1:])]
        with mock.patch.object(pc, '_get', side_effect=paginas) as get:
            nomes = [s['nome'] for s in pc.obter(pc.SETORES)['itens']]
        self.assertEqual(sorted(nomes), ['Contábil', 'Gestão de Gente', 'TIC'])
        self.assertEqual(get.call_count, 2)
        self.assertEqual(get.call_args_list[1].args[1]['cursor'], 'c2')

    def test_cursor_sem_fim_para_no_teto(self):
        sempre_mais = _pagina([SETORES_PORTAL[0]], proximo='mais')
        with mock.patch.object(pc, '_get', return_value=sempre_mais) as get:
            pc.obter(pc.SETORES)
        self.assertEqual(get.call_count, pc.MAX_PAGINAS)

    def test_segunda_chamada_vem_da_memoria(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok) as get:
            pc.obter(pc.SETORES)
            pc.obter(pc.SETORES)
        self.assertEqual(get.call_count, 1)


class PortalForaDoArTests(_Base):

    def _guardar_copia(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            pc.atualizar(pc.SETORES)
            pc.atualizar(pc.COLABORADORES)
        cache.clear()  # reinício do sistema: a memória some, o banco não
        # A cópia é de HÁ DUAS HORAS: velha o bastante para o sistema tentar o
        # Portal primeiro (uma cópia recente é servida sem ir lá).
        PortalSnapshot.objects.update(
            atualizado_em=timezone.now() - dt.timedelta(hours=2))

    def test_com_copia_a_lista_continua_saindo_marcada_como_desatualizada(self):
        self._guardar_copia()
        with mock.patch.object(pc, '_get', side_effect=requests.ConnectionError):
            lista = pc.obter(pc.SETORES)
        self.assertTrue(lista['desatualizado'])
        self.assertEqual(len(lista['itens']), 3)
        self.assertTrue(lista['atualizado_em'])

    def test_portal_ok_nao_vem_marcado_como_desatualizado(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            self.assertFalse(pc.obter(pc.SETORES)['desatualizado'])

    def test_disjuntor_aberto_vai_direto_para_a_copia(self):
        self._guardar_copia()
        with mock.patch.object(pc, '_get', side_effect=PortalIndisponivel):
            self.assertTrue(pc.obter(pc.COLABORADORES)['desatualizado'])

    def test_resposta_invalida_do_portal_tambem_cai_na_copia(self):
        self._guardar_copia()
        with mock.patch.object(pc, '_get', side_effect=ValueError('json')):
            self.assertTrue(pc.obter(pc.SETORES)['desatualizado'])

    def test_sem_copia_nenhuma_e_erro_claro(self):
        with mock.patch.object(pc, '_get', side_effect=requests.ConnectionError):
            with self.assertRaises(pc.CatalogoIndisponivel):
                pc.obter(pc.SETORES)

    def test_a_cada_sucesso_a_copia_e_regravada_com_a_lista_nova(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            pc.atualizar(pc.SETORES)
        nova = _pagina([{'uuid': 's9', 'nome': 'NOVO SETOR', 'ativo': True}])
        with mock.patch.object(pc, '_get', return_value=nova):
            pc.atualizar(pc.SETORES)
        self.assertEqual(PortalSnapshot.objects.filter(chave=pc.SETORES).count(), 1)
        self.assertEqual(PortalSnapshot.objects.get(chave=pc.SETORES).payload,
                         [{'id': 's9', 'nome': 'Novo Setor'}])


class CopiaRecenteComoCacheTests(_Base):
    """A cópia do banco também é o cache COMPARTILHADO entre processos: a tarefa
    do Celery a regrava, e o servidor web a lê sem ir ao Portal."""

    def test_copia_recente_e_servida_sem_ir_ao_portal(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            pc.atualizar(pc.SETORES)
        cache.clear()  # outro processo: memória vazia, banco com a cópia
        with mock.patch.object(pc, '_get', side_effect=AssertionError('foi ao Portal')):
            lista = pc.obter(pc.SETORES)
        self.assertFalse(lista['desatualizado'])
        self.assertEqual(len(lista['itens']), 3)

    def test_copia_velha_obriga_a_ir_ao_portal(self):
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            pc.atualizar(pc.SETORES)
        PortalSnapshot.objects.update(atualizado_em=timezone.now() - dt.timedelta(hours=3))
        cache.clear()
        nova = _pagina([{'uuid': 's9', 'nome': 'NOVO', 'ativo': True}])
        with mock.patch.object(pc, '_get', return_value=nova) as get:
            lista = pc.obter(pc.SETORES)
        self.assertEqual(get.call_count, 1)
        self.assertEqual([s['nome'] for s in lista['itens']], ['Novo'])


class OpcoesDoFormularioTests(_Base):

    def setUp(self):
        super().setUp()
        patcher = mock.patch.object(pc, '_get', side_effect=_portal_ok)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_solicitante_tem_gestao_fixa_e_setores_do_portal(self):
        r = pc.solicitantes()
        self.assertEqual([g['nome'] for g in r['gestao']], ['Transformação Digital'])
        self.assertEqual([s['nome'] for s in r['setores']], ['Contábil', 'Gestão de Gente', 'TIC'])

    def test_setor_do_catalogo_local_nao_aparece_como_solicitante(self):
        """"Monitoramento de Feedbacks" existe aqui (dono técnico do fluxo de
        feedbacks) mas não é setor do Portal e não pode virar opção."""
        SetorCatalogo.objects.get_or_create(
            codename='monitoramento_feedbacks',
            defaults={'nome': 'Monitoramento de Feedbacks', 'is_system': True})
        r = pc.solicitantes()
        todos = [x['nome'] for x in r['gestao']] + [x['nome'] for x in r['setores']]
        self.assertNotIn('Monitoramento de Feedbacks', todos)

    def test_busca_de_contato_ignora_acento_e_exige_todas_as_palavras(self):
        self.assertEqual([c['nome'] for c in pc.contatos('alvaro')['itens']], ['Álvaro Mário Lima'])
        self.assertEqual([c['nome'] for c in pc.contatos('mario lima')['itens']], ['Álvaro Mário Lima'])
        self.assertEqual(pc.contatos('mario costa')['itens'], [])
        self.assertEqual(pc.contatos('')['total'], 2)

    def test_contatos_paginam_pelo_deslocamento_sem_repetir_nem_perder(self):
        """A tela pede a página seguinte ao rolar a lista: a soma das páginas tem de
        ser a lista inteira, na mesma ordem, e o `total` não muda entre as páginas."""
        todos = [c['id'] for c in pc.contatos('', 50)['itens']]
        self.assertEqual(len(todos), 2)
        p1 = pc.contatos('', 1, 0)
        p2 = pc.contatos('', 1, 1)
        p3 = pc.contatos('', 1, 2)
        self.assertEqual([c['id'] for c in p1['itens']] + [c['id'] for c in p2['itens']], todos)
        self.assertEqual((p1['total'], p2['total']), (2, 2))
        self.assertEqual(p3['itens'], [])  # passou do fim: vazio, sem erro

    def test_deslocamento_negativo_vira_zero(self):
        self.assertEqual(pc.contatos('', 1, -5)['itens'], pc.contatos('', 1, 0)['itens'])

    def test_busca_de_contato_nao_vai_ao_portal_de_novo(self):
        pc.contatos('a')
        with mock.patch.object(pc, '_get', side_effect=AssertionError('foi ao Portal')):
            pc.contatos('ma'); pc.contatos('mar'); pc.contatos('mari')

    def test_valida_ids_escolhidos(self):
        self.assertEqual(pc.solicitante_valido('transformacao-digital'), 'Transformação Digital')
        self.assertEqual(pc.solicitante_valido('s2'), 'TIC')
        self.assertIsNone(pc.solicitante_valido('inexistente'))
        self.assertEqual(pc.contato_valido('u1')['nome'], 'Mariana Costa')
        self.assertIsNone(pc.contato_valido('inexistente'))


class RotasTests(_Base):

    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(
            username='rota_portal', email='rota.portal@example.com',
            password='x' * 12, role='desenvolvedor')
        self.client = APIClient()

    def test_exige_login(self):
        self.assertEqual(self.client.get('/api/portal/solicitantes/').status_code, 401)
        self.assertEqual(self.client.get('/api/portal/contatos/').status_code, 401)

    def test_rotas_devolvem_o_formato_da_tela(self):
        self.client.force_authenticate(self.user)
        with mock.patch.object(pc, '_get', side_effect=_portal_ok):
            r = self.client.get('/api/portal/solicitantes/')
            self.assertEqual(r.status_code, 200)
            self.assertEqual(set(r.json()), {'gestao', 'setores', 'desatualizado', 'atualizado_em'})
            r = self.client.get('/api/portal/contatos/?q=mariana&limite=5')
            self.assertEqual(r.status_code, 200)
            self.assertEqual([c['nome'] for c in r.json()['itens']], ['Mariana Costa'])

    def test_sem_portal_e_sem_copia_responde_503(self):
        self.client.force_authenticate(self.user)
        with mock.patch.object(pc, '_get', side_effect=requests.ConnectionError):
            r = self.client.get('/api/portal/solicitantes/')
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()['reason'], 'portal_catalogo_indisponivel')


class TarefaHorariaTests(_Base):

    def test_uma_lista_que_falha_nao_impede_a_outra(self):
        from .tasks import atualizar_catalogo_portal

        def metade(path, params):
            if 'listar-setores' in path:
                raise requests.ConnectionError
            return _pagina(PESSOAS_PORTAL)

        with mock.patch.object(pc, '_get', side_effect=metade):
            resultado = atualizar_catalogo_portal()
        self.assertIsNone(resultado[pc.SETORES])
        self.assertEqual(resultado[pc.COLABORADORES], 2)
        self.assertTrue(PortalSnapshot.objects.filter(chave=pc.COLABORADORES).exists())
        self.assertFalse(PortalSnapshot.objects.filter(chave=pc.SETORES).exists())
