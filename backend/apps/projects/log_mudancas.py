"""Captura do log de mudanças do card (PRD RF3).

COMO FUNCIONA
O `pre_save` do Card tira uma FOTO dos campos como estão no banco; o `post_save`
tira outra e grava uma linha em `CardMudanca` para cada campo que mudou. As duas
rodam dentro do `Card.save()`, que é atômico: se a linha do log falha, o card não
é gravado (requisito não funcional "mudança e log gravados juntos").

O QUE ESCAPA DESTE CAMINHO
`Card.objects.filter(...).update(...)` não dispara signal. Os pontos de escrita em
massa que importam têm de chamar `registrar_em_massa` (ver `kanban_move_cards` e a
desatribuição por conta desativada). Um campo NOVO no `Card` não pode passar em
branco: `tests_log_mudancas` compara o modelo inteiro contra `CAMPOS` e `IGNORADOS`
e falha até que alguém decida se o campo entra no log.
"""
import json

from django.utils import timezone

from apps.transformacao.etapas import ROTULOS as ROTULOS_DA_TD

from .models import CardMudanca, CardMudancaAcao, CardMudancaTipoData

# campo lógico -> (rótulo, campos do model que ele cobre, tipo de data)
# Solicitante e Contato são 2-3 colunas no banco, mas UM campo para quem lê o log.
CAMPOS = {
    'nome': ('Nome', {'nome'}, ''),
    'descricao': ('Descrição / Instruções', {'descricao'}, ''),
    'script_url': ('Link do Script', {'script_url'}, ''),
    'links': ('Links adicionais', {'links'}, ''),
    'projeto': ('Projeto', {'projeto'}, ''),
    'status': ('Status', {'status'}, ''),
    'responsavel': ('Responsável', {'responsavel'}, ''),
    'prioridade': ('Prioridade', {'prioridade'}, ''),
    'area': ('Área', {'area'}, ''),
    'tipo': ('Tipo', {'tipo'}, ''),
    'solicitante': ('Solicitante', {'solicitante_id', 'solicitante_nome'}, ''),
    'contato': ('Contato', {'contato_id', 'contato_nome', 'contato_setor'}, ''),
    'data_inicio': ('Data e Hora de Início', {'data_inicio'}, CardMudancaTipoData.REAL),
    'data_fim': ('Prazo de Entrega', {'data_fim'}, CardMudancaTipoData.REAL),
    'data_inicio_prevista': ('Data Início Prevista', {'data_inicio_prevista'}, CardMudancaTipoData.PREVISTA),
    'data_fim_prevista': ('Data Fim Prevista', {'data_fim_prevista'}, CardMudancaTipoData.PREVISTA),
    # Data informada ao solicitante: não é nem real nem prevista.
    'prazo_solicitante': ('Prazo para o Solicitante', {'prazo_solicitante'}, ''),
    'complexidade': ('Complexidade', {'complexidade_selected_items',
                                      'complexidade_selected_development',
                                      'complexidade_custom_items'}, ''),
    'card_comment': ('Comentário do card', {'card_comment'}, ''),
    'gerar_formulario_feedback': ('Gerar formulário de feedback', {'gerar_formulario_feedback'}, ''),
}

# Campos do model que ficam FORA do log, e por quê.
IGNORADOS = {
    'id': 'identidade',
    'created_at': 'carimbo automático',
    'updated_at': 'carimbo automático',
    'criado_por': 'definido na criação e nunca muda',
    'finalizado_em': 'derivado do status (já está em Status)',
    'segundos_corridos_desenvolvimento': 'métrica derivada das datas',
    'dias_uteis_desenvolvimento': 'métrica derivada das datas',
    'minutos_uteis_desenvolvimento': 'métrica derivada das datas',
    'setor': 'espelho do setor do projeto (já está em Projeto)',
    # RF9, etapa 1: espelho da sprint do projeto. Quando a virada passar a MOVER o
    # card, esta linha sai daqui e a mudança de sprint ganha o seu próprio registro.
    'sprint': 'espelho da sprint do projeto (a virada de sprint tem o próprio evento no log)',
    'demanda_processos': 'vínculo com a demanda do Portal, gravado na criação e não editável',
}


