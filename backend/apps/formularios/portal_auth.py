"""
Autenticação no portal externo para obter JWT (`access`).

Credenciais: apenas variáveis de ambiente / Django settings — nunca no código-fonte.

LIMITE DE LOGIN DO PORTAL v6 (19/11/2026). O Portal v6 passou a limitar o login
(`obter-token-acesso/`) por e-mail e por IP e responde 429 acima disso. O BWA
Tech entra com UMA conta de serviço, então duas coisas aqui existem por causa
desse limite:

- o JWT fica em cache até perto de vencer (o `exp` do próprio token), e não
  mais 4 minutos fixos: menos logins, menos chance de bater no limite;
- um 429 abre uma ESPERA: até ela vencer, ninguém tenta logar de novo. Sem
  isso, cada pedido da tela de Suporte (polling de 15s por aba aberta) tentava
  um login novo, cada tentativa recusada contava para o limite, e o bloqueio
  se realimentava — a fila de chamados ficava vazia enquanto houvesse alguém
  olhando para ela.
"""

from __future__ import annotations

import base64
import json
import logging
import time

import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class PortalLoginError(Exception):
    """Falha ao obter token do portal.

    `de_rede` distingue as duas famílias de falha, que pedem respostas opostas:
    timeout e conexão recusada são o portal fora do ar (e alimentam o
    disjuntor); credencial ou configuração erradas são problema DAQUI, e abrir o
    circuito por causa delas só esconderia o erro real de quem for investigar.

    `limitado` é a terceira: o portal recusou o login por excesso de tentativas
    (HTTP 429). Não é queda (não alimenta o disjuntor) nem credencial errada —
    é esperar `espera_seg` e tentar de novo.
    """

    def __init__(self, *args, de_rede: bool = False, limitado: bool = False, espera_seg: float = 0.0):
        super().__init__(*args)
        self.de_rede = de_rede
        self.limitado = limitado
        self.espera_seg = espera_seg


#: Espera depois de um 429 quando o portal não diz quanto (o limite do v6 é por
#: minuto, então um minuto basta para a janela andar).
ESPERA_PADRAO_APOS_429_SEG = 60.0
#: Teto da espera, para um `Retry-After` absurdo não tirar o Suporte do ar por horas.
ESPERA_MAXIMA_APOS_429_SEG = 300.0


def _espera_do_429(response: requests.Response) -> float:
    """Segundos a esperar, pelo `Retry-After` ou pelo `wait` do corpo do DRF."""
    candidatos = [response.headers.get('Retry-After')]
    try:
        corpo = response.json()
    except ValueError:
        corpo = None
    if isinstance(corpo, dict):
        candidatos.append(corpo.get('wait'))
        detalhes = corpo.get('details')
        if isinstance(detalhes, list) and detalhes and isinstance(detalhes[0], dict):
            candidatos.append(detalhes[0].get('wait'))
        elif isinstance(detalhes, dict):
            candidatos.append(detalhes.get('wait'))
    for valor in candidatos:
        try:
            segundos = float(valor)
        except (TypeError, ValueError):
            continue
        if segundos > 0:
            return min(segundos, ESPERA_MAXIMA_APOS_429_SEG)
    return ESPERA_PADRAO_APOS_429_SEG


