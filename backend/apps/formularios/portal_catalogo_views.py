"""Rotas que alimentam os campos Solicitante e Contato do formulário de card.

Só leitura e só para quem está logado: é a mesma exposição do formulário de card.
A lógica (Portal, memória, cópia no banco) está em `portal_catalogo`.
"""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import portal_catalogo


def _indisponivel(exc):
    return Response({'detail': str(exc), 'reason': 'portal_catalogo_indisponivel'}, status=503)


class PortalSolicitantesView(APIView):
    """`GET /api/portal/solicitantes/` → `{gestao, setores, desatualizado, atualizado_em}`."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            return Response(portal_catalogo.solicitantes())
        except portal_catalogo.CatalogoIndisponivel as exc:
            return _indisponivel(exc)


class PortalContatosView(APIView):
    """`GET /api/portal/contatos/?q=mari&limite=20&deslocamento=0` → `{itens, total, desatualizado, ...}`."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            limite = max(1, min(int(request.query_params.get('limite', 20)), 50))
        except ValueError:
            limite = 20
        try:
            deslocamento = max(0, int(request.query_params.get('deslocamento', 0)))
        except ValueError:
            deslocamento = 0
        try:
            return Response(portal_catalogo.contatos(
                request.query_params.get('q', ''), limite, deslocamento))
        except portal_catalogo.CatalogoIndisponivel as exc:
            return _indisponivel(exc)
