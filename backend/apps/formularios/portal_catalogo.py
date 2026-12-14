"""Listas do Portal BWA que o formulário de card precisa: setores e colaboradores.

RF1 do PRD de dez/2026: o card passa a ter **Solicitante** (um setor) e
**Contato** (um colaborador), e as duas listas moram no Portal, não aqui.

TRÊS CAMADAS, nesta ordem:

  1. memória do processo — responde rápido por 1 hora (`TTL_MEMORIA_SEG`);
  2. `PortalSnapshot` (banco), se for RECENTE (`SNAPSHOT_FRESCO_SEG`) — é o que
     a tarefa horária regrava. Serve de cache COMPARTILHADO: a memória do Celery
     não é a do servidor web, então sem isto o primeiro acesso depois de cada
     reinício esperaria a ida ao Portal (medido: ~3 s para setores e ~8 s para
     os ~630 colaboradores, em 4 páginas);
  3. o Portal — a fonte de verdade, consultado quando as duas acima vencem. Se
     ele falhar, volta-se ao banco, mesmo velho: é a última lista que deu certo.
     Sem ela, Portal fora do ar = ninguém cria card (os dois campos são
     obrigatórios).

A memória do Django não é compartilhada nem sobrevive a reinício (o projeto não
configura `CACHES`), por isso a cópia de segurança é uma tabela. A tarefa
`atualizar_catalogo_portal` regrava as duas a cada hora, para a cópia existir
mesmo que ninguém tenha aberto o formulário antes da queda.

PRIVACIDADE. A listagem de usuários internos do Portal devolve CPF, data de
nascimento e e-mail. Nada disso entra aqui: de cada colaborador só sai
`uuid`, nome e nome do setor — e é só isso que vai para a memória, para o banco e
para a tela. Se um dia um campo novo for necessário, acrescente-o em
`_colaborador_enxuto` de propósito; não "repasse o resto".
"""
from __future__ import annotations

import logging
import unicodedata

import requests
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from .models import PortalSnapshot
from .portal_auth import (PortalLoginError, invalidate_portal_token_cache,
                          login_on_portal_cached)
from .portal_disjuntor import PortalIndisponivel, disjuntor

logger = logging.getLogger(__name__)

SETORES = 'setores'
COLABORADORES = 'colaboradores'

#: Quanto a memória confia numa lista antes de perguntar de novo ao Portal.
TTL_MEMORIA_SEG = 3600
#: Até quando a cópia do banco vale como lista "em dia" sem ir ao Portal. Um
#: pouco acima do intervalo da tarefa (1 h), para uma execução que falhe uma vez
#: não obrigar o servidor web a ir ao Portal.
SNAPSHOT_FRESCO_SEG = 5400
#: Mesmo (conexão, leitura) do proxy do Suporte: não segurar o formulário por
#: causa de um Portal lento.
TEMPO_LIMITE = (4, 15)
#: Máximo que o Portal aceita por página (`MAX_LIMIT` do repositório dele).
LIMITE_POR_PAGINA = 200
#: Teto de páginas por lista. Existe para um cursor que nunca acaba não prender o
#: processo num laço: 50 × 200 = 10.000 itens, muito acima da empresa.
MAX_PAGINAS = 50

#: Opção fixa do grupo "Gestão" do Solicitante. Não existe no Portal: é uma
#: subdivisão interna do setor de Tecnologia, por decisão de produto.
SOLICITANTE_FIXO = {'id': 'transformacao-digital', 'nome': 'Transformação Digital'}

_SIGLAS = {'TIC', 'BPO', 'RH', 'TI'}
_MINUSCULAS = {'de', 'da', 'do', 'das', 'dos', 'e'}


class CatalogoIndisponivel(Exception):
    """Portal fora do ar E nenhuma cópia guardada: não há o que mostrar."""


def normalizar_nome_setor(nome: str) -> str:
    """"GESTÃO DE GENTE" → "Gestão de Gente". O Portal manda setor em CAIXA ALTA.

    Só converte o que vem inteiro em maiúsculas: nome já escrito em caixa mista
    foi escolhido por alguém e fica como está. Siglas (TIC, BPO...) mantêm a
    caixa alta, e as preposições vão em minúscula, exceto na primeira palavra.
    """
    nome = (nome or '').strip()
    if not nome or not nome.isupper():
        return nome
    palavras = []
    for i, palavra in enumerate(nome.split()):
        if palavra in _SIGLAS:
            palavras.append(palavra)
        elif i > 0 and palavra.lower() in _MINUSCULAS:
            palavras.append(palavra.lower())
        else:
            palavras.append(palavra[:1].upper() + palavra[1:].lower())
    return ' '.join(palavras)