def login_on_portal() -> str:
    """
    POST em `{PORTAL_BASE_URL}/api/autenticacao/obter-token-acesso/`
    com email/senha e retorna o campo `access` (JWT).

    Raises:
        PortalLoginError: resposta inválida, rede, limite (429) ou credenciais
        não configuradas.
    """
    base = (getattr(settings, 'PORTAL_BASE_URL', '') or '').strip().rstrip('/')
    username = (getattr(settings, 'PORTAL_USERNAME', '') or '').strip()
    password = getattr(settings, 'PORTAL_PASSWORD', '') or ''

    if not base or not username or not password:
        raise PortalLoginError(
            'Configure PORTAL_BASE_URL, PORTAL_USERNAME e PORTAL_PASSWORD no ambiente (ex.: backend/.env).',
        )

    url = f'{base}/api/autenticacao/obter-token-acesso/'
    payload = {'email': username, 'senha': password}
    headers = {'Content-Type': 'application/json'}

    try:
        # (conectar, ler). O timeout único de 30s era metade do problema do
        # incidente de 24/08: antes mesmo de consultar, cada pedido esperava meio
        # minuto só para descobrir que não havia ninguém para autenticar.
        response = requests.post(
            url, json=payload, headers=headers, timeout=(4, 10),
        )
        if response.status_code == 429:
            espera = _espera_do_429(response)
            logger.warning(
                'Portal recusou o login por excesso de tentativas (429); nova tentativa em %.0fs.',
                espera,
            )
            raise PortalLoginError(
                'O portal recusou o login por excesso de tentativas.',
                limitado=True,
                espera_seg=espera,
            )
        response.raise_for_status()
        data = response.json()
    except requests.RequestException as exc:
        logger.warning('Falha de rede ao autenticar no portal: %s', exc)
        raise PortalLoginError(
            'Erro de rede ao realizar login no portal.', de_rede=True,
        ) from exc
    except ValueError as exc:
        raise PortalLoginError('Resposta do portal não é JSON válido.') from exc

    token = data.get('access')
    if not token or not isinstance(token, str):
        raise PortalLoginError(
            'Resposta do portal sem campo "access"; verifique URL e credenciais.',
        )

    return token


_cached_access: tuple[str, float] | None = None
#: Até quando (relógio monotônico) o login fica suspenso depois de um 429.
_login_suspenso_ate: float = 0.0

#: Usado quando o token não traz `exp` legível. Era o TTL fixo de antes.
_CACHED_ACCESS_TTL_SEC = 240.0
#: Margem antes do `exp`: renova antes de o portal começar a responder 401.
_MARGEM_ANTES_DO_EXP_SEC = 300.0
#: Teto do cache, mesmo com `exp` distante (o access do portal vale 1 dia).
#: Credencial trocada no portal ou token revogado aparecem em no máximo 1h —
#: e o 401 já invalida o cache antes disso, pelo proxy.
_CACHED_ACCESS_TTL_MAX_SEC = 3600.0


def _segundos_ate_vencer(token: str) -> float | None:
    """Segundos até o `exp` do JWT, lido SEM verificar assinatura.

    Só serve para decidir quando renovar — quem valida o token é o portal. Token
    ilegível devolve None e cai no TTL fixo.
    """
    try:
        payload_b64 = token.split('.')[1]
        payload_b64 += '=' * (-len(payload_b64) % 4)
        exp = json.loads(base64.urlsafe_b64decode(payload_b64)).get('exp')
        return float(exp) - time.time()
    except (IndexError, ValueError, TypeError, AttributeError):
        return None


def _ttl_do_token(token: str) -> float:
    restante = _segundos_ate_vencer(token)
    if restante is None:
        return _CACHED_ACCESS_TTL_SEC
    return max(0.0, min(restante - _MARGEM_ANTES_DO_EXP_SEC, _CACHED_ACCESS_TTL_MAX_SEC))


def login_on_portal_cached() -> str:
    """Reutiliza o JWT até perto de vencer, para não autenticar a cada pedido do proxy.

    Depois de um 429, recusa sem ir à rede até a espera vencer (ver docstring do
    módulo): insistir só mantém a conta bloqueada.
    """
    global _cached_access, _login_suspenso_ate
    now = time.monotonic()
    if _cached_access is not None:
        token, until = _cached_access
        if now < until:
            return token
    if now < _login_suspenso_ate:
        raise PortalLoginError(
            'Login no portal suspenso após excesso de tentativas.',
            limitado=True,
            espera_seg=_login_suspenso_ate - now,
        )
    try:
        token = login_on_portal()
    except PortalLoginError as exc:
        if exc.limitado:
            _login_suspenso_ate = time.monotonic() + exc.espera_seg
        raise
    _cached_access = (token, time.monotonic() + _ttl_do_token(token))
    return token


def invalidate_portal_token_cache() -> None:
    """Força a próxima chamada a re-autenticar no portal.

    Útil quando o upstream devolve 401 — o JWT cacheado provavelmente expirou
    antes do TTL local ou foi revogado, então é melhor descartar e tentar de novo
    em vez de esperar o cache vencer. Não mexe na espera do 429: ela protege a
    conta, e um 401 não muda o fato de o portal estar recusando logins.
    """
    global _cached_access
    _cached_access = None
