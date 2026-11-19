"""Login do BWA Tech no portal: cache do JWT e espera depois de um 429.

Contexto: em 19/11/2026 o Portal v6 virou a producao e passou a limitar o login
(`obter-token-acesso/`) por e-mail e por IP. O BWA Tech entra com UMA conta de
servico. Quando o portal respondia 429, cada pedido da tela de Suporte tentava
logar de novo, cada tentativa contava para o limite e o bloqueio se realimentava.

O teste que guarda a proxima regressao e `test_429_suspende_o_login_sem_ir_a_rede`:
ele conta as idas a rede. Se alguem tirar a espera, ou trocar o cache por um que
nao respeite a suspensao, a contagem sobe e ele cai.
"""
import base64
import json
import time
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from apps.formularios import portal_auth
from apps.formularios.portal_auth import (
    ESPERA_PADRAO_APOS_429_SEG,
    PortalLoginError,
    login_on_portal_cached,
)

User = get_user_model()

_PORTAL = dict(
    PORTAL_BASE_URL='https://portal.exemplo.test',
    PORTAL_USERNAME='servico@exemplo.test',
    PORTAL_PASSWORD='x',
)


def _jwt(exp: float) -> str:
    corpo = base64.urlsafe_b64encode(json.dumps({'exp': exp}).encode()).decode().rstrip('=')
    return f'cabecalho.{corpo}.assinatura'


def _resposta(status: int, corpo: dict | None = None, headers: dict | None = None):
    r = MagicMock()
    r.status_code = status
    r.headers = headers or {}
    r.json.return_value = corpo or {}
    r.raise_for_status.side_effect = None if status < 400 else Exception(f'HTTP {status}')
    return r


class _Relogio:
    def __init__(self, t: float = 1000.0):
        self.t = t

    def __call__(self):
        return self.t


def _zerar_estado():
    portal_auth._cached_access = None
    portal_auth._login_suspenso_ate = 0.0


@override_settings(**_PORTAL)
class LoginNoPortalTests(SimpleTestCase):
    def setUp(self):
        _zerar_estado()
        self.addCleanup(_zerar_estado)
        self.relogio = _Relogio()
        p = patch('apps.formularios.portal_auth.time.monotonic', self.relogio)
        p.start()
        self.addCleanup(p.stop)

    def test_429_suspende_o_login_sem_ir_a_rede(self):
        with patch('apps.formularios.portal_auth.requests.post') as post:
            post.return_value = _resposta(429, {'error': 'throttled'})
            with self.assertRaises(PortalLoginError) as ctx:
                login_on_portal_cached()
            self.assertTrue(ctx.exception.limitado)
            self.assertFalse(ctx.exception.de_rede)

            # Polling de varias abas durante a espera: nenhuma vai a rede.
            for _ in range(20):
                self.relogio.t += 2
                with self.assertRaises(PortalLoginError) as ctx:
                    login_on_portal_cached()
                self.assertTrue(ctx.exception.limitado)
            self.assertEqual(post.call_count, 1)

            # Vencida a espera, tenta de novo — e volta a funcionar sozinho.
            self.relogio.t += ESPERA_PADRAO_APOS_429_SEG
            post.return_value = _resposta(200, {'access': _jwt(time.time() + 86400)})
            self.assertTrue(login_on_portal_cached().startswith('cabecalho.'))
            self.assertEqual(post.call_count, 2)

    def test_espera_segue_o_retry_after_do_portal(self):
        with patch('apps.formularios.portal_auth.requests.post') as post:
            post.return_value = _resposta(429, {}, {'Retry-After': '17'})
            with self.assertRaises(PortalLoginError) as ctx:
                login_on_portal_cached()
            self.assertEqual(ctx.exception.espera_seg, 17)
            self.relogio.t += 18
            post.return_value = _resposta(200, {'access': _jwt(time.time() + 86400)})
            login_on_portal_cached()
            self.assertEqual(post.call_count, 2)

    def test_token_fica_em_cache_ate_perto_do_exp(self):
        """Com o access do portal valendo 1 dia, o cache passa dos 4 min de antes."""
        with patch('apps.formularios.portal_auth.requests.post') as post:
            post.return_value = _resposta(200, {'access': _jwt(time.time() + 86400)})
            login_on_portal_cached()
            self.relogio.t += 30 * 60  # meia hora depois: ainda no cache
            login_on_portal_cached()
            self.assertEqual(post.call_count, 1)
            self.relogio.t += 31 * 60  # passou do teto de 1h: renova
            login_on_portal_cached()
            self.assertEqual(post.call_count, 2)

    def test_token_perto_de_vencer_nao_fica_em_cache(self):
        with patch('apps.formularios.portal_auth.requests.post') as post:
            post.return_value = _resposta(200, {'access': _jwt(time.time() + 60)})
            login_on_portal_cached()
            self.relogio.t += 1
            login_on_portal_cached()
            self.assertEqual(post.call_count, 2)

    def test_token_sem_exp_usa_o_ttl_fixo(self):
        with patch('apps.formularios.portal_auth.requests.post') as post:
            post.return_value = _resposta(200, {'access': 'opaco'})
            login_on_portal_cached()
            self.relogio.t += 200
            login_on_portal_cached()
            self.assertEqual(post.call_count, 1)
            self.relogio.t += 60
            login_on_portal_cached()
            self.assertEqual(post.call_count, 2)


@override_settings(**_PORTAL)
class ProxyComLoginLimitadoTests(APITestCase):
    def setUp(self):
        _zerar_estado()
        self.addCleanup(_zerar_estado)
        self.user = User.objects.create_user(
            username='suporte_429', email='suporte_429@exemplo.test', password='x',
        )
        self.client.force_authenticate(self.user)

    def test_proxy_responde_motivo_proprio_com_retry_after(self):
        with patch(
            'apps.formularios.portal_proxy_views._is_internal_host', return_value=False,
        ), patch('apps.formularios.portal_auth.requests.post') as post, patch(
            'apps.formularios.portal_proxy_views.requests.request',
        ) as upstream:
            post.return_value = _resposta(429, {}, {'Retry-After': '42'})
            r = self.client.get('/api/portal-formularios/suporte/por-usuario/')
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()['reason'], 'portal_login_limitado')
        self.assertEqual(r['Retry-After'], '42')
        upstream.assert_not_called()
