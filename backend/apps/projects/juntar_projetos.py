"""Junta os cadastros repetidos de projeto num só (PRD RF9).

Até a versão 3.0.x cada virada de sprint criava um cadastro novo de projeto. O
projeto passou a ser um só, e este módulo junta os antigos: mesmo setor e mesmo
nome viram um cadastro, que herda cards, etapas, registros por sprint e o resto.

É IRREVERSÍVEL: depois de juntar, não há como saber de qual cadastro veio cada
coisa. Quem precisar voltar restaura o backup do banco.

Recebe o registro de `apps` para servir à migração (modelos históricos, sem os
métodos das classes) e aos testes.
"""

from collections import defaultdict

# Toda relação que aponta para o projeto e que `_juntar` leva junto. O teste
# `tests_juntar_projetos` falha se o modelo ganhar uma relação fora desta lista.
RELACOES_TRATADAS = {
    'projects.Card.projeto',
    'projects.CardSprintHistorico.projeto',
    'projects.KanbanStage.projeto',
    'projects.ProjectCompartilhamento.project',
    'projects.ProjectKanbanStageConfig.project',
    'projects.ProjetoSprint.projeto',
    'timeline.TimelineEntry.projeto',
    'transformacao.Iniciativa.projeto_destino',
}


def nome_normalizado(nome):
    return ' '.join((nome or '').split()).casefold()


def juntar(apps):
    """Junta os repetidos. Devolve `(cadastros_antes, cadastros_depois)`."""
    Project = apps.get_model('projects', 'Project')
    antes = Project.objects.count()

    grupos = defaultdict(list)
    # O projeto da sprint sistêmica (monitoramento de feedback) é único e não entra.
    for projeto in (Project.objects.filter(sprint__is_system=False)
                    .select_related('sprint').order_by('sprint__data_inicio', 'pk')):
        grupos[(projeto.setor_id, nome_normalizado(projeto.nome))].append(projeto)

    for cadastros in grupos.values():
        if len(cadastros) > 1:
            _juntar(apps, cadastros)
    return antes, Project.objects.count()


def _juntar(apps, cadastros):
    Project = apps.get_model('projects', 'Project')
    modelo = lambda nome: apps.get_model('projects', nome)
    Card, ProjetoSprint = modelo('Card'), modelo('ProjetoSprint')
    TimelineEntry = apps.get_model('timeline', 'TimelineEntry')
    Notification = modelo('Notification')

    # Fica o cadastro onde o trabalho está AGORA: a sprint aberta mais antiga;
    # sem nenhuma aberta, a mais recente (`cadastros` vem em ordem de início).
    fica = next((p for p in cadastros if not p.sprint.finalizada), cadastros[-1])

    for sai in (p for p in cadastros if p.pk != fica.pk):
        # Registro por sprint: é o que as sprints encerradas continuam mostrando.
        ProjetoSprint.objects.get_or_create(
            projeto_id=sai.pk, sprint_id=sai.sprint_id,
            defaults={'descricao': sai.descricao, 'arquivado': sai.arquivado})
        for registro in ProjetoSprint.objects.filter(projeto_id=sai.pk):
            ProjetoSprint.objects.get_or_create(
                projeto_id=fica.pk, sprint_id=registro.sprint_id,
                defaults={'descricao': registro.descricao, 'arquivado': registro.arquivado})
        ProjetoSprint.objects.filter(projeto_id=sai.pk).delete()

        _juntar_quadro(apps, fica, sai)
        _juntar_compartilhamentos(apps, fica, sai)

        # `update`, e não `save`: nada disto é mudança feita por alguém, e a
        # sprint de cada card já está na coluna própria dele.
        Card.objects.filter(projeto_id=sai.pk).update(projeto_id=fica.pk)
        modelo('CardSprintHistorico').objects.filter(projeto_id=sai.pk).update(projeto_id=fica.pk)
        TimelineEntry.objects.filter(projeto_id=sai.pk).update(projeto_id=fica.pk)
        Notification.objects.filter(project_id=sai.pk).update(project_id=fica.pk)
        try:
            Iniciativa = apps.get_model('transformacao', 'Iniciativa')
        except LookupError:
            pass  # a migração que chama isto é anterior ao app da TD
        else:
            Iniciativa.objects.filter(projeto_destino_id=sai.pk).update(projeto_destino_id=fica.pk)
        Project.objects.filter(pk=sai.pk).delete()

    ProjetoSprint.objects.get_or_create(
        projeto_id=fica.pk, sprint_id=fica.sprint_id,
        defaults={'descricao': fica.descricao, 'arquivado': fica.arquivado})
    # A criação é a do primeiro cadastro; a marca de sistema se perdia nas
    # viradas antigas, então basta um deles tê-la.
    Project.objects.filter(pk=fica.pk).update(
        data_criacao=min(p.data_criacao for p in cadastros),
        is_system=any(p.is_system for p in cadastros))


def _juntar_quadro(apps, fica, sai):
    """Colunas do kanban. Onde os dois têm a mesma chave, vale a de quem fica."""
    Etapa = apps.get_model('projects', 'KanbanStage')
    Config = apps.get_model('projects', 'ProjectKanbanStageConfig')

    proprias = {}  # etapa própria de quem sai -> a equivalente de quem fica
    for etapa in Etapa.objects.filter(projeto_id=sai.pk):
        igual = Etapa.objects.filter(projeto_id=fica.pk, key=etapa.key).first()
        if igual is None:
            Etapa.objects.filter(pk=etapa.pk).update(projeto_id=fica.pk)
        else:
            proprias[etapa.pk] = igual.pk

    ja_tem = set(Config.objects.filter(project_id=fica.pk).values_list('stage__key', flat=True))
    for config in Config.objects.filter(project_id=sai.pk).select_related('stage'):
        if config.stage.key in ja_tem:
            Config.objects.filter(pk=config.pk).delete()
            continue
        Config.objects.filter(pk=config.pk).update(
            project_id=fica.pk, stage_id=proprias.get(config.stage_id, config.stage_id))
        ja_tem.add(config.stage.key)

    Etapa.objects.filter(pk__in=proprias).delete()


def _juntar_compartilhamentos(apps, fica, sai):
    """Empréstimo a outro setor: a união; no mesmo setor, vale o de quem fica."""
    Compartilhamento = apps.get_model('projects', 'ProjectCompartilhamento')
    ja_tem = Compartilhamento.objects.filter(project_id=fica.pk).values_list('setor_id', flat=True)
    Compartilhamento.objects.filter(project_id=sai.pk).exclude(
        setor_id__in=list(ja_tem)).update(project_id=fica.pk)
    Compartilhamento.objects.filter(project_id=sai.pk).delete()
