"""RF2 do PRD de dez/2026: datas travadas e mudança de data.

O que está em jogo, em ordem de custo de errar:
  * a trava vale na API, não só no formulário: data salva não muda por PATCH;
  * o primeiro preenchimento continua livre, e o fluxo (voltar para A Desenvolver)
    não pode esbarrar na trava;
  * o pedido de quem aprova vale na hora; o dos demais fica pendente e o card
    mantém a data antiga;
  * aprovar muda a data e recusar não, e as duas coisas vão para o log com o motivo.
"""
import datetime as dt

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Cargo, SetorCatalogo

from .models import (
    Card, CardDueDateChangeRequest, CardMudanca, CardMudancaAcao, Project, Sprint,
)

User = get_user_model()


class _Base(APITestCase):
    def setUp(self):
        self.setor = SetorCatalogo.objects.create(codename='dt_tec', nome='Tec DT')
        self.admin = User.objects.create_superuser(
            username='dt_admin', email='dt@example.com', password='x' * 12, first_name='Ada')
        Cargo.objects.create(
            codename='dev_dt', nome='Dev DT', permissoes_padrao=['view_content'])
        self.dev = User.objects.create_user(
            username='dt_dev', email='dev_dt@example.com', password='x' * 12,
            first_name='Davi', role='dev_dt', setor=self.setor.codename)
        self.outro = User.objects.create_user(
            username='dt_outro', email='outro_dt@example.com', password='x' * 12,
            first_name='Otto', role='dev_dt', setor=self.setor.codename)
        agora = timezone.now()
        self.sprint = Sprint.objects.create(
            nome='S DT', data_inicio=agora, fechamento_em=agora + dt.timedelta(days=14),
            duracao_dias=15, supervisor=self.admin, setor=self.setor)
        self.projeto = Project.objects.create(nome='Flow DT', sprint=self.sprint, setor=self.setor)
        self.fim = (agora + dt.timedelta(days=5)).replace(second=0, microsecond=0)
        self.card = Card.objects.create(
            # A Desenvolver: as RF1 (solicitante, contato...) só são exigidas em
            # etapa de trabalho, e não são o assunto aqui.
            nome='Card DT', projeto=self.projeto, status='a_desenvolver',
            responsavel=self.dev, data_fim=self.fim, data_fim_prevista=dt.date.today() + dt.timedelta(days=5),
            data_inicio_prevista=dt.date.today(),
            prazo_solicitante=dt.date.today() + dt.timedelta(days=6))

    def _pedir(self, usuario, campo='data_fim', dias=3, motivo='Cliente pediu', **extra):
        self.client.force_authenticate(usuario)
        base = self.fim if campo in ('data_fim', 'data_inicio') else dt.datetime.combine(
            self.card.data_fim_prevista, dt.time(12, 0)).replace(tzinfo=timezone.get_current_timezone())
        return self.client.post('/api/card-date-change-requests/', {
            'card': self.card.pk, 'campo': campo,
            'requested_date': (base + dt.timedelta(days=dias)).isoformat(),
            'reason': motivo, **extra}, format='json')


