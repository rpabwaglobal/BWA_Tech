"""Leva o projeto da TD que já existe para o funil novo.

    python manage.py migrar_transformacao_digital --projeto 123
    python manage.py migrar_transformacao_digital --projeto 123 --vinculo 2801:2950 --aplicar

SIMULA POR PADRÃO: faz tudo dentro de uma transação e a desfaz, então o relatório
mostra exatamente o que `--aplicar` gravaria, inclusive os erros. Nenhuma
notificação é enviada: os cards mudam por `update`, com o log escrito aqui.

A escolha da etapa nova é pela etapa ATUAL de cada card, e não por uma lista de
cards: o quadro muda entre o dia em que isto foi escrito e o dia em que roda.
"""
import unicodedata

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.projects import log_mudancas
from apps.projects.models import (
    Card, CardLog, CardLogEventType, CardMudanca, CardSprintHistorico, CardStatus, Project,
    ProjectKanbanStageConfig,
)
from apps.transformacao import etapas as e, passagem, servicos
from apps.transformacao.estrutura import garantir_estrutura, projeto_da_td
from apps.transformacao.models import Iniciativa, VinculoCard

PARADO = 'parado por pendencias'


def norm(texto):
    sem = unicodedata.normalize('NFKD', texto or '').encode('ascii', 'ignore').decode()
    return ' '.join(sem.split()).casefold()


# Rótulo da coluna antiga -> etapa nova. "Concluído" no quadro antigo queria dizer
# "a especificação foi entregue aos devs", e não que a iniciativa terminou.
PARA_ONDE = {
    'demandas recebidas': e.ENTRADA, 'a desenvolver': e.ENTRADA, 'entrada': e.ENTRADA,
    'triagem': e.TRIAGEM, 'fila priorizada': e.FILA,
    'em descoberta': e.DESCOBERTA, 'em validacao': e.VALIDACAO,
    'em especificacao': e.ESPECIFICACAO, 'passagem para dev': e.PASSAGEM,
    'em desenvolvimento': e.DESENVOLVIMENTO,
    'concluido': e.DESENVOLVIMENTO, 'finalizado': e.DESENVOLVIMENTO,
    'em homologacao': e.HOMOLOGACAO, 'homologacao': e.HOMOLOGACAO,
    'inviabilizado': e.INVIABILIZADO,
}


class _Desfazer(Exception):
    pass


def _par(texto, opcao):
    a, sep, b = texto.partition(':')
    if not sep or not a.isdigit() or not b:
        raise CommandError(f'{opcao}: use o formato CARD:VALOR (recebido: {texto}).')
    return int(a), b


