"""Junta cards duplicados (o mesmo trabalho lançado duas vezes na mesma sprint).

    python manage.py juntar_cards_duplicados --par 2529:2517            # ensaio
    python manage.py juntar_cards_duplicados --par 2529:2517 --executar

Cada `--par` é CARD_QUE_FICA:CARD_DUPLICADO (fica o mais novo). A regra e o porquê estão em
`apps.projects.juntar_duplicados`. Apagar não tem volta: rode sem `--executar` antes.
"""
from django.core.management.base import BaseCommand, CommandError

from apps.projects import juntar_duplicados


class Command(BaseCommand):
    help = 'Junta cards duplicados: o log do duplicado vai para o card que fica.'

    def add_arguments(self, parser):
        parser.add_argument('--par', action='append', required=True,
                            help='CARD_QUE_FICA:CARD_DUPLICADO (repita para vários).')
        parser.add_argument('--executar', action='store_true', help='Grava (sem ele, só ensaia).')

    def handle(self, *args, par, executar=False, **opcoes):
        pares = []
        for texto in par:
            try:
                base, dup = (int(x) for x in texto.split(':'))
            except ValueError:
                raise CommandError(f'Par inválido "{texto}": use CARD_QUE_FICA:CARD_DUPLICADO.')
            pares.append((base, dup))
        # Valida todos antes de gravar qualquer um: um par ruim não deixa a metade feita.
        for base, dup in pares:
            try:
                juntar_duplicados.validar(base, dup)
            except juntar_duplicados.JuncaoRecusada as erro:
                raise CommandError(str(erro))
        for base, dup in pares:
            r = juntar_duplicados.juntar(base, dup, executar=executar)
            self.stdout.write(f'«{r["base"].nome}»: o card {dup} entra no card {base}.')
            self.stdout.write(r['texto'])
        verbo = 'juntados' if executar else 'seriam juntados (ensaio; use --executar)'
        self.stdout.write(self.style.SUCCESS(f'{len(pares)} par(es) {verbo}.'))
