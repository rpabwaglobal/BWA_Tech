"""Preenche o histórico de sprints dos cards (RF9).

Sem `--aplicar`, só mostra o que faria. Os pares confirmados à mão vêm de um CSV
com as colunas `anterior_card`, `seguinte_card` e `MESMO_CARD (sim/nao)`; o
arquivo tem dados reais e fica fora do git.

As fotos que a virada tira (ligação "virada") não são tocadas, nem com
`--refazer`: pode rodar antes ou depois da primeira virada nova.

    python manage.py reconstruir_historico_sprints --revisao pares.csv --aplicar
"""
import csv
from collections import Counter

from django.core.management.base import BaseCommand, CommandError

from apps.projects.historico_sprint import (
    HistoricoInconsistente, gravar, linhas_do_historico, montar_cadeias,
)
from apps.projects.models import Card, CardSprintHistorico


def ler_pares(caminho):
    """Só entram os pares marcados com "sim"; em branco ou "nao" fica separado."""
    with open(caminho, 'rb') as arquivo:
        bruto = arquivo.read()
    try:
        texto = bruto.decode('utf-8-sig')
    except UnicodeDecodeError:  # o Excel regrava CSV em ANSI
        texto = bruto.decode('cp1252')
    linhas = texto.splitlines(True)
    separador = ';' if linhas[0].count(';') >= linhas[0].count(',') else ','
    pares = []
    for linha in csv.DictReader(linhas, delimiter=separador):
        coluna = next(k for k in linha if k and k.startswith('MESMO_CARD'))
        if (linha[coluna] or '').strip().casefold() == 'sim':
            pares.append((int(linha['anterior_card']), int(linha['seguinte_card'])))
    return pares


class Command(BaseCommand):
    help = 'Reconstrói o histórico de sprints dos cards a partir das cópias da virada.'

    def add_arguments(self, parser):
        parser.add_argument('--revisao', help='CSV com os pares confirmados à mão.')
        parser.add_argument('--aplicar', action='store_true', help='Grava o resultado.')
        parser.add_argument(
            '--refazer', action='store_true',
            help='Apaga o histórico existente antes de gravar.')

    def handle(self, *args, revisao=None, aplicar=False, refazer=False, **options):
        pares = ler_pares(revisao) if revisao else []
        ids = {pk for par in pares for pk in par}
        faltando = ids - set(Card.objects.filter(pk__in=ids).values_list('pk', flat=True))
        if faltando:
            raise CommandError(f'Cards do CSV que não existem: {sorted(faltando)}')
        try:
            cadeias, ligacao, recusados = montar_cadeias(pares)
        except HistoricoInconsistente as erro:
            raise CommandError(str(erro))
        linhas = linhas_do_historico(cadeias, ligacao)

        for anterior, seguinte in recusados:
            self.stdout.write(self.style.WARNING(
                f'Par recusado ({anterior} -> {seguinte}): contradiz uma ligação comprovada.'))

        self.stdout.write(f'Cards hoje: {sum(len(c) for c in cadeias)}')
        self.stdout.write(f'Cards únicos: {len(cadeias)}')
        self.stdout.write(f'Fotos de sprint: {len(linhas)}')
        for tipo, total in sorted(Counter(l.ligacao for l in linhas).items()):
            self.stdout.write(f'  {CardSprintHistorico.Ligacao(tipo).label}: {total}')

        if not aplicar:
            self.stdout.write('Simulação: nada foi gravado. Use --aplicar.')
            return
        # Depois que as cópias forem juntadas, a origem deste histórico deixa de
        # existir: refazer apagaria o que não dá mais para reconstruir.
        reconstruidas = CardSprintHistorico.objects.exclude(
            ligacao=CardSprintHistorico.Ligacao.VIRADA)
        if reconstruidas.exists() and not refazer:
            raise CommandError('Já existe histórico gravado. Use --refazer para substituir.')
        gravar(linhas)
        self.stdout.write(self.style.SUCCESS('Histórico gravado.'))
