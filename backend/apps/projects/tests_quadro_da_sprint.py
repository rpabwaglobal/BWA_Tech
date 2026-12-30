"""O quadro da sprint recebe tudo o que o arraste confere.

Na 5.2.0 a visão "Por status" passou a exigir solicitante e contato para mover um
card, mas a lista da sprint não devolvia os dois: o arraste era barrado sempre,
com o card preenchido.
"""
import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

from .serializers import CardKanbanSerializer

ARRASTO = Path(settings.BASE_DIR).parent / 'frontend/src/lib/arrastoPorStatus.ts'


class OQuadroRecebeOQueOArrasteConfere(SimpleTestCase):

    def test_todo_campo_conferido_no_arraste_vem_na_lista_da_sprint(self):
        if not ARRASTO.exists():
            self.skipTest('Sem o código do frontend ao lado (imagem só do backend).')
        tipo = re.search(r'type CardParaArrastar = \{(.*?)\n\};', ARRASTO.read_text(encoding='utf8'), re.S)
        campos = set(re.findall(r'^\s*(\w+)\??:', tipo.group(1), re.M))
        self.assertIn('solicitante_id', campos)
        self.assertEqual(campos - set(CardKanbanSerializer.Meta.fields), set())
