"""
Relatório Executivo — 1 página de KPIs principais.

Filtros: period_start / period_end (opcional)
"""
from __future__ import annotations

from typing import Any

from django.utils import timezone

from apps.projects.models import (
    Card,
    CardDateChangeRequestStatus,
    CardDueDateChangeRequest,
    Project,
    Sprint,
)
from ..suporte import contar_resolvidos_no_periodo
from apps.suggestions.models import ProjectSuggestion

from .base import BaseReport, FilterDisplay, TableColumn
from ..periodo import fim_do_periodo, inicio_do_periodo
from .dev_time_stats import aggregate_dev_time
from apps.projects.prazo import entregue_no_prazo, q_prazo_vencido
from apps.projects.historico_sprint import cards_fora_do_arquivo


class Report(BaseReport):
    type_id = 'executive'
    title = 'Executivo (KPIs)'
    subtitle = 'Visão consolidada em uma página'
    template_name = 'reports/executive.html'
    orientation = 'portrait'

    def fetch_data(self) -> dict[str, Any]:
        self.set_progress(20, 'Calculando KPIs...')
        now = timezone.now()
        period_start = inicio_do_periodo(self.filters.get('period_start'))
        # Fronteira ABERTA (início do dia seguinte): ver apps/reports/periodo.py.
        period_end = fim_do_periodo(self.filters.get('period_end'))

        cards = self.cards_visiveis().filter(pk__in=cards_fora_do_arquivo(), projeto__is_system=False)
        delivered = cards.filter(status='finalizado', finalizado_em__isnull=False)
        # Tipo de data do filtro: default 'delivered' (relatório executivo é
        # sobre entregas), opcional 'created' (criação).
        date_field = 'created_at' if (
            (self.filters.get('period_date_type') or 'delivered') == 'created'
        ) else 'finalizado_em'
        if period_start:
            delivered = delivered.filter(**{f'{date_field}__gte': period_start})
        if period_end:
            delivered = delivered.filter(**{f'{date_field}__lt': period_end})
        delivered_list = list(delivered.select_related('projeto'))

        # On-time
        with_due = [c for c in delivered_list if c.data_fim]
        on_time = sum(1 for c in with_due if entregue_no_prazo(c))
        on_time_pct = round(on_time * 100 / len(with_due), 1) if with_due else None

        # Tempo médio em desenvolvimento (campos persistidos)
        dev_time = aggregate_dev_time(delivered_list)

        # Sprint ativa
        active_sprint = self.sprints_visiveis().filter(finalizada=False).order_by('-data_inicio').first()

        # Em aberto atrasados
        open_late = cards.exclude(status__in=['finalizado', 'inviabilizado']).filter(q_prazo_vencido(agora=now)).count()

        # Top usuário do período
        per_user: dict[int, dict[str, Any]] = {}
        for c in delivered_list:
            if not c.responsavel_id:
                continue
            row = per_user.setdefault(c.responsavel_id, {'name': '', 'count': 0})
            row['name'] = (
                f'{c.responsavel.first_name} {c.responsavel.last_name}'.strip()
                if c.responsavel else ''
            )
            row['count'] += 1
        top_user = max(per_user.values(), key=lambda r: r['count'], default=None)

        # Projetos ativos
        active_projects = self.projetos_visiveis().filter(arquivado=False, is_system=False).count()

        # Operação geral (filtrada pelo mesmo período do report).
        #
        # `support_resolved`: chamados resolvidos DENTRO da janela, medidos
        # pela data em que o card foi movido de etapa pela última vez.
        #
        # ERA `data_atualizacao`, E ESTAVA ERRADO. Aquele campo é `auto_now`:
        # reescrito em QUALQUER save — mover entre abas, o proxy do portal
        # re-tocando o registro, corrigir uma nota. Um chamado resolvido em
        # 30/09 e tocado em 02/10 saía de setembro e aparecia em outubro, e
        # quem puxava o relatório do mês não fechava a conta com o que a
        # equipe tinha entregue.
        #
        # A tela de Métricas já havia abandonado esse campo pelo mesmo motivo
        # e passado a usar a timeline; o relatório ficou para trás. Agora os
        # dois leem a MESMA fonte e devolvem o mesmo número.
        #
        # Chamado resolvido SEM evento de troca de etapa registrado fica de
        # fora: sem data de conclusão ele não pertence a mês nenhum, e entrar
        # com a data errada é pior que não entrar. A tela de Métricas mostra
        # um aviso com a contagem desses casos.
        # `date_changes_approved`: solicitações que efetivamente mudaram a
        # data de entrega (status 'approved', usa `reviewed_at`).
        # `projects_proposed`: TODAS as sugestões abertas no período, sem
        # filtrar por status (a "proposição" é o evento que conta).
        self.set_progress(80, 'Apurando operação geral...')
        support_resolved = contar_resolvidos_no_periodo(period_start, period_end)

        date_changes_qs = CardDueDateChangeRequest.objects.filter(
            status=CardDateChangeRequestStatus.APPROVED,
        )
        if period_start:
            date_changes_qs = date_changes_qs.filter(reviewed_at__gte=period_start)
        if period_end:
            date_changes_qs = date_changes_qs.filter(reviewed_at__lt=period_end)
        date_changes_approved = date_changes_qs.count()

        suggestions_qs = ProjectSuggestion.objects.all()
        if period_start:
            suggestions_qs = suggestions_qs.filter(created_at__gte=period_start)
        if period_end:
            suggestions_qs = suggestions_qs.filter(created_at__lt=period_end)
        projects_proposed = suggestions_qs.count()

        self.set_progress(95, 'Finalizando...')
        return {
            'total_delivered': len(delivered_list),
            'on_time': on_time,
            'on_time_pct': on_time_pct,
            'late_total': (len(with_due) - on_time) if with_due else 0,
            'avg_cycle': dev_time.get('avg_dias_corridos'),
            'avg_dias_uteis': dev_time.get('avg_dias_uteis'),
            'avg_horas_uteis': dev_time.get('avg_horas_uteis'),
            'dev_time_count': dev_time.get('count', 0),
            'active_sprint': active_sprint,
            'active_projects': active_projects,
            'open_late': open_late,
            'top_user': top_user,
            'support_resolved': support_resolved,
            'date_changes_approved': date_changes_approved,
            'projects_proposed': projects_proposed,
        }

    def filters_display(self, data: Any) -> list[FilterDisplay]:
        ps = self.filters.get('period_start')
        pe = self.filters.get('period_end')
        if not ps and not pe:
            return [FilterDisplay('Período', 'Todo o histórico')]
        type_label = {
            'created': 'criação',
            'delivered': 'entrega',
        }.get(self.filters.get('period_date_type') or 'delivered', 'entrega')
        return [FilterDisplay(
            f'Período ({type_label})',
            f'{ps or "?"} → {pe or "?"}',
        )]

    def build_context(self, data: dict[str, Any]) -> dict[str, Any]:
        return data

    # Executivo não tem export tabular (é uma única página de resumo).
    # Se chamarem xlsx/csv, vai estourar NotImplementedError — UI vai mostrar.
    def table_columns(self) -> list[TableColumn]:
        return []
