"""RF11: a lista do Geek Day é única, e o gestor escolhe quem entra na roleta.

Cobre as duas metades da mudança:

  1. A UNIÃO dos grupos — um grupo só para a empresa, e setor novo cai nele em
     vez de criar fila própria. A migração `0010` é chamada de verdade (com os
     models reais), em dois grupos montados à mão.
  2. A ESCOLHA do gestor — `GeekDayExcluido`, `participantes` e
     `definir-participacao`, sempre pelas rotas HTTP, que é o que a tela usa.

Reaproveita a fixture de `tests.py`. Cada regra é afirmada nos dois sentidos
(entra E sai; permitido E negado), pelo mesmo motivo do arquivo original: um
teste só do lado negativo passa numa implementação que esvazia a roleta.
"""
import importlib

from django.apps import apps as apps_reais
from rest_framework.authtoken.models import Token

from apps.accounts.models import SetorCatalogo, User, UserSetor

from .models import (GeekDayDraw, GeekDayExcluido, GeekDayGrupo,
                     GeekDayGrupoSetor, grupo_do_setor, participantes_do_sorteio)
from .tests import _CenarioGeekDay


class _CenarioListaUnica(_CenarioGeekDay):
    """Acrescenta um segundo desenvolvedor e uma conta de gestor SEM ser admin
    de cargo (só `view_geekday`), para testar a barreira de permissão."""

    def setUp(self):
        super().setUp()
        self.dev2 = self._usuario('dev2', 'desenvolvedor',
                                  first_name='Duda', last_name='Dois')
        # Quem só assiste: tem `view_geekday` e NÃO tem `manage_geekday`.
        self.comum = self._usuario('comum', 'desenvolvedor')
        self.token_comum = Token.objects.create(user=self.comum).key

    def _definir(self, usuario, participa, token=None):
        auth = {'authorization': f'Token {token or self.token}'}
        return self.client.post(
            f'/api/geekday-draws/definir-participacao/?grupo={self.grupo.pk}',
            {'usuario_id': str(usuario.pk), 'participa': participa},
            content_type='application/json', headers=auth)

    def _participantes(self, token=None):
        auth = {'authorization': f'Token {token or self.token}'}
        return self.client.get(
            f'/api/geekday-draws/participantes/?grupo={self.grupo.pk}', headers=auth)


