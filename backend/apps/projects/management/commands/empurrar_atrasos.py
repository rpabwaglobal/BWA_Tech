"""Empurra as datas previstas dos cards a desenvolver que ficam atrás de um card atrasado.

Sem `--executar` só mostra o que andaria (ensaio). A regra e o porquê estão em
`apps.projects.empurrar_atrasos`. Em produção ela roda sozinha, uma vez por dia (Celery beat).
"""
from django.core.management.base import BaseCommand

from apps.projects import empurrar_atrasos


class Command(BaseCommand):
    help = 'Empurra as datas previstas dos cards atrás de um card atrasado em andamento.'

    def add_arguments(self, parser):
        parser.add_argument('--executar', action='store_true', help='Grava (sem ele, só ensaia).')

    def handle(self, *args, **opcoes):
        itens = empurrar_atrasos.aplicar() if opcoes['executar'] else empurrar_atrasos.calcular()
        for i in itens:
            self.stdout.write(
                f"{i['responsavel'].username}: «{i['card'].nome}» "
                f"{i['inicio_antes']:%d/%m} a {i['fim_antes']:%d/%m} -> "
                f"{i['inicio_depois']:%d/%m} a {i['fim_depois']:%d/%m} "
                f"(preso por «{i['motivo_card'].nome}»)")
        verbo = 'empurrados' if opcoes['executar'] else 'seriam empurrados (ensaio; use --executar)'
        self.stdout.write(self.style.SUCCESS(f'{len(itens)} card(s) {verbo}.'))
