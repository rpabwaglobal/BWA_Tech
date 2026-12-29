import logging

from celery import shared_task

from . import portal_catalogo, portal_demandas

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


@shared_task(name='formularios.avisar_demandas_de_processos')
def avisar_demandas_de_processos():
    """Sino de quem avalia quando chega demanda nova no Portal. Fora do ar, fica para a próxima.

    Na mesma rodada reenvia status e prazo dos cards que vieram de demandas."""
    portal_demandas.reenviar_andamentos()
    try:
        return portal_demandas.avisar_demandas_novas()
    except portal_demandas.APIException as exc:
        logger.warning('Não consultei as demandas de processos: %s', exc.detail)
        return 0