class EscolhaDeQuemParticipaTests(_CenarioListaUnica):

    def test_participantes_lista_quem_pode_entrar_com_a_marca(self):
        resp = self._participantes()
        self.assertEqual(resp.status_code, 200, resp.content)
        por_usuario = {i['username']: i for i in resp.json()}
        self.assertTrue(por_usuario['dev']['participa'])
        self.assertTrue(por_usuario['dev2']['participa'])
        # Quem só assiste não é oferecido: o sorteio o ignoraria de qualquer jeito.
        self.assertNotIn('visitante', por_usuario)
        # Admin nunca entra na roleta.
        self.assertNotIn('gestora', por_usuario)

    def test_tirar_alguem_da_roleta_some_do_roster_e_do_sorteio(self):
        resp = self._definir(self.dev2, False)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertFalse(resp.json()['participa'])

        itens = self._users_status()
        self.assertNotIn('dev2', itens)
        self.assertIn('dev', itens)
        self.assertNotIn(self.dev2, participantes_do_sorteio(self.grupo))

        # Roleta de verdade: sorteia até esgotar a fila. dev2 nunca sai, e
        # quem sai são exatamente os outros dois participantes (a ordem é
        # aleatória, então o teste não aposta em quem vem primeiro).
        sorteados = {self._sorteado(self._post('realizar_sorteio')) for _ in range(2)}
        self.assertEqual(sorteados, {str(self.dev.pk), str(self.comum.pk)})
        self.assertEqual(self._post('realizar_sorteio').status_code, 400)

    def test_recolocar_na_roleta_devolve_a_pessoa(self):
        self._definir(self.dev2, False)
        self.assertNotIn('dev2', self._users_status())

        resp = self._definir(self.dev2, True)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn('dev2', self._users_status())
        self.assertFalse(GeekDayExcluido.objects.filter(usuario=self.dev2).exists())

    def test_definir_e_idempotente(self):
        self.assertEqual(self._definir(self.dev2, False).status_code, 200)
        self.assertEqual(self._definir(self.dev2, False).status_code, 200)
        self.assertEqual(GeekDayExcluido.objects.filter(usuario=self.dev2).count(), 1)
        self.assertEqual(self._definir(self.dev2, True).status_code, 200)
        self.assertEqual(self._definir(self.dev2, True).status_code, 200)

    def test_quem_foi_tirado_depois_de_sorteado_continua_na_tela_para_desfazer(self):
        """Tirar da roleta é sobre o FUTURO. Quem já apresentou neste ciclo fica
        na coluna "Já Sorteados": é por ali que o gestor desfaz um engano."""
        self._sortear(self.dev2)
        self._definir(self.dev2, False)

        item = self._item_da_tela('dev2')
        self.assertTrue(item['ja_sorteado'])
        self.assertFalse(item['participa_do_trabalho'])
        # E o histórico não mexeu.
        self.assertEqual(GeekDayDraw.objects.filter(usuario=self.dev2).count(), 1)

    def test_o_ciclo_fecha_sem_esperar_por_quem_foi_tirado(self):
        """Se o gestor tira o único que faltava, o ciclo não pode ficar preso
        esperando por ele — senão a roleta nunca mais fecha."""
        self._sortear(self.dev)
        self._sortear(self.comum)
        self._definir(self.dev2, False)

        resp = self._post('realizar_sorteio')
        # Ninguém disponível: resposta de "todos já foram sorteados", não 500.
        self.assertIn(resp.status_code, (200, 400), resp.content)
        self.assertEqual(participantes_do_sorteio(self.grupo)
                         .exclude(pk__in=GeekDayDraw.objects.values('usuario')).count(), 0)

    # ---- barreiras ------------------------------------------------------

    def test_quem_so_assiste_nao_ve_nem_altera(self):
        self.assertEqual(self._participantes(self.token_comum).status_code, 403)
        self.assertEqual(self._definir(self.dev2, False, self.token_comum).status_code, 403)
        # E nada foi gravado pela tentativa.
        self.assertFalse(GeekDayExcluido.objects.exists())

    def test_nao_da_para_tirar_quem_nem_participa(self):
        """Visitante e admin não estão na lista de escolha; mandar o id deles
        é 404, e não grava lixo na tabela."""
        for alvo in (self.visitante, self.gestora):
            resp = self._definir(alvo, False)
            self.assertEqual(resp.status_code, 404, (alvo.username, resp.content))
        self.assertFalse(GeekDayExcluido.objects.exists())

    def test_corpo_invalido_e_400(self):
        auth = {'authorization': f'Token {self.token}'}
        resp = self.client.post(
            f'/api/geekday-draws/definir-participacao/?grupo={self.grupo.pk}',
            {'usuario_id': str(self.dev.pk), 'participa': 'talvez'},
            content_type='application/json', headers=auth)
        self.assertEqual(resp.status_code, 400, resp.content)

    def test_quem_tirou_fica_registrado(self):
        self._definir(self.dev2, False)
        self.assertEqual(
            GeekDayExcluido.objects.get(usuario=self.dev2).excluido_por, self.gestora)


class ListaUnicaTests(_CenarioListaUnica):

    def test_setor_novo_cai_no_grupo_unico_e_nao_cria_outra_fila(self):
        novo = self._setor('processos2', 'Setor Novo')
        self.assertFalse(GeekDayGrupoSetor.objects.filter(setor=novo).exists())

        grupo = grupo_do_setor(novo)

        self.assertEqual(grupo.pk, self.grupo.pk)
        self.assertEqual(GeekDayGrupo.objects.count(), 1)
        self.assertTrue(GeekDayGrupoSetor.objects.filter(grupo=self.grupo, setor=novo).exists())

    def test_gente_de_outro_setor_entra_na_mesma_roleta(self):
        outro = self._setor('financeiro', 'Financeiro')
        grupo_do_setor(outro)  # vincula ao grupo único
        pessoa = User.objects.create_user(
            username='fin', password='SenhaForte!123', role='desenvolvedor')
        UserSetor.objects.create(user=pessoa, setor=outro, is_primary=True)

        self.assertIn(pessoa, participantes_do_sorteio(self.grupo))
        self.assertIn('fin', self._users_status())

    def test_api_do_grupo_e_so_leitura(self):
        auth = {'authorization': f'Token {self.token}'}
        self.assertEqual(self.client.get('/api/geekday-grupos/', headers=auth).status_code, 200)
        self.assertEqual(
            self.client.post('/api/geekday-grupos/', {'nome': 'X'},
                             content_type='application/json', headers=auth).status_code, 405)
        self.assertEqual(
            self.client.delete(f'/api/geekday-grupos/{self.grupo.pk}/', headers=auth).status_code, 405)
        self.assertEqual(
            self.client.post(f'/api/geekday-grupos/{self.grupo.pk}/adicionar-setor/',
                             {'setor': self.setor_tec.pk},
                             content_type='application/json', headers=auth).status_code, 404)


