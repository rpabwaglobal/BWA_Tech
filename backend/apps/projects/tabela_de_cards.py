"""Tela de cards (PRD RF7): a tabela com todos os cards, filtros e ordenação.

Vive fora de `views.py` para a regra de filtro e de ordenação ser testável sem
HTTP. Quem escopa por setor é o `CardViewSet.get_queryset()`: aqui só se afunila.
"""
import datetime as dt

from django.db.models import Q

from apps.transformacao.tabela import ORDENAVEIS_TD, filtrar_td

# Filtros de igualdade: parâmetro -> campo.
IGUAIS = {
    # Um card só: é como as telas que listam cards por outro caminho (Capacidade) abrem a linha dele.
    'id': 'id',
    'projeto': 'projeto_id',
    'sprint': 'sprint_id',
    'status': 'status',
    'area': 'area',
    'tipo': 'tipo',
    'prioridade': 'prioridade',
    'responsavel': 'responsavel_id',
}

# Texto livre: o Solicitante e o Contato guardam o nome junto do id (o Portal é externo).
CONTEM = {
    'solicitante': 'solicitante_nome',
    'contato': 'contato_nome',
}

# Período de cada data: prefixo do parâmetro (`<prefixo>_de` e `<prefixo>_ate`) -> campo.
# As reais e a criação são data e hora, então se compara o DIA (`__date`).
PERIODOS = {
    'criacao': 'created_at__date',
    'inicio': 'data_inicio__date',
    'entrega': 'data_fim__date',
    'inicio_prevista': 'data_inicio_prevista',
    'fim_prevista': 'data_fim_prevista',
    'prazo_solicitante': 'prazo_solicitante',
}

# Colunas ordenáveis. Lista fechada: `ordem` vem do cliente e não pode virar um
# `order_by` livre (ordenar por um campo relacionado qualquer vaza e pesa).
ORDENAVEIS = {
    'nome': 'nome',
    'projeto': 'projeto__nome',
    'sprint': 'sprint__data_inicio',
    'status': 'status',
    'area': 'area',
    'tipo': 'tipo',
    'prioridade': 'prioridade',
    'solicitante': 'solicitante_nome',
    'contato': 'contato_nome',
    'responsavel': 'responsavel__first_name',
    'criacao': 'created_at',
    'inicio': 'data_inicio',
    'entrega': 'data_fim',
    'inicio_prevista': 'data_inicio_prevista',
    'fim_prevista': 'data_fim_prevista',
    'prazo_solicitante': 'prazo_solicitante',
}


def _dia(texto):
    try:
        return dt.date.fromisoformat((texto or '').strip())
    except ValueError:
        return None


def filtrar(queryset, params):
    """Aplica os filtros de `params` (um `QueryDict` ou dict). Valor inválido é ignorado."""
    busca = (params.get('busca') or '').strip()
    if busca:
        queryset = queryset.filter(nome__icontains=busca)
    for param, campo in IGUAIS.items():
        valor = (params.get(param) or '').strip()
        if valor:
            queryset = queryset.filter(**{campo: valor}) if (
                not (campo.endswith('_id') or campo == 'id') or valor.isdigit()) else queryset
    for param, campo in CONTEM.items():
        valor = (params.get(param) or '').strip()
        if valor:
            queryset = queryset.filter(**{f'{campo}__icontains': valor})
    for prefixo, campo in PERIODOS.items():
        de, ate = _dia(params.get(f'{prefixo}_de')), _dia(params.get(f'{prefixo}_ate'))
        if de:
            queryset = queryset.filter(**{f'{campo}__gte': de})
        if ate:
            queryset = queryset.filter(**{f'{campo}__lte': ate})
    return filtrar_td(queryset, params)


def ordenar(queryset, ordem):
    """`ordem` é uma coluna, com `-` na frente para decrescente. Fora da lista, a
    mais recente primeiro. O desempate por `-id` mantém a paginação estável."""
    campo = (ordem or '').lstrip('-')
    colunas = {**ORDENAVEIS, **ORDENAVEIS_TD}
    if campo not in colunas:
        return queryset.order_by('-created_at', '-id')
    sinal = '-' if (ordem or '').startswith('-') else ''
    # Datas vazias vão para o fim, nos dois sentidos: ordenar por prazo e abrir
    # com mil linhas sem prazo não ajuda ninguém.
    from django.db.models import F
    expressao = F(colunas[campo])
    expressao = expressao.desc(nulls_last=True) if sinal else expressao.asc(nulls_last=True)
    return queryset.order_by(expressao, '-id')