class TravaNaApiTests(_Base):
    def test_data_salva_nao_muda_por_patch(self):
        self.client.force_authenticate(self.admin)
        for campo, valor in (
                ('data_fim', (self.fim + dt.timedelta(days=2)).isoformat()),
                ('data_fim_prevista', str(dt.date.today() + dt.timedelta(days=9))),
                ('data_inicio_prevista', str(dt.date.today() + dt.timedelta(days=1)))):
            r = self.client.patch(f'/api/cards/{self.card.pk}/', {campo: valor}, format='json')
            self.assertEqual(r.status_code, 400, (campo, r.data))
            self.assertIn(campo, r.data)

    def test_reenviar_a_mesma_data_nao_e_mudanca(self):
        """O formulário reenvia tudo; e a hora vem sem segundos."""
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {
            'nome': 'Novo nome',
            'data_fim': timezone.localtime(self.fim).strftime('%Y-%m-%dT%H:%M'),
            'data_fim_prevista': str(self.card.data_fim_prevista)}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_primeiro_preenchimento_e_livre(self):
        Card.objects.filter(pk=self.card.pk).update(data_fim_prevista=None)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {
            'data_fim_prevista': str(dt.date.today() + dt.timedelta(days=8))}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_voltar_para_a_desenvolver_limpa_o_inicio_sem_esbarrar_na_trava(self):
        Card.objects.filter(pk=self.card.pk).update(
            status='em_desenvolvimento', data_inicio=self.fim)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {
            'status': 'a_desenvolver', 'data_inicio': None}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_projeto_de_sistema_fica_fora_da_trava(self):
        Project.objects.filter(pk=self.projeto.pk).update(is_system=True)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {
            'data_fim': (self.fim + dt.timedelta(days=2)).isoformat()}, format='json')
        self.assertEqual(r.status_code, 200, r.data)


    def test_mandar_o_card_para_um_projeto_de_sistema_nao_destrava_a_data(self):
        """A isenção é do projeto onde o card ESTÁ; o destino não vale."""
        sistema = Project.objects.create(
            nome='Sugestões DT', sprint=self.sprint, setor=self.setor, is_system=True)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {
            'projeto': sistema.pk, 'data_fim': (self.fim + dt.timedelta(days=2)).isoformat()},
            format='json')
        self.assertEqual(r.status_code, 400, r.data)


