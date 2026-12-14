"""Apoio aos testes que criam card pela API (RF1 do PRD de dez/2026).

Card novo criado por pessoa agora EXIGE Prioridade, Área, Tipo, Solicitante e
Contato. Testes que só precisam de "um card" para exercitar outra coisa (sprint,
feedback, notificação) usam `CAMPOS_NOVOS_DO_CARD` no corpo do POST e chamam
`simular_portal_de_contatos` no `setUp`, para o Contato ser validado sem Portal.

O nome do arquivo NÃO começa com `test`: é importado como apoio, nunca coletado.
"""
from unittest import mock

#: Os cinco campos obrigatórios do card novo, com valores válidos. O Solicitante
#: é a opção FIXA de "Gestão" (não depende do Portal); o Contato é o id que
#: `simular_portal_de_contatos` aceita.
CAMPOS_NOVOS_DO_CARD = {
    'prioridade': 'demais_pedidos',
    'area': 'sistema',
    'tipo': 'feature',
    'solicitante_id': 'transformacao-digital',
    'contato_id': 'contato-de-teste',
}

_CONTATO = {'id': 'contato-de-teste', 'nome': 'Contato de Teste', 'setor': 'Tecnologia'}


def simular_portal_de_contatos(testcase):
    """Faz `contato_valido` reconhecer o contato de teste, sem ir ao Portal."""
    patcher = mock.patch(
        'apps.formularios.portal_catalogo.contato_valido',
        side_effect=lambda valor_id: _CONTATO if valor_id == _CONTATO['id'] else None)
    patcher.start()
    testcase.addCleanup(patcher.stop)