def _legivel(card, nome):
    """Texto de um campo lógico como o log mostra (valor de exibição)."""
    if nome == 'projeto':
        return card.projeto.nome if card.projeto_id else ''
    if nome == 'responsavel':
        u = card.responsavel if card.responsavel_id else None
        return (u.get_full_name() or u.username) if u else ''
    if nome == 'solicitante':
        return card.solicitante_nome or card.solicitante_id or ''
    if nome == 'contato':
        if not (card.contato_nome or card.contato_id):
            return ''
        base = card.contato_nome or card.contato_id
        return f'{base} · {card.contato_setor}' if card.contato_setor else base
    if nome == 'complexidade':
        return json.dumps({
            'itens': card.complexidade_selected_items or [],
            'desenvolvimento': card.complexidade_selected_development or '',
            'personalizados': card.complexidade_custom_items or [],
        }, ensure_ascii=False, sort_keys=True) if (
            card.complexidade_selected_items or card.complexidade_selected_development
            or card.complexidade_custom_items) else ''
    if nome == 'status' and card.status in ROTULOS_DA_TD:
        return ROTULOS_DA_TD[card.status]
    valor = getattr(card, nome)
    if valor is None or valor == '':
        return ''
    if isinstance(valor, bool):
        return 'Sim' if valor else 'Não'
    if hasattr(valor, 'hour'):  # datetime
        return timezone.localtime(valor).strftime('%d/%m/%Y %H:%M:%S') if timezone.is_aware(valor) \
            else valor.strftime('%d/%m/%Y %H:%M:%S')
    if hasattr(valor, 'strftime'):  # date
        return valor.strftime('%d/%m/%Y')
    if isinstance(valor, (list, dict)):
        return json.dumps(valor, ensure_ascii=False, sort_keys=True) if valor else ''
    campo = card._meta.get_field(nome)
    if campo.choices:
        return dict(campo.choices).get(valor, valor)
    return str(valor)


def foto(card):
    """Campo lógico -> texto de exibição, no estado atual do objeto."""
    return {nome: _legivel(card, nome) for nome in CAMPOS}


def _autor(card):
    return getattr(card, '_request_user', None) or getattr(card, '_updated_by', None)


def _nome_usuario(u):
    if not u:
        return 'Sistema'
    return u.get_full_name() or u.username


def registrar_mudancas(card, anterior, criado, update_fields=None):
    """Grava uma linha por campo que mudou entre `anterior` e o estado atual.

    `anterior` é a `foto()` tirada no `pre_save` (None na criação). Com
    `update_fields`, só entram os campos que o `save` realmente persistiu.
    """
    atual = foto(card)
    autor = _autor(card)
    acao = getattr(card, '_log_acao', CardMudancaAcao.ALTERACAO)
    motivo = getattr(card, '_log_motivo', '') or ('Criação do card' if criado else '')
    aprovado_por = getattr(card, '_log_aprovado_por', '')
    linhas = []
    for nome, (rotulo, colunas, tipo_data) in CAMPOS.items():
        if update_fields is not None and not (colunas & set(update_fields)
                                              or (nome in ('projeto', 'responsavel')
                                                  and f'{nome}_id' in update_fields)):
            continue
        antes = '' if criado else (anterior or {}).get(nome, '')
        depois = atual[nome]
        if antes == depois:
            continue
        linhas.append(CardMudanca(
            card_pk=card.pk, card_nome=card.nome,
            usuario_pk=autor.pk if autor else None, usuario_nome=_nome_usuario(autor),
            campo=nome, campo_rotulo=rotulo,
            valor_anterior=antes, valor_novo=depois,
            tipo_data=tipo_data, acao=acao, motivo=motivo, aprovado_por=aprovado_por,
        ))
    if linhas:
        CardMudanca.objects.bulk_create(linhas)
    return linhas


def registrar_em_massa(cards, campo, antes_por_card, depois, usuario=None, motivo=''):
    """Linhas de log para escritas em massa (`queryset.update`), que não passam
    pelo signal. `antes_por_card` é {card_pk: texto anterior}; `depois`, o texto novo.
    """
    rotulo, _, tipo_data = CAMPOS[campo]
    CardMudanca.objects.bulk_create([
        CardMudanca(
            card_pk=c.pk, card_nome=c.nome,
            usuario_pk=usuario.pk if usuario else None, usuario_nome=_nome_usuario(usuario),
            campo=campo, campo_rotulo=rotulo,
            valor_anterior=antes_por_card.get(c.pk, ''), valor_novo=depois,
            tipo_data=tipo_data, acao=CardMudancaAcao.ALTERACAO, motivo=motivo,
        )
        for c in cards
        if antes_por_card.get(c.pk, '') != depois
    ])