class Command(BaseCommand):
    help = 'Migra o projeto da Transformação Digital para o funil novo (simula por padrão).'

    def add_arguments(self, parser):
        parser.add_argument('--projeto', type=int, required=True, help='Id do projeto da TD.')
        parser.add_argument('--vinculo', action='append', default=[], metavar='TD:DEV',
                            help='Liga o card da TD ao card dos devs. Pode repetir.')
        parser.add_argument('--etapa', action='append', default=[], metavar='CARD:ETAPA',
                            help='Força a etapa nova de um card (ex.: 2801:td_fila).')
        parser.add_argument('--dono', help='Username do Líder TD (dono do projeto).')
        parser.add_argument('--segundo-dono', help='Username do segundo dono.')
        parser.add_argument('--aplicar', action='store_true', help='Grava. Sem isto, só simula.')

    def handle(self, *args, **op):
        try:
            with transaction.atomic():
                self._migrar(op)
                if not op['aplicar']:
                    raise _Desfazer
        except _Desfazer:
            self.stdout.write(self.style.WARNING(
                '\nSIMULAÇÃO: nada foi gravado. Repita com --aplicar para gravar.'))
        else:
            self.stdout.write(self.style.SUCCESS('\nMigração gravada.'))

    def _usuario(self, username):
        if not username:
            return None
        u = get_user_model().objects.filter(username=username, is_active=True).first()
        if u is None:
            raise CommandError(f'Usuário ativo "{username}" não encontrado.')
        return u

    def _migrar(self, op):
        projeto = Project.objects.select_related('sprint', 'setor').filter(pk=op['projeto']).first()
        if projeto is None:
            raise CommandError(f'Projeto {op["projeto"]} não encontrado.')
        if projeto_da_td() is not None:
            raise CommandError('A Transformação Digital já foi migrada neste banco.')
        if projeto.is_system:
            raise CommandError(f'"{projeto.nome}" é um projeto de sistema, não o da TD.')

        # Os rótulos das colunas ANTES de trocá-las.
        rotulos = {**dict(CardStatus.choices), **{
            c.stage.key: c.stage.label for c in
            ProjectKanbanStageConfig.objects.filter(project=projeto).select_related('stage')}}
        forcadas = dict(_par(t, '--etapa') for t in op['etapa'])
        invalidas = {v for v in forcadas.values() if v not in e.ROTULOS}
        if invalidas:
            raise CommandError(f'--etapa: etapa inexistente: {", ".join(sorted(invalidas))}.')

        # Cópias de viradas antigas são a história das sprints encerradas: não migram.
        copias = CardSprintHistorico.objects.exclude(card_origem_pk=None).values_list(
            'card_id', 'card_origem_pk')
        copias = {origem for atual, origem in copias if origem != atual}
        cards = [c for c in Card.objects.filter(projeto=projeto).order_by('pk') if c.pk not in copias]
        estranhos = set(forcadas) - {c.pk for c in cards}
        if estranhos:
            raise CommandError(f'--etapa: card fora do projeto: {sorted(estranhos)}.')

        destinos, sem_destino = {}, []
        for card in cards:
            destino, bloqueio = self._destino(card, rotulos, forcadas)
            if destino is None:
                sem_destino.append(f'#{card.pk} "{card.nome}" em "{rotulos.get(card.status, card.status)}"')
            destinos[card.pk] = (destino, bloqueio)
        if sem_destino:
            raise CommandError('Sem etapa correspondente; informe com --etapa CARD:ETAPA:\n  '
                               + '\n  '.join(sem_destino))

        projeto = garantir_estrutura(projeto=projeto)
        dono, segundo = self._usuario(op['dono']), self._usuario(op['segundo_dono'])
        if dono or segundo:
            Project.objects.filter(pk=projeto.pk).update(dono=dono, segundo_dono=segundo)

        self.stdout.write(f'Projeto {projeto.pk} "{projeto.nome}": {len(cards)} card(s), '
                          f'{len(copias & set(Card.objects.filter(projeto=projeto).values_list("pk", flat=True)))} '
                          'cópia(s) antiga(s) mantida(s) como estão.\n')
        for card in cards:
            self._levar(card, projeto, rotulos, *destinos[card.pk])
        self._vincular(op['vinculo'], {c.pk for c in cards})

    def _destino(self, card, rotulos, forcadas):
        """(etapa nova, bloqueio ou None)."""
        atual = rotulos.get(card.status, card.status)
        bloqueio = None
        if norm(atual) == PARADO:
            # Deixa de ser coluna: volta à etapa em que parou, com a marcação.
            entrada = (CardMudanca.objects
                       .filter(card_pk=card.pk, campo='status', valor_novo=atual)
                       .order_by('-criado_em').first())
            bloqueio = {'desde': timezone.localtime(entrada.criado_em if entrada
                                                    else card.updated_at).date()}
            # O log guarda a KEY quando a coluna é criada pelo projeto.
            atual = rotulos.get(entrada.valor_anterior, entrada.valor_anterior) if entrada else ''
        if card.pk in forcadas:
            return forcadas[card.pk], bloqueio
        return PARA_ONDE.get(norm(atual)), bloqueio

    def _levar(self, card, projeto, rotulos, destino, bloqueio):
        antigo = rotulos.get(card.status, card.status)
        ultima = (CardMudanca.objects.filter(card_pk=card.pk, campo='status')
                  .order_by('-criado_em').values_list('criado_em', flat=True).first())
        ini = Iniciativa(card=card, etapa_desde=ultima or card.created_at)
        if bloqueio and destino not in e.ENCERRADAS:
            ini.bloqueado = True
            ini.bloqueio_motivo = 'Estava em "Parado por Pendências" antes da migração. Detalhar.'
            ini.bloqueio_de_quem = 'A definir'
            ini.bloqueio_desde = bloqueio['desde']
        ini.save()
        novo = e.ROTULOS[destino]
        if card.status != destino:
            log_mudancas.registrar_em_massa(
                [card], 'status', {card.pk: antigo}, novo, motivo='Migração para o funil da TD')
        servicos.entrar_na_etapa(ini, destino, ini.etapa_desde)
        Card.objects.filter(pk=card.pk).update(status=destino, sprint_id=projeto.sprint_id)
        CardLog.objects.create(
            card=card, tipo_evento=CardLogEventType.MOVIMENTADO,
            descricao=f'Status alterado de "{antigo}" para "{novo}"\n'
                      'Migração para o funil da Transformação Digital.')
        self.stdout.write(f'  #{card.pk} {card.nome[:60]}: {antigo} -> {novo}'
                          + (' [bloqueado]' if ini.bloqueado else ''))

    def _vincular(self, pares, da_td):
        for td, dev in (_par(t, '--vinculo') for t in pares):
            card = Card.objects.select_related('projeto').filter(
                pk=int(dev) if dev.isdigit() else 0, projeto__is_system=False).first()
            if td not in da_td or card is None:
                raise CommandError(f'--vinculo {td}:{dev}: card da TD ou dos devs não encontrado.')
            VinculoCard.objects.create(iniciativa_id=td, card=card)
            CardLog.objects.create(
                card_id=td, tipo_evento=CardLogEventType.ATUALIZADO,
                descricao=f'Card dos devs vinculado: #{card.pk} "{card.nome}" ({card.projeto.nome})')
            self.stdout.write(f'  vínculo: #{td} -> #{card.pk} "{card.nome}"')
        # Só depois de TODOS os vínculos: com um pronto e outro por ligar, o card
        # iria para Homologação cedo demais.
        for td in dict.fromkeys(_par(t, '--vinculo')[0] for t in pares):
            etapa = passagem.sincronizar(td).card.status
            self.stdout.write(f'  #{td} segue os devs: {e.ROTULOS[etapa]}')
        sem = Iniciativa.objects.filter(
            card__status=e.DESENVOLVIMENTO, vinculos=None).values_list('card_id', flat=True)
        if sem:
            self.stdout.write(self.style.WARNING(
                f'  Em Desenvolvimento sem card dos devs vinculado: {list(sem)}'))
