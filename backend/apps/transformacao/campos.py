"""Os campos editáveis do card da TD e como cada um aparece na timeline.

Um campo novo em `Iniciativa` tem de entrar em `INICIATIVA` ou em `FORA_DA_TIMELINE`:
`tests` compara o modelo com estas listas e falha até alguém decidir (RF-13).
"""
from decimal import Decimal

from apps.projects.models import CardArea, CardType, Priority

from .opcoes import TipoRetorno

CARD = {
    'nome': 'Nome',
    'descricao': 'Descrição',
    'responsavel': 'Responsável',
    'solicitante_nome': 'Solicitante',
    'contato_nome': 'Contato',
    'prioridade': 'Prioridade',
    'area': 'Área',
    'tipo': 'Tipo',
    'prazo_solicitante': 'Prazo para o solicitante',
    'links': 'Links',
}

INICIATIVA = {
    'unidade': 'Unidade',
    'dono_processo': 'Dono do processo',
    'pontos_focais': 'Pontos focais',
    'natureza': 'Natureza',
    'como_e_hoje': 'Como é feito hoje',
    'sistema_recebe': 'Sistema que recebe a solução',
    'sistemas_envolvidos': 'Sistemas envolvidos',
    'dados_sensiveis': 'Dados sensíveis',
    'responsavel_tecnico': 'Responsável técnico',
    'tipos_retorno': 'Tipo de retorno',
    'horas_mes': 'Horas economizadas por mês',
    'custo_mes': 'Custo evitado (R$ por mês)',
    'receita_ano': 'Receita estimada (R$ por ano)',
    'volume': 'Volume afetado',
    'pessoas_impactadas': 'Pessoas impactadas',
    'base_estimativa': 'Base da estimativa',
    'horas_medidas': 'Horas medidas por mês',
    'nota_valor': 'Nota de valor',
    'nota_urgencia': 'Nota de urgência',
    'nota_risco': 'Nota de redução de risco',
    'esforco': 'Esforço',
    'confianca': 'Confiança',
    'versao_ddo': 'Versão do DDO',
    'link_ddo': 'Link do DDO',
    'link_prd': 'Link do PRD',
    'proximo_passo': 'Próximo passo',
    'proximo_passo_em': 'Data do próximo passo',
    'riscos': 'Riscos',
    'fora_escopo': 'Fora do escopo',
    'projeto_destino': 'Projeto sugerido',
    'aceite_dono': 'Aceite do dono do processo',
    'data_implantacao': 'Data de implantação',
}

#: Mudam por ações próprias, que escrevem a própria linha na timeline.
FORA_DA_TIMELINE = {
    'card', 'etapa_desde', 'prioridade_automatica',
    'bloqueado', 'bloqueio_motivo', 'bloqueio_de_quem', 'bloqueio_desde',
    'motivo_inviabilizacao', 'observacao_inviabilizacao',
}

_LISTAS = {'prioridade': dict(Priority.choices), 'area': dict(CardArea.choices),
           'tipo': dict(CardType.choices), 'tipos_retorno': dict(TipoRetorno.choices)}


def legivel(objeto, campo):
    valor = getattr(objeto, campo)
    if valor is None or valor == '' or valor == []:
        return ''
    if isinstance(valor, bool):
        return 'Sim' if valor else 'Não'
    if hasattr(valor, 'get_full_name'):
        return valor.get_full_name() or valor.username
    if hasattr(valor, 'strftime'):
        return valor.strftime('%d/%m/%Y')
    if campo == 'links':
        return ', '.join(f'{x["label"]} ({x["url"]})' if x.get('label') else x['url'] for x in valor)
    if isinstance(valor, list):
        nomes = _LISTAS.get(campo, {})
        return ', '.join(str(nomes.get(v, v)) for v in valor)
    if campo in _LISTAS:
        return str(_LISTAS[campo].get(valor, valor))
    if isinstance(valor, Decimal):
        return f'{valor:.2f}'.rstrip('0').rstrip('.').replace('.', ',')
    if objeto._meta.get_field(campo).choices:
        return str(dict(objeto._meta.get_field(campo).choices).get(valor, valor))
    return str(getattr(valor, 'nome', valor))


def retrato(ini):
    """Rótulo -> texto de todos os campos, para comparar antes e depois."""
    return {**{r: legivel(ini.card, c) for c, r in CARD.items()},
            **{r: legivel(ini, c) for c, r in INICIATIVA.items()}}
