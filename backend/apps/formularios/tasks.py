import logging

from celery import shared_task

from . import portal_catalogo

logger = logging.getLogger(__name__)


@shared_task(name='formularios.atualizar_catalogo_portal')
def atualizar_catalogo_portal():
    """Regrava as listas de setores e colaboradores do Portal (memória + cópia no banco).

    Roda de hora em hora. Serve para a cópia de segurança (`PortalSnapshot`)
    existir MESMO que ninguém tenha aberto o formulário antes de o Portal cair,
    e para o primeiro a abrir o formulário depois de um reinício não esperar a ida
    ao Portal. Uma lista que falha não impede a outra, e a falha não derruba a
    tarefa: o Portal fora do ar é esperado, e a cópia anterior continua valendo.
    """
    resultado = {}
    for chave in (portal_catalogo.SETORES, portal_catalogo.COLABORADORES):
        try:
            resultado[chave] = len(portal_catalogo.atualizar(chave))
        except Exception as exc:  # noqa: BLE001 — qualquer falha: manter a cópia antiga
            logger.warning('Não atualizei "%s" do Portal: %s', chave, type(exc).__name__)
            resultado[chave] = None
    return resultado
