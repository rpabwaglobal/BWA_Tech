"""Log do projeto (PRD RF9 e RF13).

Escrito à mão nos pontos que mudam o projeto, e não por signal: o projeto muda
muito por caminhos que não são ação de gente (a virada de sprint grava
`Project.sprint`, a junção de cadastros apaga linhas), e esses não são "edição"
para quem lê. Ponto novo que muda o projeto de forma que o usuário perceba tem de
chamar `registrar` — `tests_log_projeto` cobre os pontos de hoje.
"""
from .models import ProjetoLog, ProjetoLogAcao

# Campos do cadastro cuja edição entra no log, com o rótulo de leitura.
CAMPOS_EDITAVEIS = {
    'nome': 'Nome',
    'descricao': 'Descrição',
    'gerente_atribuido': 'Gerente',
    'desenvolvedor': 'Desenvolvedor',
    'data_entrega': 'Data de entrega',
}


def _nome_usuario(u):
    if not u:
        return 'Sistema'
    return u.get_full_name() or u.username


def _texto(valor):
    if valor is None or valor == '':
        return ''
    if hasattr(valor, 'get_full_name'):
        return valor.get_full_name() or valor.username
    return str(valor)


def registrar(projeto, acao, usuario=None, detalhe='', antes='', depois=''):
    return ProjetoLog.objects.create(
        projeto_pk=projeto.pk, projeto_nome=projeto.nome,
        usuario_pk=usuario.pk if usuario and usuario.pk else None,
        usuario_nome=_nome_usuario(usuario if usuario and usuario.pk else None),
        acao=acao, detalhe=detalhe[:255], valor_anterior=_texto(antes), valor_novo=_texto(depois),
    )


def foto(projeto):
    """Campo -> valor, para comparar antes e depois de uma edição."""
    return {c: getattr(projeto, c) for c in CAMPOS_EDITAVEIS}


def registrar_edicao(projeto, antes, usuario=None):
    """Uma linha por campo do cadastro que mudou desde `antes` (uma `foto`)."""
    for campo, rotulo in CAMPOS_EDITAVEIS.items():
        if antes[campo] != getattr(projeto, campo):
            registrar(projeto, ProjetoLogAcao.EDITADO, usuario, rotulo,
                      antes[campo], getattr(projeto, campo))