class MigracaoUnificaGruposTests(_CenarioGeekDay):
    """A migração 0010 chamada com os models reais, em dois grupos de verdade."""

    def _migracao(self):
        return importlib.import_module('apps.geekday.migrations.0010_unifica_grupos')

    def _cenario_dois_grupos(self):
        # `self.grupo` ("Tecnologia", criado no setUp) é o mais antigo e vira o
        # sobrevivente, no ciclo 3. O segundo ("Antigo") tem o ciclo 1.
        self.grupo.current_cycle = 3
        self.grupo.save()
        outro_setor = self._setor('legado', 'Legado')
        outro = GeekDayGrupo.objects.create(nome='Antigo', current_cycle=1)
        GeekDayGrupoSetor.objects.create(grupo=outro, setor=outro_setor)
        pessoa = User.objects.create_user(
            username='legado', password='SenhaForte!123', role='desenvolvedor')
        # O grupo antigo já está no ciclo 2: o sorteio do ciclo 1 é HISTÓRICO
        # dele e o do ciclo 2 é o CORRENTE.
        outro.current_cycle = 2
        outro.save()
        antigo = GeekDayDraw.objects.create(
            grupo=outro, usuario=pessoa, cycle=1, sorteado_por=self.gestora,
            marcado_manual=True)
        corrente = GeekDayDraw.objects.create(
            grupo=outro, usuario=pessoa, cycle=2, sorteado_por=self.gestora,
            marcado_manual=True)
        return outro, outro_setor, antigo, corrente

    def test_une_setores_sorteios_e_apaga_o_grupo_sobrante(self):
        outro, outro_setor, antigo, corrente = self._cenario_dois_grupos()

        self._migracao().unifica(apps_reais, None)

        self.assertEqual(list(GeekDayGrupo.objects.values_list('pk', flat=True)), [self.grupo.pk])
        self.assertTrue(
            GeekDayGrupoSetor.objects.filter(grupo=self.grupo, setor=outro_setor).exists())
        corrente.refresh_from_db()
        antigo.refresh_from_db()
        # O ciclo CORRENTE do grupo antigo entra no ciclo corrente do único.
        self.assertEqual((corrente.grupo_id, corrente.cycle), (self.grupo.pk, 3))
        # O de ciclo anterior muda de grupo mas mantém o número.
        self.assertEqual((antigo.grupo_id, antigo.cycle), (self.grupo.pk, 1))
        self.assertEqual(GeekDayDraw.objects.filter(grupo=self.grupo).count(),
                         GeekDayDraw.objects.count())

    def test_quem_ja_apresentou_nao_volta_para_a_fila_da_uniao(self):
        outro, _, _, corrente = self._cenario_dois_grupos()
        self._migracao().unifica(apps_reais, None)

        self.grupo.refresh_from_db()
        ja = set(GeekDayDraw.objects.filter(grupo=self.grupo, cycle=self.grupo.current_cycle)
                 .values_list('usuario_id', flat=True))
        self.assertIn(corrente.usuario_id, ja)

    def test_e_idempotente(self):
        self._cenario_dois_grupos()
        self._migracao().unifica(apps_reais, None)
        antes = (GeekDayGrupo.objects.count(), GeekDayDraw.objects.count(),
                 GeekDayGrupoSetor.objects.count())
        self._migracao().unifica(apps_reais, None)
        self.assertEqual(
            (GeekDayGrupo.objects.count(), GeekDayDraw.objects.count(),
             GeekDayGrupoSetor.objects.count()), antes)

    def test_todo_setor_do_catalogo_acaba_ligado_ao_grupo(self):
        sem_vinculo = self._setor('solto', 'Solto')
        self.assertFalse(GeekDayGrupoSetor.objects.filter(setor=sem_vinculo).exists())
        self._migracao().unifica(apps_reais, None)
        self.assertEqual(GeekDayGrupoSetor.objects.get(setor=sem_vinculo).grupo, self.grupo)
        self.assertEqual(
            SetorCatalogo.objects.exclude(geekday_vinculo__isnull=False).count(), 0)
