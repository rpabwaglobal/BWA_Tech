"""
Proxy HTTP para `{PORTAL_BASE_URL}/api/formularios/*` — mesma origem no browser (evita CORS na LAN).

O SPA autentica no BWA (Token); este view reenvia ao portal com Bearer JWT obtido no servidor.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import re
import socket
from urllib.parse import urlparse

import requests
from django.conf import settings
from django.core.exceptions import RequestDataTooBig
from django.http import HttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .portal_auth import PortalLoginError, invalidate_portal_token_cache, login_on_portal_cached
from .portal_disjuntor import PortalIndisponivel, disjuntor
from .realtime import broadcast_chamado

logger = logging.getLogger(__name__)

# Path seguro: letras, dígitos, hífen, underline, ponto, barra. Sem `..`, `\`,
# `:`, espaços ou caracteres de controle. Evita path traversal e injeção.
_SAFE_PATH_RE = re.compile(r'^[A-Za-z0-9_\-./]*$')

_PORTAL_PATCH_ALLOWED = frozenset({'status', 'responsavel_solucao', 'descricao_resolucao'})


def _e_criacao_de_chamado(method: str, path: str) -> bool:
    """POST em `suporte/` na raiz — a abertura de um chamado novo no portal.

    Bloqueio ESTREITO de propósito: só este par método+caminho. O proxy é genérico,
    e o portal já expõe outro POST sob `/api/formularios/` (`sugestoes/`); barrar o
    verbo inteiro levaria junto qualquer rota que venha a existir.

    A razão de fechar aqui, e não só escondendo o botão no front: o proxy autentica
    no portal com UMA conta de serviço compartilhada, e `usuario_email` vinha de campo
    livre. Enquanto o POST passasse, qualquer autenticado abriria chamado em nome de
    outra pessoa, por baixo dessa conta.
    """
    if method != 'POST':
        return False
    partes = [p for p in path.split('/') if p]
    return len(partes) == 1 and partes[0] == 'suporte'


#: TEMPO DE ESPERA PELO PORTAL: (conectar, ler).
#:
#: Era um número só, 90 segundos, valendo para as duas coisas — e foi ele que
#: derrubou o sistema em 24/08/2026: com o portal mudo, cada pedido segurava uma
#: instância do daphne por um minuto e meio, até não sobrar nenhuma para servir o
#: resto do site.
#:
#: Separados, cada um responde a uma pergunta diferente:
#:
#: - CONECTAR (4s) é "existe alguém do outro lado?". Um host que não aceita
#:   conexão em quatro segundos está fora; esperar mais não muda a resposta, só
#:   prende a instância. É este que corta o modo de falha do incidente.
#: - LER (15s) é "quanto tempo essa consulta demora?". Aqui a demora pode ser
#:   legítima — uma lista grande de chamados —, então o limite é folgado. Ainda
#:   assim é seis vezes menor que os 90s de antes.
TEMPO_LIMITE_PORTAL = (4, 15)


def _parse_json_dict(raw: bytes) -> dict:
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _extract_tipo_id(value) -> int | None:
    if value is None:
        return None
    if isinstance(value, dict):
        value = value.get('id')
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _enrich_portal_patch_body(method: str, url: str, raw_body: bytes) -> bytes:
    """Portal externo rejeita PATCH só com tipo/item — exige status, responsável ou notas."""
    if method != 'PATCH' or not raw_body:
        return raw_body
    body = _parse_json_dict(raw_body)
    wants_tipo = 'tipo' in body or 'tipo_id' in body
    wants_item = 'item' in body or 'item_id' in body
    if not wants_tipo and not wants_item:
        return raw_body
    if _PORTAL_PATCH_ALLOWED & body.keys():
        return raw_body
    try:
        token = login_on_portal_cached()
        current = requests.get(
            url,
            headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json'},
            timeout=TEMPO_LIMITE_PORTAL,
        )
        current.raise_for_status()
        status = current.json().get('status')
    except (requests.RequestException, ValueError, PortalLoginError):
        return raw_body
    if status:
        body = {**body, 'status': status}
    return json.dumps(body).encode('utf-8')


def _portal_tipo_not_applied(request_body: dict, upstream_json: dict) -> bool:
    requested = _extract_tipo_id(request_body.get('tipo') if 'tipo' in request_body else request_body.get('tipo_id'))
    if requested is None:
        return False
    actual = _extract_tipo_id(upstream_json.get('tipo'))
    return actual is not None and requested != actual


def _is_internal_host(hostname: str) -> bool:
    """True se o hostname/IP aponta para loopback, link-local, metadata cloud
    ou rede privada RFC1918. Defesa contra SSRF interno."""
    if not hostname:
        return True
    # Bloqueio explícito de metadados de nuvem
    BLOCKED_HOSTS = {
        '169.254.169.254',          # AWS/GCP/Azure IMDS
        'metadata.google.internal',
        'metadata',
        '100.100.100.200',          # Alibaba
    }
    if hostname.lower() in BLOCKED_HOSTS:
        return True
    # Tentar resolver para todos os IPs (defesa contra DNS rebinding)
    try:
        infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror:
        return True  # DNS quebrado → bloqueia por segurança
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            continue
        if ip.is_loopback or ip.is_link_local or ip.is_private or ip.is_multicast:
            return True
    return False


def _maybe_broadcast_suporte_event(method: str, path: str, upstream: requests.Response) -> None:
    """Dispara evento WebSocket de suporte quando a mutação afeta um chamado.

    Heurística (não exige acoplamento com o portal):
    - POST `suporte/`         → chamado_created
    - PATCH/PUT `suporte/<id>/...` → chamado_updated
    - DELETE                   → ignorado (consumer atual não trata)

    Falhas silenciosas (parse JSON ou Channels offline) não devem quebrar o
    fluxo do proxy — broadcast é melhoria de UX, não correctness.
    """
    if method not in ('POST', 'PATCH', 'PUT'):
        return
    parts = [p for p in path.split('/') if p]
    if not parts or parts[0] != 'suporte':
        return
    try:
        payload = upstream.json()
    except ValueError:
        return
    # POST suporte/ retorna o chamado criado; PATCH/PUT suporte/<id>/[...] também.
    if not isinstance(payload, dict) or 'id' not in payload:
        return
    if method == 'POST' and len(parts) == 1:
        event = 'chamado_created'
    else:
        event = 'chamado_updated'
    try:
        broadcast_chamado(event, payload)
    except Exception:
        logger.exception('Falha ao fazer broadcast do evento %s', event)


def _resposta_login_limitado(exc: PortalLoginError) -> Response:
    """503 de quando o portal recusou o login por excesso de tentativas (429).

    Motivo próprio, e não o `portal_login_failed` genérico: a mensagem de lá manda
    conferir a senha no servidor, e aqui a senha está certa — é só esperar. O
    `Retry-After` diz ao cliente quando vale tentar de novo.
    """
    espera = max(1, int(round(getattr(exc, 'espera_seg', 0) or 0)))
    resposta = Response(
        {
            'detail': (
                'O portal está recusando o login do BWA Tech por excesso de tentativas. '
                f'Os chamados voltam a carregar sozinhos em cerca de {espera} segundos.'
            ),
            'reason': 'portal_login_limitado',
        },
        status=503,
    )
    resposta['Retry-After'] = str(espera)
    return resposta


# Headers da resposta upstream que repassamos ao cliente. Não inclui
# Content-Length/Transfer-Encoding (Django recalcula), Set-Cookie (cookies do
# portal não devem vazar pro nosso domínio), Connection (controle de conexão).
_FORWARDED_RESPONSE_HEADERS = {
    'content-type',
    'content-disposition',
    'cache-control',
    'etag',
    'last-modified',
    'link',
    'x-total-count',
    'x-pagination',
}


class PortalFormulariosProxyView(APIView):
    """Proxy autenticado entre o frontend BWA e o portal externo de formulários.

    GET/POST/PATCH/PUT/DELETE → `{PORTAL_BASE_URL}/api/formularios/<path>` com
    Bearer JWT obtido server-side via `login_on_portal_cached()`.

    Fluxo:
    1. Valida `PORTAL_BASE_URL` (existência, scheme, defesa contra SSRF).
    2. Valida path (whitelist de caracteres, sem traversal).
    3. Obtém JWT do cache (ou faz login novo).
    4. Encaminha a requisição. Se upstream retorna 401, invalida o cache
       e tenta UMA vez mais — cobre o caso de JWT cacheado revogado/expirado
       antes do TTL local.
    5. Repassa status code, content-type e headers úteis (paginação, ETag, etc).
    """

    permission_classes = [IsAuthenticated]

    def _do_request(self, method: str, url: str, request, body: bytes | None = None) -> requests.Response:
        """Monta e executa a requisição HTTP ao upstream. Sempre busca o JWT
        do cache antes — quem chama é responsável por invalidar em 401."""
        token = login_on_portal_cached()
        headers = {
            'Authorization': f'Bearer {token}',
            'Accept': request.headers.get('Accept', '*/*'),
        }
        kw: dict = {'headers': headers, 'timeout': TEMPO_LIMITE_PORTAL}
        payload = body if body is not None else request.body
        if method in ('POST', 'PATCH', 'PUT') or (method == 'DELETE' and payload):
            headers['Content-Type'] = request.content_type or 'application/json'
            kw['data'] = payload
        return requests.request(method, url, **kw)

    def _forward(self, request, path: str):
        base = (getattr(settings, 'PORTAL_BASE_URL', '') or '').strip().rstrip('/')
        if not base:
            logger.error(
                'PORTAL_BASE_URL não configurado — proxy portal-formularios offline.',
            )
            return Response(
                {
                    'detail': (
                        'O acesso ao portal de formulários não está configurado neste servidor. '
                        'Avise o administrador.'
                    ),
                    'reason': 'portal_base_url_missing',
                },
                status=503,
            )

        # Validar PORTAL_BASE_URL (defesa contra config maliciosa / SSRF)
        try:
            parsed_base = urlparse(base)
        except ValueError:
            return Response({'detail': 'PORTAL_BASE_URL inválida.'}, status=503)
        if parsed_base.scheme not in ('http', 'https'):
            return Response({'detail': 'PORTAL_BASE_URL deve usar http(s).'}, status=503)
        if _is_internal_host(parsed_base.hostname or ''):
            logger.error('PORTAL_BASE_URL aponta para host interno: %s', parsed_base.hostname)
            return Response({'detail': 'Configuração inválida.'}, status=503)

        sub = (path or '').lstrip('/')
        # Bloqueio de path traversal e caracteres perigosos
        if '..' in sub.split('/') or not _SAFE_PATH_RE.match(sub):
            return Response({'detail': 'Path inválido.'}, status=400)

        # Chamado nasce no portal. Barrado antes de qualquer rede — não há por que
        # gastar conexão com o upstream para receber a recusa de volta.
        if _e_criacao_de_chamado(request.method.upper(), sub):
            return Response(
                {
                    'detail': 'Chamados são abertos no portal; o BWA Tech apenas recebe.',
                    'reason': 'criacao_de_chamado_desativada',
                },
                status=405,
            )

        url = f'{base}/api/formularios/{sub}'
        if request.GET:
            from urllib.parse import urlencode

            qs = urlencode(request.GET, doseq=True)
            url = f'{url}?{qs}'

        # O DISJUNTOR VEM ANTES DE QUALQUER REDE — inclusive do enriquecimento
        # do PATCH logo abaixo, que faz um GET próprio ao portal.
        #
        # Ele já esteve depois dessa linha, e ali cobria só o caminho principal:
        # com o circuito aberto, todo PATCH ainda gastava o tempo de conexão
        # segurando uma instância do daphne. Pouco perto dos 90s originais, mas
        # ainda assim a tela de Suporte cobrando das outras — que é justamente o
        # que este mecanismo existe para acabar.
        try:
            disjuntor.antes_de_tentar()
        except PortalIndisponivel as exc:
            logger.info('Chamada ao portal barrada pelo disjuntor: %s', exc)
            return Response(
                {
                    'detail': (
                        'O portal de chamados está fora do ar. O sistema volta a '
                        'tentar sozinho em alguns segundos.'
                    ),
                    'reason': 'portal_circuito_aberto',
                },
                status=503,
            )

        method = request.method.upper()
        # `request.body` materializa o corpo inteiro em memória e estoura
        # `DATA_UPLOAD_MAX_MEMORY_SIZE` de uma vez. Sem este try, o anexo grande
        # não vira erro de API: vira uma página HTML de 400 que o front não
        # consegue ler, e o usuário só vê "algo deu errado".
        try:
            corpo_bruto = request.body
        except RequestDataTooBig:
            limite_mb = getattr(settings, 'DATA_UPLOAD_MAX_MEMORY_SIZE', 0) / (1024 * 1024)
            logger.warning('Corpo acima de DATA_UPLOAD_MAX_MEMORY_SIZE em %s %s', method, url)
            return Response(
                {
                    'detail': (
                        f'Arquivo grande demais para o envio (limite de {limite_mb:.0f} MB '
                        'por requisição). Comprima o anexo ou envie um link.'
                    ),
                    'reason': 'corpo_excede_limite',
                },
                status=413,
            )

        patch_body = corpo_bruto
        parsed_patch_body: dict = {}
        if method == 'PATCH' and corpo_bruto:
            patch_body = _enrich_portal_patch_body(method, url, corpo_bruto)
            parsed_patch_body = _parse_json_dict(patch_body)

        # Primeira tentativa. Em caso de 401 (JWT cacheado já revogado pelo portal
        # antes do nosso TTL local), invalida o cache e tenta de novo — UMA vez.
        try:
            try:
                upstream = self._do_request(method, url, request, body=patch_body)
            except PortalLoginError as exc:
                # Falha de REDE no login conta para o disjuntor; credencial ou
                # configuração erradas, não — insistir na rede não é o problema
                # ali, e abrir o circuito só esconderia o erro real.
                if getattr(exc, 'de_rede', False):
                    disjuntor.registrar_falha()
                if getattr(exc, 'limitado', False):
                    return _resposta_login_limitado(exc)
                logger.warning('Login no portal falhou: %s', exc)
                return Response(
                    {
                        'detail': (
                            'Falha ao autenticar no portal. Verifique '
                            'PORTAL_USERNAME/PORTAL_PASSWORD no servidor.'
                        ),
                        'reason': 'portal_login_failed',
                    },
                    status=503,
                )

            if upstream.status_code == 401:
                logger.info(
                    'Upstream %s respondeu 401; invalidando cache de JWT e tentando novamente.',
                    url,
                )
                invalidate_portal_token_cache()
                try:
                    upstream = self._do_request(method, url, request, body=patch_body)
                except PortalLoginError as exc:
                    if getattr(exc, 'limitado', False):
                        return _resposta_login_limitado(exc)
                    logger.warning('Re-login no portal falhou após 401: %s', exc)
                    return Response(
                        {
                            'detail': 'Sessão com o portal expirou e não foi possível renovar.',
                            'reason': 'portal_token_refresh_failed',
                        },
                        status=503,
                    )
        except requests.RequestException:
            # É AQUI QUE O DISJUNTOR APRENDE. Só falha de REDE conta: um 400 ou
            # um 404 do portal significam que ele está vivo, e não é disso que
            # este mecanismo protege.
            disjuntor.registrar_falha()
            logger.exception('Falha de rede no proxy portal-formularios (%s %s)', method, url)
            return Response(
                {
                    'detail': 'Erro ao contactar o portal — tente novamente em instantes.',
                    'reason': 'portal_unreachable',
                },
                status=502,
            )

        # O PORTAL RESPONDEU — é isto que RELIGA o sistema sozinho. Vale para
        # qualquer status HTTP: um 404 dele também prova que há alguém do outro
        # lado. Quando esta linha roda depois de uma sonda, o disjuntor fecha e o
        # Suporte volta ao normal sem ninguém intervir.
        disjuntor.registrar_sucesso()

        # Broadcast realtime para os outros clientes conectados ao WS de suporte.
        # Como os chamados estão no portal externo, o Django não recebe sinais
        # nativos — então usamos as próprias mutações que passam pelo proxy como
        # gatilho. Cobre o caso comum (todos os usuários editam via tech.bwa.global).
        if 200 <= upstream.status_code < 300:
            _maybe_broadcast_suporte_event(method, sub, upstream)

        if (
            method == 'PATCH'
            and 200 <= upstream.status_code < 300
            and parsed_patch_body
        ):
            try:
                upstream_json = upstream.json()
            except ValueError:
                upstream_json = {}
            if isinstance(upstream_json, dict) and _portal_tipo_not_applied(parsed_patch_body, upstream_json):
                return Response(
                    {
                        'detail': (
                            'A API do portal (api.bwa.global) ainda não aplica alteração de '
                            'aba/tipo no PATCH de suporte. Atualize o serviço de formulários '
                            'do portal para aceitar os campos «tipo» e «item», ou mova o ticket '
                            'manualmente no portal.'
                        ),
                        'reason': 'portal_tipo_patch_not_supported',
                    },
                    status=409,
                )

        # Repassa o body e os headers úteis. Excluímos headers de transporte
        # (Content-Length, Transfer-Encoding) que o Django reescreve, e Set-Cookie
        # do portal (não queremos vazar cookies de outro domínio).
        content_type = upstream.headers.get('Content-Type') or 'application/json'
        response = HttpResponse(
            upstream.content,
            status=upstream.status_code,
            content_type=content_type,
        )
        for raw_name, value in upstream.headers.items():
            if raw_name.lower() in _FORWARDED_RESPONSE_HEADERS and raw_name.lower() != 'content-type':
                response[raw_name] = value
        return response

    def get(self, request, path):
        return self._forward(request, path)

    def post(self, request, path):
        return self._forward(request, path)

    def patch(self, request, path):
        return self._forward(request, path)

    def put(self, request, path):
        return self._forward(request, path)

    def delete(self, request, path):
        return self._forward(request, path)