class SolicitacaoTests(_Base):
    def test_pedido_do_dev_fica_pendente_e_o_card_mantem_a_data(self):
        self.assertFalse(self.dev.has_perm('accounts.approve_due_date_requests'))
        r = self._pedir(self.dev)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['status'], 'pending')
        self.card.refresh_from_db()
        self.assertEqual(self.card.data_fim, self.fim)
        self.client.force_authenticate(self.admin)
        lido = self.client.get(f'/api/cards/{self.card.pk}/').data
        self.assertEqual(lido['datas_pendentes'], ['data_fim'])
        # Um pedido por data de cada vez.
        self.assertEqual(self._pedir(self.dev).status_code, 400)
        self.assertTrue(CardMudanca.objects.filter(
            card_pk=self.card.pk, acao=CardMudancaAcao.SOLICITACAO).exists())

    def test_pedido_de_quem_aprova_vale_na_hora_e_o_log_diz_automatico(self):
        r = self._pedir(self.admin, dias=4)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['status'], 'approved')
        self.card.refresh_from_db()
        self.assertEqual(self.card.data_fim, self.fim + dt.timedelta(days=4))
        linha = CardMudanca.objects.get(card_pk=self.card.pk, acao=CardMudancaAcao.APROVACAO)
        self.assertEqual((linha.aprovado_por, linha.motivo, linha.campo), ('Automático', 'Cliente pediu', 'data_fim'))

    def test_aprovar_muda_a_data_e_recusar_nao(self):
        pedido = self._pedir(self.dev, dias=2).data['id']
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'/api/card-date-change-requests/{pedido}/approve/')
        self.assertEqual(r.status_code, 200, r.data)
        self.card.refresh_from_db()
        self.assertEqual(self.card.data_fim, self.fim + dt.timedelta(days=2))
        linha = CardMudanca.objects.get(card_pk=self.card.pk, acao=CardMudancaAcao.APROVACAO)
        self.assertEqual(linha.aprovado_por, 'Ada')

        novo = self.card.data_fim
        pedido2 = self._pedir(self.dev, dias=0, motivo='Outra') if False else None
        self.client.force_authenticate(self.dev)
        r = self.client.post('/api/card-date-change-requests/', {
            'card': self.card.pk, 'campo': 'data_fim',
            'requested_date': (novo + dt.timedelta(days=9)).isoformat(), 'reason': 'Mais um'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.client.force_authenticate(self.admin)
        sem_motivo = self.client.post(f'/api/card-date-change-requests/{r.data["id"]}/reject/')
        self.assertEqual(sem_motivo.status_code, 400)
        r2 = self.client.post(f'/api/card-date-change-requests/{r.data["id"]}/reject/',
                              {'reason': 'Sem folga na sprint'}, format='json')
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertEqual(r2.data['review_reason'], 'Sem folga na sprint')
        self.card.refresh_from_db()
        self.assertEqual(self.card.data_fim, novo)
        self.assertTrue(CardMudanca.objects.filter(
            card_pk=self.card.pk, acao=CardMudancaAcao.RECUSA, motivo='Sem folga na sprint').exists())

    def test_aprovar_card_que_ja_foi_encerrado_e_recusado(self):
        self._pedir(self.dev)
        Card.objects.filter(pk=self.card.pk).update(status='finalizado')
        pedido = CardDueDateChangeRequest.objects.get()
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'/api/card-date-change-requests/{pedido.pk}/approve/')
        self.assertEqual(r.status_code, 400, r.data)
        self.card.refresh_from_db()
        self.assertEqual(timezone.localtime(self.card.data_fim).replace(second=0, microsecond=0),
                         timezone.localtime(self.fim))

    def test_nao_conclui_o_card_com_pedido_de_data_pendente(self):
        self._pedir(self.dev)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {'status': 'finalizado'}, format='json')
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn('status', r.data)
        # decidido o pedido, concluir volta a valer
        pedido = CardDueDateChangeRequest.objects.get()
        self.client.post(f'/api/card-date-change-requests/{pedido.pk}/reject/', {'reason': 'não'}, format='json')
        r = self.client.patch(f'/api/cards/{self.card.pk}/', {'status': 'finalizado'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)

    def test_aprovar_com_o_fim_antes_do_inicio_e_recusado(self):
        self._pedir(self.dev, campo='data_fim_prevista', dias=3)
        # Outra mudança passou o início para depois da data pedida.
        Card.objects.filter(pk=self.card.pk).update(
            data_inicio_prevista=dt.date.today() + dt.timedelta(days=20),
            data_fim_prevista=dt.date.today() + dt.timedelta(days=25))
        pedido = CardDueDateChangeRequest.objects.get()
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'/api/card-date-change-requests/{pedido.pk}/approve/')
        self.assertEqual(r.status_code, 400, r.data)

    def test_data_prevista_e_aplicada_como_dia(self):
        r = self._pedir(self.admin, campo='data_fim_prevista', dias=2)
        self.assertEqual(r.status_code, 201, r.data)
        self.card.refresh_from_db()
        self.assertEqual(self.card.data_fim_prevista, dt.date.today() + dt.timedelta(days=7))

    def test_avisa_quando_a_nova_data_passa_do_prazo_do_solicitante(self):
        pedido = self._pedir(self.dev, dias=10).data
        self.assertTrue(pedido['passa_do_prazo_solicitante'])
        self.assertFalse(self._pedir(self.dev, campo='data_fim_prevista', dias=-1).data['passa_do_prazo_solicitante'])

    def test_recusas_de_negocio(self):
        # sem motivo
        self.assertEqual(self._pedir(self.dev, motivo='').status_code, 400)
        # data ainda vazia: preenche-se no card, sem pedir
        Card.objects.filter(pk=self.card.pk).update(data_fim_prevista=None)
        self.assertEqual(self._pedir(self.dev, campo='data_fim_prevista').status_code, 400)
        # quem não é o responsável nem aprova
        self.assertEqual(self._pedir(self.outro).status_code, 403)


class AvisoPrevioTests(_Base):
    """O comando que avisa quem vai esbarrar na trava, antes de publicar."""

    def _rodar(self, *args):
        from io import StringIO

        from django.core.management import call_command
        saida = StringIO()
        call_command('avisar_datas_travadas', '--quando', '18/12/2026', *args, stdout=saida)
        return saida.getvalue()

    def test_ensaio_conta_e_nao_envia(self):
        from .models import Notification
        antes = Notification.objects.count()
        self.assertIn('1 pessoa', self._rodar())
        self.assertEqual(Notification.objects.count(), antes)

    def test_avisa_o_responsavel_com_card_aberto_e_data_salva(self):
        from .models import Notification
        self._rodar('--executar')
        aviso = Notification.objects.get(usuario=self.dev)
        self.assertIn('18/12/2026', aviso.mensagem)
        self.assertIn('1 card', aviso.mensagem)

    def test_nao_avisa_quem_so_tem_card_fechado_ou_de_sistema(self):
        from .models import Notification
        Card.objects.filter(pk=self.card.pk).update(status='finalizado')
        self._rodar('--executar')
        self.assertFalse(Notification.objects.filter(usuario=self.dev).exists())
