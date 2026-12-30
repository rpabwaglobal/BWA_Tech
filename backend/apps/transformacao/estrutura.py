"""Onde os cards da TD moram: um projeto próprio, fora do ciclo de sprints.

A TD não segue de sprint em sprint: um card fica meses no funil, e a virada
encheria a timeline de "Transferido de Sprint", travaria os cards entre o
fechamento e a virada e misturaria a TD nas métricas dos devs. Por isso o projeto
fica ancorado numa sprint SISTÊMICA só dele, como o "Monitoramento de Feedbacks".
A identidade é `Project.fluxo`, nunca o nome.
"""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.projects.models import (
    KanbanStage, Project, ProjectKanbanStageConfig, ProjetoSprint, Sprint,
)

from .etapas import ETAPAS, FLUXO_TD, INVIABILIZADO, VALOR
from .models import ConfiguracaoTD, ItemChecklist
from .opcoes import CHECKLIST_INICIAL

NOME = 'Transformação Digital'
# ~100 anos: `fechamento_em` é obrigatório, e esta sprint nunca fecha.
DURACAO_DIAS = 36500


def projeto_da_td():
    """O projeto da TD, ou `None` enquanto a estrutura não foi preparada."""
    return (Project.objects.select_related('sprint', 'setor', 'dono', 'segundo_dono')
            .filter(fluxo=FLUXO_TD).order_by('id').first())


@transaction.atomic
def garantir_estrutura(projeto=None, setor=None, supervisor=None):
    """Prepara sprint, projeto, etapas, configuração e checklist. IDEMPOTENTE.

    `projeto`: o cadastro que já existe e passa a ser o da TD (é o caso da
    migração). Sem ele, e sem TD nenhuma, cria um.
    """
    atual = projeto_da_td()
    if atual is not None:
        if projeto is not None and projeto.pk != atual.pk:
            raise ValueError(f'A TD já é o projeto {atual.pk}, não o {projeto.pk}.')
        projeto = atual
    else:
        sprint_atual = projeto.sprint if projeto else None  # sprint-do-projeto: de onde a TD sai
        agora = timezone.now()
        sprint = Sprint.objects.create(
            nome=NOME, data_inicio=agora, fechamento_em=agora + timedelta(days=DURACAO_DIAS),
            duracao_dias=DURACAO_DIAS, is_system=True, finalizada=False,
            supervisor=supervisor or sprint_atual.supervisor,
            setor=setor or projeto.setor)
        if projeto is None:
            projeto = Project.objects.create(
                nome=NOME, descricao='Funil contínuo de iniciativas, da demanda ao ganho medido.',
                sprint=sprint, setor=setor, is_system=True, fluxo=FLUXO_TD)
        else:
            # Sai das sprints ainda abertas; nas encerradas ele continua na história.
            ProjetoSprint.objects.filter(projeto=projeto, sprint__finalizada=False).delete()
            # `update`, e não `save()`: `Project.save` leria a troca de sprint como
            # correção de lançamento e arrastaria os cards por conta própria. Quem
            # move os cards é o comando de migração, um a um e com log.
            Project.objects.filter(pk=projeto.pk).update(
                sprint=sprint, is_system=True, fluxo=FLUXO_TD, updated_at=agora)
            projeto.refresh_from_db()
            ProjetoSprint.registrar(projeto, sprint.pk)

    esperadas = []
    for ordem, etapa in enumerate(ETAPAS):
        # `inviabilizado` é a etapa global; as outras são colunas deste projeto,
        # ocultas do catálogo para ninguém pendurá-las num projeto comum.
        dono = None if etapa.key == INVIABILIZADO else projeto
        stage, _ = KanbanStage.objects.get_or_create(
            key=etapa.key, projeto=dono,
            defaults={'label': etapa.nome, 'is_terminal': etapa.key in (VALOR, INVIABILIZADO),
                      'oculta_no_catalogo': dono is not None})
        ProjectKanbanStageConfig.objects.update_or_create(
            project=projeto, stage=stage, defaults={'order': ordem, 'stage_key': stage.key})
        esperadas.append(stage.pk)
    ProjectKanbanStageConfig.objects.filter(project=projeto).exclude(stage_id__in=esperadas).delete()

    ConfiguracaoTD.carregar()
    if not ItemChecklist.objects.exists():
        ItemChecklist.objects.bulk_create(
            [ItemChecklist(ordem=i, texto=t) for i, t in enumerate(CHECKLIST_INICIAL, 1)])
    return projeto
