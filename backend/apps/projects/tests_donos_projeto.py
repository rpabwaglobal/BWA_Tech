"""RF13 do PRD de dez/2026: Dono e Segundo dono do projeto.

O que está em jogo, em ordem de custo de errar:
  * quem pode definir (permissão própria, nunca o cargo pelo nome, e nunca o
    PATCH comum do projeto, que vários cargos têm);
  * Dono e Segundo dono não podem ser a mesma pessoa (rota E banco);
  * o projeto é uma linha por sprint: gravar numa linha tem de gravar em todas,
    e a virada da sprint tem de levar os donos junto, senão eles somem em silêncio;
  * a lista da tela de Pessoas tem um item por NOME, e não por sprint.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Cargo, SetorCatalogo

from .models import Project, Sprint

User = get_user_model()


def _usuario(nome, setor, role='desenvolvedor'):
    return User.objects.create_user(
        username=nome, email=f'{nome}@example.com', password='x' * 12,
        first_name=nome.capitalize(), role=role, setor=setor.codename)


class _Base(APITestCase):
    def setUp(self):
        self.setor = SetorCatalogo.objects.create(codename='rf13_tec', nome='Tec RF13')
        self.admin = User.objects.create_superuser(
            username='rf13_admin', email='rf13@example.com', password='x' * 12)
        agora = timezone.now()
        self.s1 = Sprint.objects.create(
            nome='S1 RF13', data_inicio=agora - dt.timedelta(days=30),
            fechamento_em=agora - dt.timedelta(days=16), duracao_dias=15,
            supervisor=self.admin, setor=self.setor)
        self.s2 = Sprint.objects.create(
            nome='S2 RF13', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        # O MESMO projeto em duas sprints: é assim que o sistema o guarda hoje.
        self.p1 = Project.objects.create(nome='Flow RF13', sprint=self.s1, setor=self.setor)
        self.p2 = Project.objects.create(nome='Flow RF13', sprint=self.s2, setor=self.setor)
        self.outro = Project.objects.create(nome='Outro RF13', sprint=self.s2, setor=self.setor)
        self.sistema = Project.objects.create(
            nome='Sugestões RF13', sprint=self.s2, setor=self.setor, is_system=True)
        self.ana = _usuario('ana', self.setor)
        self.beto = _usuario('beto', self.setor)
        self.client.force_authenticate(self.admin)

    def _definir(self, projeto, **corpo):
        return self.client.patch(
            f'/api/projects/{projeto.pk}/definir-donos/', corpo, format='json')


class DefinirDonosTests(_Base):
    def test_grava_em_todas_as_linhas_de_mesmo_nome(self):
        r = self._definir(self.p2, dono=self.ana.pk, segundo_dono=self.beto.pk)
        self.assertEqual(r.status_code, 200, r.content)
        for p in (self.p1, self.p2):
            p.refresh_from_db()
            self.assertEqual((p.dono_id, p.segundo_dono_id), (self.ana.pk, self.beto.pk))
        # e não vaza para outro projeto
        self.outro.refresh_from_db()
        self.assertIsNone(self.outro.dono_id)

    def test_a_resposta_traz_os_nomes(self):
        r = self._definir(self.p2, dono=self.ana.pk)
        self.assertEqual(r.json()['dono_name'], 'Ana')
        self.assertIsNone(r.json()['segundo_dono_name'])

    def test_campo_que_nao_veio_fica_como_esta(self):
        self._definir(self.p2, dono=self.ana.pk, segundo_dono=self.beto.pk)
        self._definir(self.p2, segundo_dono=None)
        self.p2.refresh_from_db()
        self.assertEqual(self.p2.dono_id, self.ana.pk)
        self.assertIsNone(self.p2.segundo_dono_id)

    def test_mesma_pessoa_nos_dois_papeis_e_recusada(self):
        r = self._definir(self.p2, dono=self.ana.pk, segundo_dono=self.ana.pk)
        self.assertEqual(r.status_code, 400)
        self.p2.refresh_from_db()
        self.assertIsNone(self.p2.dono_id)

    def test_mesma_pessoa_recusada_tambem_quando_so_um_campo_vem(self):
        """Trocar só o segundo dono por quem já é Dono também é a mesma pessoa."""
        self._definir(self.p2, dono=self.ana.pk)
        r = self._definir(self.p2, segundo_dono=self.ana.pk)
        self.assertEqual(r.status_code, 400)

    def test_pessoa_desativada_ou_inexistente_e_recusada(self):
        self.beto.is_active = False
        self.beto.save()
        self.assertEqual(self._definir(self.p2, dono=self.beto.pk).status_code, 400)
        self.assertEqual(self._definir(self.p2, dono=999999).status_code, 400)
        self.assertEqual(self._definir(self.p2, dono='abc').status_code, 400)

    def test_projeto_de_sistema_nao_tem_dono(self):
        self.assertEqual(self._definir(self.sistema, dono=self.ana.pk).status_code, 400)

    def test_o_banco_recusa_mesma_pessoa_mesmo_sem_passar_pela_rota(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Project.objects.filter(pk=self.p2.pk).update(
                dono=self.ana, segundo_dono=self.ana)

    def test_dois_donos_nulos_ou_um_so_sao_aceitos_pelo_banco(self):
        Project.objects.filter(pk=self.p2.pk).update(dono=self.ana, segundo_dono=None)
        Project.objects.filter(pk=self.p2.pk).update(dono=None, segundo_dono=None)


class PermissaoTests(_Base):
    def test_quem_so_edita_projeto_nao_define_donos(self):
        Cargo.objects.create(
            codename='so_edita_rf13', nome='Só edita',
            permissoes_padrao=['manage_projects', 'view_content'])
        u = _usuario('carlos', self.setor, role='so_edita_rf13')
        self.client.force_authenticate(u)
        self.assertEqual(self._definir(self.p2, dono=self.ana.pk).status_code, 403)
        self.p2.refresh_from_db()
        self.assertIsNone(self.p2.dono_id)

    def test_o_patch_comum_do_projeto_ignora_os_donos(self):
        """`manage_projects` edita o projeto, mas não escolhe donos por essa porta."""
        Cargo.objects.create(
            codename='edita2_rf13', nome='Edita 2',
            permissoes_padrao=['manage_projects', 'view_content'])
        u = _usuario('dora', self.setor, role='edita2_rf13')
        self.client.force_authenticate(u)
        r = self.client.patch(
            f'/api/projects/{self.p2.pk}/',
            {'descricao': 'nova', 'dono': self.ana.pk, 'segundo_dono': self.beto.pk},
            format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.p2.refresh_from_db()
        self.assertEqual(self.p2.descricao, 'nova')
        self.assertIsNone(self.p2.dono_id)
        self.assertIsNone(self.p2.segundo_dono_id)

    def test_permissao_por_cargo_vale_sem_depender_do_nome(self):
        Cargo.objects.create(
            codename='coord_rf13', nome='Coordenação RF13',
            permissoes_padrao=['manage_donos_projeto', 'view_content'])
        u = _usuario('eva', self.setor, role='coord_rf13')
        self.client.force_authenticate(u)
        self.assertEqual(self._definir(self.p2, dono=self.ana.pk).status_code, 200)

    def test_o_supervisor_recebe_a_permissao_do_catalogo(self):
        sup = Cargo.objects.filter(codename='supervisor').first()
        if sup is None:
            self.skipTest('cargo supervisor não semeado neste banco de teste')
        self.assertIn('manage_donos_projeto', sup.permissoes_padrao)

    def test_visitante_nao_define(self):
        u = _usuario('vera', self.setor, role='visitante')
        self.client.force_authenticate(u)
        self.assertEqual(self._definir(self.p2, dono=self.ana.pk).status_code, 403)


class VirarSprintTests(_Base):
    def test_a_virada_da_sprint_leva_os_donos_para_a_linha_nova(self):
        """Sem isso o dono some na primeira virada, em silêncio."""
        from apps.projects import services
        from .models import Card
        self._definir(self.p2, dono=self.ana.pk, segundo_dono=self.beto.pk)
        # Só projeto com card pendente é replicado.
        Card.objects.create(nome='Pendente RF13', projeto=self.p2, status='a_desenvolver')
        s3 = Sprint.objects.create(
            nome='S3 RF13', data_inicio=self.s2.fechamento_em + dt.timedelta(days=1),
            fechamento_em=self.s2.fechamento_em + dt.timedelta(days=15), duracao_dias=15,
            supervisor=self.admin, setor=self.setor)
        resultado = services.finalizar_sprint_replicacao(self.s2)
        self.assertIsNotNone(resultado)
        self.assertEqual(str(resultado['proxima_sprint_id']), str(s3.pk))
        novo = Project.objects.get(nome='Flow RF13', sprint=s3)
        self.assertEqual((novo.dono_id, novo.segundo_dono_id), (self.ana.pk, self.beto.pk))


class ListaParaAPessoasTests(_Base):
    def test_um_item_por_nome_com_a_linha_da_sprint_mais_recente(self):
        self._definir(self.p2, dono=self.ana.pk, segundo_dono=self.beto.pk)
        r = self.client.get('/api/projects/donos/')
        self.assertEqual(r.status_code, 200)
        flow = [i for i in r.json() if i['nome'] == 'Flow RF13']
        self.assertEqual(len(flow), 1)
        self.assertEqual(flow[0]['project_id'], self.p2.pk)
        self.assertEqual(flow[0]['dono_name'], 'Ana')
        self.assertEqual(flow[0]['segundo_dono_name'], 'Beto')

    def test_projeto_sem_dono_vem_com_nulos(self):
        r = self.client.get('/api/projects/donos/')
        outro = [i for i in r.json() if i['nome'] == 'Outro RF13'][0]
        self.assertIsNone(outro['dono'])
        self.assertIsNone(outro['dono_name'])

    def test_projeto_de_sistema_e_arquivado_ficam_de_fora(self):
        arq = Project.objects.create(
            nome='Velho RF13', sprint=self.s2, setor=self.setor, arquivado=True)
        nomes = {i['nome'] for i in self.client.get('/api/projects/donos/').json()}
        self.assertNotIn('Sugestões RF13', nomes)
        self.assertNotIn(arq.nome, nomes)


class MigracaoDeDadosTests(APITestCase):
    """A migração 0074 roda no deploy, sem ninguém olhando: o que ela faz com dado
    que não bate (e quando roda de novo) precisa estar afirmado."""

    NOMES = ['Douglas', 'Ilton', 'Italo', 'Jefferson', 'Kallon', 'Lucas Felix',
             'Lucas Antonino', 'Neilton', 'Robert', 'Thiago']

    def setUp(self):
        import importlib
        self.mig = importlib.import_module('apps.projects.migrations.0074_donos_e_projetos_do_prd')
        self.setor = SetorCatalogo.objects.create(codename='mig_rf13', nome='Mig RF13')
        self.admin = User.objects.create_superuser(
            username='mig_admin', email='mig@example.com', password='x' * 12)
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='Em andamento', data_inicio=agora - dt.timedelta(days=2),
            fechamento_em=agora + dt.timedelta(days=12), duracao_dias=15,
            supervisor=self.admin, setor=self.setor)
        for i, nome in enumerate(self.NOMES):
            partes = nome.split(' ', 1)
            User.objects.create_user(
                username=f'mig{i}', email=f'mig{i}@example.com', password='x' * 12,
                first_name=partes[0], last_name=partes[1] if len(partes) > 1 else '',
                role='desenvolvedor')
        # o admin homônimo do Italo: não pode ser o escolhido
        User.objects.create_user(
            username='mig_italo_admin', email='italo_admin@example.com', password='x' * 12,
            first_name='Italo', role='admin')

    def _aplicar(self):
        from django.apps import apps
        self.mig.aplicar(apps, None)

    def test_renomeia_cria_e_grava_donos(self):
        Project.objects.create(nome='Fim do GOB', sprint=self.sprint, setor=self.setor)
        Project.objects.create(nome='Boticário', sprint=self.sprint, setor=self.setor)
        Project.objects.create(nome='Flow', sprint=self.sprint, setor=self.setor)
        self._aplicar()
        self.assertFalse(Project.objects.filter(nome__in=['Fim do GOB', 'Boticário']).exists())
        radar = Project.objects.get(nome='Radar')
        self.assertEqual((radar.dono.first_name, radar.segundo_dono.first_name), ('Ilton', 'Robert'))
        # criados na sprint em andamento
        chat = Project.objects.get(nome='Chat')
        self.assertEqual(chat.sprint_id, self.sprint.pk)
        self.assertEqual(chat.setor_id, self.setor.pk)
        self.assertTrue(Project.objects.filter(nome='Sistemas Pessoal').exists())
        self.assertEqual(Project.objects.filter(nome__in=list(self.mig.TABELA)).values('nome').distinct().count(),
                         len(self.mig.TABELA))

    def test_italo_e_a_conta_de_desenvolvedor_nao_a_de_admin(self):
        self._aplicar()
        p = Project.objects.get(nome='Conecta CX')
        self.assertEqual(p.dono.role, 'desenvolvedor')

    def test_rodar_duas_vezes_nao_duplica_nem_desfaz_troca_manual(self):
        self._aplicar()
        antes = Project.objects.count()
        flow = Project.objects.get(nome='Flow')
        trocado = User.objects.get(first_name='Neilton')
        Project.objects.filter(pk=flow.pk).update(dono=trocado)
        self._aplicar()
        self.assertEqual(Project.objects.count(), antes)
        flow.refresh_from_db()
        self.assertEqual(flow.dono_id, trocado.pk)

    def test_projeto_de_sistema_e_o_que_nao_esta_na_tabela_ficam_sem_dono(self):
        Project.objects.create(nome='Suporte', sprint=self.sprint, setor=self.setor, is_system=True)
        Project.objects.create(nome='Avulso', sprint=self.sprint, setor=self.setor)
        self._aplicar()
        for nome in ('Suporte', 'Avulso'):
            self.assertIsNone(Project.objects.get(nome=nome).dono_id)

    def test_sem_sprint_em_andamento_nao_cria_e_nao_derruba(self):
        Sprint.objects.update(finalizada=True)
        Project.objects.create(nome='Flow', sprint=self.sprint, setor=self.setor)
        self._aplicar()
        self.assertFalse(Project.objects.filter(nome='Chat').exists())
        self.assertIsNotNone(Project.objects.get(nome='Flow').dono_id)

    def test_pessoa_que_nao_existe_deixa_so_aquele_papel_vazio(self):
        User.objects.filter(first_name='Kallon').delete()
        Project.objects.create(nome='PerTax', sprint=self.sprint, setor=self.setor)
        self._aplicar()
        p = Project.objects.get(nome='PerTax')
        self.assertEqual(p.dono.first_name, 'Thiago')
        self.assertIsNone(p.segundo_dono_id)
