"""O que a Tela de cards ganha com a TD (RF-14): filtros, ordenação e colunas.

Mora aqui, e não em `projects.tabela_de_cards`, para os campos da TD terem um dono
só. Filtro da TD só devolve card da TD: quem filtra por natureza não quer ver os
cards que nem têm esse campo.

TODO campo de `campos.INICIATIVA` é coluna e está em alguma lista de filtro abaixo;
`tests` falha quando um campo novo fica de fora. Valor inválido é ignorado.
"""
import datetime as dt
from decimal import Decimal, InvalidOperation

from django.db.models import Q, TextField
from django.db.models.functions import Cast

from .campos import INICIATIVA, legivel

IGUAIS = ('natureza', 'unidade', 'dados_sensiveis', 'base_estimativa', 'esforco', 'confianca',
          'motivo_inviabilizacao', 'sistema_recebe')
IDS = ('responsavel_tecnico', 'projeto_destino')
CONTEM = ('dono_processo',)
LISTAS = ('tipos_retorno', 'sistemas_envolvidos')
SIM_OU_NAO = ('aceite_dono',)
#: `td_<campo>_min`: a partir de quanto.
MINIMOS = ('horas_mes', 'custo_mes', 'receita_ano', 'horas_medidas', 'pessoas_impactadas',
           'nota_valor', 'nota_urgencia', 'nota_risco')
#: `td_<campo>_de` e `td_<campo>_ate`.
PERIODOS = ('data_implantacao', 'proximo_passo_em')
#: `td_texto` procura em todos de uma vez.
TEXTOS = ('como_e_hoje', 'volume', 'versao_ddo', 'link_ddo', 'link_prd', 'proximo_passo',
          'riscos', 'fora_escopo')
TEXTOS_EM_LISTA = ('pontos_focais',)

ORDENAVEIS_TD = {
    **{f'td_{c}': f'iniciativa__{c}' for c in (
        'natureza', 'dono_processo', 'horas_mes', 'custo_mes', 'receita_ano', 'horas_medidas',
        'pessoas_impactadas', 'data_implantacao', 'proximo_passo_em')},
    'td_bloqueio': 'iniciativa__bloqueio_desde',
}

#: Colunas da tabela e da exportação.
COLUNAS = tuple(INICIATIVA)


def _numero(texto):
    try:
        n = Decimal(texto.replace(',', '.'))
    except InvalidOperation:
        return None
    # `Decimal` aceita "NaN" e "Infinity", e o banco recusa os dois com erro 500.
    return n if n.is_finite() and 0 <= n < 10 ** 10 else None


def _dia(texto):
    try:
        return dt.date.fromisoformat(texto)
    except ValueError:
        return None


def filtrar_td(queryset, params):
    def ler(nome):
        return (params.get(f'td_{nome}') or '').strip()

    f = {}
    for campo in IGUAIS:
        if ler(campo):
            f[f'iniciativa__{campo}'] = ler(campo)
    for campo in IDS:
        if ler(campo).isdecimal():
            f[f'iniciativa__{campo}_id'] = ler(campo)
    for campo in CONTEM:
        if ler(campo):
            f[f'iniciativa__{campo}__icontains'] = ler(campo)
    for campo in LISTAS:
        if ler(campo):
            f[f'iniciativa__{campo}__contains'] = [ler(campo)]
    for campo, coluna in (('bloqueado', 'bloqueado'), *((c, c) for c in SIM_OU_NAO)):
        if ler(campo) in ('sim', 'nao'):
            f[f'iniciativa__{coluna}'] = ler(campo) == 'sim'
    for campo in MINIMOS:
        minimo = _numero(ler(f'{campo}_min')) if ler(f'{campo}_min') else None
        if minimo is not None:
            f[f'iniciativa__{campo}__gte'] = minimo
    for campo in PERIODOS:
        for lado, op in (('de', 'gte'), ('ate', 'lte')):
            dia = _dia(ler(f'{campo}_{lado}'))
            if dia:
                f[f'iniciativa__{campo}__{op}'] = dia
    queryset = queryset.filter(**f)

    if ler('texto'):
        ou = Q()
        for campo in TEXTOS:
            ou |= Q(**{f'iniciativa__{campo}__icontains': ler('texto')})
        for campo in TEXTOS_EM_LISTA:
            # O JSON guarda o acento escapado ou não conforme quem gravou; o cast do
            # Postgres sobre `jsonb` devolve sempre o texto legível.
            queryset = queryset.annotate(**{
                f'_td_{campo}': Cast(f'iniciativa__{campo}', TextField())})
            ou |= Q(**{f'_td_{campo}__icontains': ler('texto')})
        queryset = queryset.filter(ou)
    return queryset


def colunas(ini):
    """{campo: texto legível}, mais a pontuação, o bloqueio e o motivo da saída."""
    from .regras import pontuacao

    nota = pontuacao(ini)
    return {
        **{c: legivel(ini, c) for c in COLUNAS},
        'pontuacao': str(nota).replace('.', ',') if nota is not None else '',
        'bloqueio': (f'{ini.bloqueio_de_quem}: {ini.bloqueio_motivo}' if ini.bloqueado else ''),
        'motivo_inviabilizacao': ini.get_motivo_inviabilizacao_display(),
    }