def _sem_acento(texto: str) -> str:
    base = unicodedata.normalize('NFD', texto or '')
    return ''.join(c for c in base if unicodedata.category(c) != 'Mn').casefold()


# ── ida ao Portal ───────────────────────────────────────────────────────────

def _get(path: str, params: dict) -> dict:
    """GET autenticado no Portal, respeitando o disjuntor do Suporte.

    Compartilha o MESMO disjuntor do proxy: se o Suporte já descobriu que o
    Portal caiu, esta chamada nem tenta a rede (levanta `PortalIndisponivel`).
    Uma falha de rede aqui também alimenta o disjuntor, pelo mesmo motivo.
    """
    base = (getattr(settings, 'PORTAL_BASE_URL', '') or '').strip().rstrip('/')
    if not base:
        raise PortalLoginError('PORTAL_BASE_URL não configurada.')
    disjuntor.antes_de_tentar()
    url = f'{base}{path}'
    try:
        for tentativa in (1, 2):
            token = login_on_portal_cached()
            resp = requests.get(
                url, params=params, timeout=TEMPO_LIMITE,
                headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json'})
            if resp.status_code == 401 and tentativa == 1:
                invalidate_portal_token_cache()
                continue
            break
    except requests.RequestException:
        disjuntor.registrar_falha()
        raise
    disjuntor.registrar_sucesso()
    resp.raise_for_status()
    return resp.json()


def _paginar(path: str, params: dict) -> list[dict]:
    """Segue o cursor do Portal até o fim (ou até `MAX_PAGINAS`)."""
    itens: list[dict] = []
    cursor = None
    for _ in range(MAX_PAGINAS):
        pedido = {**params, 'limit': LIMITE_POR_PAGINA}
        if cursor:
            pedido['cursor'] = cursor
        pagina = _get(path, pedido)
        itens.extend(pagina.get('items') or [])
        cursor = pagina.get('next_cursor')
        if not pagina.get('has_next') or not cursor:
            return itens
    logger.warning('Portal %s: parei em %s páginas (cursor sem fim?).', path, MAX_PAGINAS)
    return itens


def _colaborador_enxuto(bruto: dict) -> dict:
    """O ÚNICO lugar que decide o que de um colaborador sai do Portal.

    Ver "PRIVACIDADE" no topo do módulo: CPF, nascimento e e-mail não passam.
    """
    setor = bruto.get('setor') or {}
    return {
        'id': bruto['uuid'],
        'nome': (bruto.get('nome_exibicao') or bruto.get('nome_completo') or '').strip(),
        'setor': normalizar_nome_setor(setor.get('nome') or ''),
    }


def _buscar_setores() -> list[dict]:
    brutos = _paginar('/api/organizacional/listar-setores/', {'ativo': 'true'})
    itens = [{'id': s['uuid'], 'nome': normalizar_nome_setor(s['nome'])}
             for s in brutos if s.get('uuid') and s.get('nome')]
    return sorted(itens, key=lambda s: _sem_acento(s['nome']))


def _buscar_colaboradores() -> list[dict]:
    brutos = _paginar('/api/usuarios/usuarios-internos/', {'user__ativo': 'true'})
    itens = [_colaborador_enxuto(u) for u in brutos if u.get('uuid')]
    itens = [c for c in itens if c['nome']]
    return sorted(itens, key=lambda c: _sem_acento(c['nome']))


_BUSCADORES = {SETORES: _buscar_setores, COLABORADORES: _buscar_colaboradores}


# ── camadas ────────────────────────────────────────────────────────────────

def _chave_memoria(chave: str) -> str:
    return f'portal_catalogo:{chave}'


def atualizar(chave: str) -> list[dict]:
    """Vai ao Portal, e se deu certo grava memória E cópia no banco.

    Quem chama trata a exceção. É também o que a tarefa horária usa.
    """
    itens = _BUSCADORES[chave]()
    agora = timezone.now()
    PortalSnapshot.objects.update_or_create(
        chave=chave, defaults={'payload': itens, 'atualizado_em': agora})
    cache.set(_chave_memoria(chave), {'itens': itens, 'atualizado_em': agora.isoformat()},
              TTL_MEMORIA_SEG)
    return itens


def obter(chave: str) -> dict:
    """`{'itens': [...], 'desatualizado': bool, 'atualizado_em': iso | None}`.

    `desatualizado=True` quando o Portal falhou e a lista é a cópia do banco —
    a tela mostra o aviso com a data. Sem cópia nenhuma, levanta
    `CatalogoIndisponivel`.
    """
    quente = cache.get(_chave_memoria(chave))
    if quente is not None:
        return {'itens': quente['itens'], 'desatualizado': False,
                'atualizado_em': quente['atualizado_em']}
    copia = PortalSnapshot.objects.filter(chave=chave).first()
    if copia is not None and (timezone.now() - copia.atualizado_em).total_seconds() < SNAPSHOT_FRESCO_SEG:
        cache.set(_chave_memoria(chave),
                  {'itens': copia.payload, 'atualizado_em': copia.atualizado_em.isoformat()},
                  TTL_MEMORIA_SEG)
        return {'itens': copia.payload, 'desatualizado': False,
                'atualizado_em': copia.atualizado_em.isoformat()}
    try:
        itens = atualizar(chave)
        return {'itens': itens, 'desatualizado': False,
                'atualizado_em': timezone.now().isoformat()}
    except (requests.RequestException, PortalLoginError, PortalIndisponivel, ValueError) as exc:
        # ValueError cobre JSON inválido (`resp.json()`); HTTPError (4xx/5xx) já é
        # RequestException. Qualquer um deles = "não consegui uma lista boa".
        logger.warning('Portal indisponível para a lista "%s" (%s); usando a cópia.',
                       chave, type(exc).__name__)
    if copia is None:
        raise CatalogoIndisponivel(
            'O Portal está indisponível e ainda não há uma lista guardada.')
    return {'itens': copia.payload, 'desatualizado': True,
            'atualizado_em': copia.atualizado_em.isoformat()}


# ── o que a tela e a validação do card usam ────────────────────────────────

def solicitantes() -> dict:
    """Opções do campo Solicitante, nos dois grupos do mockup.

    "Gestão" é fixo (só Transformação Digital); "Setores" vem do Portal. Setor
    do catálogo local (ex.: "Monitoramento de Feedbacks") não entra: ele é dono
    técnico do fluxo de feedbacks, não um setor que solicita trabalho.
    """
    lista = obter(SETORES)
    return {'gestao': [dict(SOLICITANTE_FIXO)], 'setores': lista['itens'],
            'desatualizado': lista['desatualizado'],
            'atualizado_em': lista['atualizado_em']}


def contatos(busca: str = '', limite: int = 20, deslocamento: int = 0) -> dict:
    """Colaboradores cujo nome contém TODAS as palavras da busca (sem acento).

    A busca é local, sobre a lista inteira em memória: digitar não bate no Portal.
    `deslocamento` pagina o resultado: a tela pede a página seguinte quando a lista
    é rolada até o fim, em vez de baixar os 600+ colaboradores de uma vez.
    """
    lista = obter(COLABORADORES)
    palavras = _sem_acento(busca).split()
    achados = [c for c in lista['itens']
               if all(p in _sem_acento(c['nome']) for p in palavras)]
    deslocamento = max(0, deslocamento)
    return {'itens': achados[deslocamento:deslocamento + limite], 'total': len(achados),
            'desatualizado': lista['desatualizado'],
            'atualizado_em': lista['atualizado_em']}


def solicitante_valido(valor_id: str) -> str | None:
    """Nome do Solicitante se o id existir na lista (fixa ou do Portal), senão None."""
    if valor_id == SOLICITANTE_FIXO['id']:
        return SOLICITANTE_FIXO['nome']
    for s in obter(SETORES)['itens']:
        if s['id'] == valor_id:
            return s['nome']
    return None


def contato_valido(valor_id: str) -> dict | None:
    """O colaborador (`{id, nome, setor}`) se o id existir na lista, senão None."""
    for c in obter(COLABORADORES)['itens']:
        if c['id'] == valor_id:
            return c
    return None
