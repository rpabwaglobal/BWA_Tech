from django.conf import settings
from django.db.models.signals import pre_save, post_save, post_delete
from django.dispatch import receiver
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from .models import (
    Card,
    CardArea,
    CardType,
    Priority,
    Sprint,
    Project,
    CardLog,
    CardLogEventType,
    Notification,
    NotificationType,
    CardStatus,
    CardPin,
    ScoreCriterion,
    CardScore,
    SprintCompartilhamento,
    ProjectCompartilhamento,
    CardCompartilhamento,
)
from .notification_utils import send_notification, send_notification_to_multiple_users
from apps.accounts.models import UserSetor
# `Role` deixou de ser importado aqui: a comparação com role='admin' era parte
# da consulta feita à mão que agora vive em `usuarios_com_perm_qs`.
from apps.accounts.permissions import usuarios_com_perm_qs
from apps.transformacao.etapas import com_rotulos_da_td

User = get_user_model()

# Thread-local storage para passar o usuário da requisição para o signal
import threading
_thread_locals = threading.local()


def usuarios_com_permissao(codename, alcancando=None):
    """Destinatários de notificação: usuários ativos que têm `accounts.<codename>`,
    opcionalmente recortados pelo setor.

    Quem resolve o "quem tem a permissão" é `usuarios_com_perm_qs`
    (apps/accounts/permissions.py) — a autorização mora no app de contas, e é lá
    que o resolvedor precisa acompanhar os backends de `has_perm`. Esta função
    ficou sendo só a camada de NOTIFICAÇÃO: permissão vinda de lá, recorte de
    setor aplicado aqui.

    Antes da delegação, a consulta era escrita à mão neste arquivo e reproduzia
    apenas dois dos três caminhos de concessão — faltava o CARGO. Como
    `Cargo.permissoes_padrao` virou fonte de autoridade
    (`CargoPermissionBackend`), quem tinha a permissão só pelo cargo passava no
    `has_perm` e mesmo assim NÃO era notificado. Falha silenciosa por
    definição: ninguém reclama de um aviso que não sabia que existia.

    `alcancando` (opcional, uma Sprint/Project/Card): recorta o resultado para
    quem o SETOR alcança esse objeto. Permissão e setor respondem perguntas
    diferentes — a permissão diz o que a pessoa pode fazer, o setor diz sobre
    QUE conteúdo. Sem o segundo recorte, a notificação leva o nome de um card
    do setor A para todo portador da permissão na empresa, justamente a
    informação que `scope_cards` esconde dele em `/api/cards/`.
    """
    qs = usuarios_com_perm_qs(codename)
    if alcancando is None:
        return qs
    return usuarios_que_alcancam(qs, alcancando)  # fail-open enquanto flag OFF


def _setores_que_alcancam(obj):
    """Ids dos setores que enxergam `obj`: o setor dono mais os que receberam o
    empréstimo, seguindo a MESMA cascata de `apps.accounts.scoping` — emprestar
    a sprint empresta os projetos e os cards de dentro dela.

    É a pergunta INVERTIDA da que o `scoping.py` responde. Lá se pergunta
    "quais itens o setor S alcança?" e a resposta vira filtro de queryset; aqui
    se pergunta "quais setores alcançam este item?", porque destinatário de
    notificação não sai de queryset nenhum — ele é escolhido a partir do
    objeto, e é exatamente por isso que a notificação atravessa a segmentação
    sem passar por nenhum `scope_*`. Não existe helper nessa direção em
    `scoping.py` e esta fase não deve criar um, então a expressão fica aqui.

    Devolve `None` quando não há setor dono resolvível ou quando o tipo do
    objeto não é previsto — o sinal de "não sei recortar", que quem chama trata
    como fail-open.
    """
    setor_dono = getattr(obj, 'setor_id', None)
    if setor_dono is None:
        return None

    def setores_de(modelo, **filtro):
        return set(modelo.objects.filter(**filtro).values_list('setor_id', flat=True))

    alcancam = {setor_dono}
    if isinstance(obj, Sprint):
        alcancam |= setores_de(SprintCompartilhamento, sprint_id=obj.pk)
    elif isinstance(obj, Project):
        alcancam |= setores_de(ProjectCompartilhamento, project_id=obj.pk)
        if obj.sprint_id:
            alcancam |= setores_de(SprintCompartilhamento, sprint_id=obj.sprint_id)
    elif isinstance(obj, Card):
        alcancam |= setores_de(CardCompartilhamento, card_id=obj.pk)
        if obj.projeto_id:
            alcancam |= setores_de(ProjectCompartilhamento, project_id=obj.projeto_id)
        if obj.sprint_id:
            alcancam |= setores_de(SprintCompartilhamento, sprint_id=obj.sprint_id)
    else:
        return None
    return alcancam


def usuarios_que_alcancam(qs, obj, sempre_ids=()):
    """Recorta um queryset de usuários para quem o SETOR alcança `obj`.

    Notificação é o único caminho que ENTREGA o nome de uma sprint/card na tela
    de alguém sem passar por queryset escopado: quando o usuário abre
    `/api/notifications/`, a `Notification` já foi gravada com a mensagem
    dentro, e ali o filtro é só `usuario=self.request.user`. Por isso o recorte
    tem de acontecer aqui, na escolha do destinatário.

    Continuam recebendo sempre: quem tem `accounts.view_cross_setor` (ou é
    superusuário/Admin — os mesmos três caminhos que `usuarios_com_permissao`
    reproduz), porque essa permissão existe justamente para atravessar a
    segmentação; e os ids de `sempre_ids`, gente ligada ao objeto por vínculo
    explícito, que não pode ser calada por um detalhe de cadastro de setor.

    FAIL-OPEN deliberado em três situações: flag `SETOR_SCOPING_ENABLED`
    desligada, objeto sem setor resolvível e qualquer erro inesperado no
    recorte. Notificação que não chega é bug silencioso — ninguém abre chamado
    por não ter recebido um aviso que não sabia que existia —, então o lado
    seguro do erro aqui é notificar demais, nunca de menos.
    """
    if not getattr(settings, 'SETOR_SCOPING_ENABLED', False):
        return qs  # fail-open enquanto flag OFF
    try:
        setores = _setores_que_alcancam(obj)
        if not setores:
            return qs  # fail-open: sem setor conhecido não há como recortar
        # Ids resolvidos antes de filtrar, como no resto do escopo: as tabelas
        # de vínculo têm ordem de centenas de linhas e o filtro em `User` fica
        # com um único predicado indexável, sem join extra nem `distinct()`.
        permitidos = set(
            UserSetor.objects.filter(setor_id__in=setores)
            .values_list('user_id', flat=True)
        )
        permitidos |= set(
            usuarios_com_permissao('view_cross_setor').values_list('id', flat=True)
        )
        permitidos |= {uid for uid in sempre_ids if uid}
        return qs.filter(pk__in=permitidos)
    except Exception:
        # Erro no recorte não pode virar silêncio: cai para a lista inteira e
        # deixa rastro, porque notificação faltando não gera reclamação.
        import logging
        logging.getLogger(__name__).exception(
            'Falha ao recortar destinatarios por setor; notificando sem recorte')
        return qs


def format_user_name(user):
    """Formata o nome do usuário"""
    if not user:
        return None
    if user.first_name and user.last_name:
        return f"{user.first_name} {user.last_name}"
    elif user.first_name:
        return user.first_name
    elif user.last_name:
        return user.last_name
    return user.username


@receiver(pre_save, sender=Card)
def card_pre_save(sender, instance, **kwargs):
    """Salvar dados anteriores antes de salvar para detectar mudanças"""
    if instance.pk:
        try:
            old_instance = Card.objects.select_related('projeto', 'responsavel').get(pk=instance.pk)
            from .log_mudancas import foto as foto_do_card
            instance._foto_log = foto_do_card(old_instance)
            instance._previous_status = old_instance.status
            instance._previous_data = {
                'nome': old_instance.nome,
                'descricao': old_instance.descricao,
                'status': old_instance.status,
                'prioridade': old_instance.prioridade,
                'area': old_instance.area,
                'tipo': old_instance.tipo,
                'responsavel_id': old_instance.responsavel.id if old_instance.responsavel else None,
                'data_inicio': old_instance.data_inicio,
                'data_fim': old_instance.data_fim,
                'complexidade_selected_items': old_instance.complexidade_selected_items or [],
                'complexidade_selected_development': old_instance.complexidade_selected_development,
                'complexidade_custom_items': old_instance.complexidade_custom_items or [],
                'card_comment': old_instance.card_comment,
            }
        except Card.DoesNotExist:
            instance._previous_status = None
            instance._previous_data = None
            instance._foto_log = None
    else:
        instance._previous_status = None
        instance._previous_data = None
        instance._foto_log = None

    # Última vez que o card passou a finalizado (não confundir com updated_at).
    if instance.status == CardStatus.FINALIZADO:
        if instance._previous_status != CardStatus.FINALIZADO:
            instance.finalizado_em = timezone.now()
    elif instance._previous_status == CardStatus.FINALIZADO:
        instance.finalizado_em = None

    from .business_time import apply_development_time_metrics

    previous_data = getattr(instance, '_previous_data', None) or {}
    status_changed = instance._previous_status != instance.status
    data_inicio_changed = previous_data.get('data_inicio') != instance.data_inicio
    needs_metrics_update = (
        status_changed
        or data_inicio_changed
        or not instance.pk
    )
    if needs_metrics_update:
        apply_development_time_metrics(instance)


@receiver(pre_save, sender=User)
def user_pre_save(sender, instance, **kwargs):
    """Salvar role anterior antes de salvar"""
    if instance.pk:
        try:
            old_instance = User.objects.get(pk=instance.pk)
            instance._previous_role = old_instance.role
        except User.DoesNotExist:
            instance._previous_role = None
    else:
        instance._previous_role = None


@receiver(post_save, sender=Card)
def card_registra_log_de_mudancas(sender, instance, created, raw=False, update_fields=None, **kwargs):
    """Log de mudanças do card (RF3). Fora do try/except de propósito: roda dentro
    do `Card.save()` atômico, então uma falha aqui desfaz a própria mudança —
    mudança e linha de log são gravadas juntas ou nenhuma é."""
    if raw:
        return
    from .log_mudancas import registrar_mudancas
    registrar_mudancas(instance, getattr(instance, '_foto_log', None), created,
                       update_fields=update_fields)


@receiver(post_save, sender=Card)
def card_created_or_updated(sender, instance, created, **kwargs):
    """Notificar quando um card é criado ou atualizado"""
    import logging
    logger = logging.getLogger(__name__)
    logger.info(f'[CardSignal] Signal executado! Card ID: {instance.id}, Nome: {instance.nome}, Created: {created}')
    
    if created:
        logger.info(f'[CardSignal] Card criado! ID: {instance.id}, Nome: {instance.nome}')
        # Obter usuário da requisição se disponível
        usuario = None
        # Tentar obter de múltiplas fontes
        if hasattr(instance, '_request_user'):
            usuario = instance._request_user
        elif hasattr(_thread_locals, 'user'):
            usuario = _thread_locals.user

        # `_log_proprio`: quem cria escreve a própria linha e avisa quem precisa (TD).
        if (getattr(instance, '_from_sprint_replication', False)
                or getattr(instance, '_log_proprio', False)):
            return
        
        # Mapeamento de valores para labels
        prioridade_labels = dict(Priority.choices)
        
        area_labels = dict(CardArea.choices)
        
        tipo_labels = dict(CardType.choices)
        
        status_labels = {
            'a_desenvolver': 'A Desenvolver',
            'em_desenvolvimento': 'Em Desenvolvimento',
            'parado_pendencias': 'Parado por Pendências',
            'em_homologacao': 'Em Homologação',
            'finalizado': 'Concluído',
            'inviabilizado': 'Inviabilizado',
        }
        
        # Construir descrição detalhada
        descricao_parts = [f'Card "{instance.nome}" criado com os seguintes dados:']
        descricao_parts.append(f'• Nome: {instance.nome}')
        if instance.descricao:
            descricao_parts.append(f'• Descrição: {instance.descricao[:100]}{"..." if len(instance.descricao) > 100 else ""}')
        descricao_parts.append(f'• Status: {status_labels.get(instance.status, instance.status)}')
        descricao_parts.append(f'• Prioridade: {prioridade_labels.get(instance.prioridade, instance.prioridade)}')
        descricao_parts.append(f'• Área: {area_labels.get(instance.area, instance.area)}')
        descricao_parts.append(f'• Tipo: {tipo_labels.get(instance.tipo, instance.tipo)}')
        if instance.responsavel:
            descricao_parts.append(f'• Responsável: {format_user_name(instance.responsavel)}')
        else:
            descricao_parts.append('• Responsável: Não atribuído')
        if instance.data_inicio:
            descricao_parts.append(f'• Data de Início: {instance.data_inicio.strftime("%d/%m/%Y %H:%M")}')
        if instance.data_fim:
            descricao_parts.append(f'• Prazo de Entrega: {instance.data_fim.strftime("%d/%m/%Y %H:%M")}')
        if instance.script_url:
            descricao_parts.append(f'• Script URL: {instance.script_url}')
        
        # Mapeamento de complexidade (ID -> label e horas)
        complexidade_map = {
            'ler_script': {'label': 'Ler script e conferir informações do video', 'hours': 1},
            'solicitar_usuario': {'label': 'Solicitar criação de usuário / vm', 'hours': 1},
            'testes_iniciais': {'label': 'Testes iniciais na maquina', 'hours': 3},
            'configurar_projeto': {'label': 'Configurar projeto na vm', 'hours': 1},
            'desenvolvimento_basico': {'label': 'Desenvolvimento básico', 'hours': 8},
            'desenvolvimento_medio': {'label': 'Desenvolvimento médio', 'hours': 24},
            'desenvolvimento_dificil': {'label': 'Desenvolvimento difícil', 'hours': 40},
        }
        
        # Complexidade do projeto
        has_complexidade = (
            instance.complexidade_selected_items or 
            instance.complexidade_selected_development or 
            instance.complexidade_custom_items
        )
        if has_complexidade:
            descricao_parts.append('• Complexidade do projeto:')
            
            # Itens selecionados
            if instance.complexidade_selected_items:
                for item_id in instance.complexidade_selected_items:
                    if item_id in complexidade_map:
                        item_info = complexidade_map[item_id]
                        descricao_parts.append(f'  - {item_info["label"]}: {item_info["hours"]}h')
                    else:
                        # Fallback se não estiver no mapeamento
                        label = item_id.replace('_', ' ').title()
                        descricao_parts.append(f'  - {label}')
            
            # Desenvolvimento selecionado (como item de complexidade)
            if instance.complexidade_selected_development:
                dev_id = instance.complexidade_selected_development
                if dev_id in complexidade_map:
                    dev_info = complexidade_map[dev_id]
                    descricao_parts.append(f'  - {dev_info["label"]}: {dev_info["hours"]}h')
                else:
                    # Fallback se não estiver no mapeamento
                    label = dev_id.replace('_', ' ').title()
                    descricao_parts.append(f'  - {label}')
            
            # Itens personalizados
            if instance.complexidade_custom_items:
                for custom_item in instance.complexidade_custom_items:
                    if isinstance(custom_item, dict):
                        label = custom_item.get('label', 'Item personalizado')
                        hours = custom_item.get('hours', 0)
                        descricao_parts.append(f'  - {label}: {hours}h')
                    else:
                        descricao_parts.append(f'  - {custom_item}')
        
        descricao_completa = '\n'.join(descricao_parts)
        
        # Criar CardLog apenas se ainda não existir (para evitar duplicação se o serializer também criar)
        import logging
        logger = logging.getLogger(__name__)
        logger.info(f'[CardLog] Tentando criar log para card {instance.id} (nome: {instance.nome})')

        
        # Verificar se já existe um log (o serializer pode ter criado)
        if CardLog.objects.filter(card=instance, tipo_evento=CardLogEventType.CRIADO).exists():
            logger.info(f'[CardLog] Log já existe para card {instance.id}, pulando criação no signal')
            return
        
        try:
            log = CardLog.objects.create(
                card=instance,
                tipo_evento=CardLogEventType.CRIADO,
                descricao=descricao_completa,
                usuario=usuario
            )
            logger.info(f'[CardLog] Log criado com sucesso! ID: {log.id}, Card: {instance.id}')
        except Exception as e:
            # Log o erro mas não interrompa o processo
            logger.error(f'[CardLog] Erro ao criar CardLog para card {instance.id}: {str(e)}', exc_info=True)
            # Tentar criar sem usuário
            try:
                log = CardLog.objects.create(
                    card=instance,
                    tipo_evento=CardLogEventType.CRIADO,
                    descricao=descricao_completa,
                    usuario=None
                )
                logger.info(f'[CardLog] Log criado sem usuário! ID: {log.id}, Card: {instance.id}')
            except Exception as e2:
                logger.error(f'[CardLog] Erro ao criar CardLog sem usuário para card {instance.id}: {str(e2)}', exc_info=True)
        
        # Card criado - notificações
        if instance.responsavel:
            send_notification(
                user_id=instance.responsavel.id,
                tipo=NotificationType.CARD_CREATED,
                titulo='Novo Card Atribuído',
                mensagem=f'Um novo card "{instance.nome}" foi criado e atribuído a você.',
                card_id=instance.id,
                project_id=instance.projeto.id,
                metadata={'card_nome': instance.nome, 'project_nome': instance.projeto.nome}
            )
        
        # Notificar gerente do projeto
        if instance.projeto.gerente_atribuido:
            send_notification(
                user_id=instance.projeto.gerente_atribuido.id,
                tipo=NotificationType.CARD_CREATED,
                titulo='Novo Card Criado',
                mensagem=f'Um novo card "{instance.nome}" foi criado no projeto "{instance.projeto.nome}".',
                card_id=instance.id,
                project_id=instance.projeto.id,
                metadata={'card_nome': instance.nome, 'project_nome': instance.projeto.nome}
            )
        
        # Demanda (card no projeto "Sugestões") aguarda avaliação de quem
        # transforma sugestão em trabalho planejado — quem gerencia projetos.
        # `alcancando` limita ao setor da demanda: a mensagem carrega o nome do
        # card e o de quem o criou, e quem não enxerga a demanda em
        # `/api/cards/` também não deveria lê-la na caixa de notificações.
        if instance.projeto.nome == 'Sugestões':
            avaliadores = usuarios_com_permissao(
                'manage_projects', alcancando=instance)  # fail-open enquanto flag OFF
            criador_nome = format_user_name(instance.criado_por) if instance.criado_por else 'Usuário desconhecido'
            for avaliador in avaliadores:
                send_notification(
                    user_id=avaliador.id,
                    tipo=NotificationType.CARD_CREATED,
                    titulo='Nova Demanda Criada',
                    mensagem=f'Uma nova demanda "{instance.nome}" foi criada por {criador_nome} e aguarda avaliação.',
                    card_id=instance.id,
                    project_id=instance.projeto.id,
                    metadata={'card_nome': instance.nome, 'criador': criador_nome}
                )

        from .realtime import broadcast_kanban_changed
        actor = getattr(instance, '_request_user', None)
        broadcast_kanban_changed(instance, actor_user_id=actor.id if actor else None)
    else:
        # A virada MOVE o card (RF9), então ela chega aqui como edição. Não é
        # edição de ninguém: sem este retorno, cada card pendente avisa o
        # responsável e o gerente com um "Card Atualizado" sem mudança alguma.
        # Quem conta a transferência é a linha do tempo do card.
        if getattr(instance, '_from_sprint_replication', False):
            return

        # Card atualizado - verificar se o status mudou (card movido)
        old_status = None
        if hasattr(instance, '_previous_status'):
            old_status = instance._previous_status
        
        if old_status and old_status != instance.status:
            # Card foi movido para outra etapa
            status_labels = {
                'a_desenvolver': 'A Desenvolver',
                'em_desenvolvimento': 'Em Desenvolvimento',
                'parado_pendencias': 'Parado por Pendências',
                'em_homologacao': 'Em Homologação',
                'finalizado': 'Concluído',
                'inviabilizado': 'Inviabilizado',
            }
            status_labels = com_rotulos_da_td(status_labels)
            old_label = status_labels.get(old_status, old_status)
            new_label = status_labels.get(instance.status, instance.status)
            
            user_ids = []
            if instance.responsavel:
                user_ids.append(instance.responsavel.id)
            if instance.projeto.gerente_atribuido:
                user_ids.append(instance.projeto.gerente_atribuido.id)
            
            for user_id in user_ids:
                send_notification(
                    user_id=user_id,
                    tipo=NotificationType.CARD_MOVED,
                    titulo='Card Movido',
                    mensagem=f'O card "{instance.nome}" foi movido de "{old_label}" para "{new_label}".',
                    card_id=instance.id,
                    project_id=instance.projeto.id,
                    metadata={
                        'card_nome': instance.nome,
                        'project_nome': instance.projeto.nome,
                        'old_status': old_status,
                        'new_status': instance.status
                    }
                )

            # Broadcast WebSocket: notifica TODOS os clientes conectados ao
            # Kanban da sprint atual (só dispara se sprint estiver em andamento).
            # Import local para evitar ciclo em apps.ready.
            from .realtime import broadcast_card_moved
            actor = getattr(instance, '_request_user', None)
            actor_user_id = actor.id if actor else None
            broadcast_card_moved(instance, old_status, instance.status, actor_user_id)
        elif getattr(instance, '_log_proprio', False):
            # Quem salvou já escreveu a linha da timeline, com campos que o card
            # não conhece (TD). Outra aqui repetiria metade da mesma mudança.
            pass
        else:
            # Card atualizado (sem mudança de status) - detectar campos alterados
            changes = []
            if hasattr(instance, '_previous_data') and instance._previous_data:
                old_data = instance._previous_data
                
                # Mapeamento de campos para labels
                field_labels = {
                    'nome': 'Nome',
                    'descricao': 'Descrição',
                    'prioridade': 'Prioridade',
                    'area': 'Área',
                    'tipo': 'Tipo',
                    'responsavel_id': 'Responsável',
                    'data_inicio': 'Data de Início',
                    'data_fim': 'Prazo de Entrega',
                }
                
                # Mapeamento de valores para labels
                prioridade_labels = dict(Priority.choices)
                
                area_labels = dict(CardArea.choices)
                
                tipo_labels = dict(CardType.choices)
                
                # Verificar cada campo
                if old_data.get('nome') != instance.nome:
                    changes.append(f'Nome: "{old_data.get("nome")}" → "{instance.nome}"')
                
                if old_data.get('descricao') != instance.descricao:
                    old_desc = old_data.get('descricao') or '(vazio)'
                    new_desc = instance.descricao or '(vazio)'
                    changes.append(f'Descrição: "{old_desc[:50]}..." → "{new_desc[:50]}..."')
                
                if old_data.get('prioridade') != instance.prioridade:
                    old_prior = prioridade_labels.get(old_data.get('prioridade'), old_data.get('prioridade'))
                    new_prior = prioridade_labels.get(instance.prioridade, instance.prioridade)
                    changes.append(f'Prioridade: {old_prior} → {new_prior}')
                
                if old_data.get('area') != instance.area:
                    old_area = area_labels.get(old_data.get('area'), old_data.get('area'))
                    new_area = area_labels.get(instance.area, instance.area)
                    changes.append(f'Área: {old_area} → {new_area}')
                
                if old_data.get('tipo') != instance.tipo:
                    old_tipo = tipo_labels.get(old_data.get('tipo'), old_data.get('tipo'))
                    new_tipo = tipo_labels.get(instance.tipo, instance.tipo)
                    changes.append(f'Tipo: {old_tipo} → {new_tipo}')
                
                if old_data.get('responsavel_id') != (instance.responsavel.id if instance.responsavel else None):
                    old_resp = None
                    if old_data.get('responsavel_id'):
                        try:
                            old_user = User.objects.get(id=old_data.get('responsavel_id'))
                            old_resp = format_user_name(old_user)
                        except User.DoesNotExist:
                            old_resp = 'N/A'
                    else:
                        old_resp = 'Ninguém'
                    
                    new_resp = format_user_name(instance.responsavel) if instance.responsavel else 'Ninguém'
                    changes.append(f'Responsável: {old_resp} → {new_resp}')
                    from .realtime import broadcast_kanban_changed
                    actor = getattr(instance, '_request_user', None)
                    broadcast_kanban_changed(
                        instance,
                        actor_user_id=actor.id if actor else None,
                    )
                
                if old_data.get('data_inicio') != instance.data_inicio:
                    old_date = old_data.get('data_inicio').strftime('%d/%m/%Y %H:%M') if old_data.get('data_inicio') else 'Não definida'
                    new_date = instance.data_inicio.strftime('%d/%m/%Y %H:%M') if instance.data_inicio else 'Não definida'
                    changes.append(f'Data de Início: {old_date} → {new_date}')
                
                if old_data.get('data_fim') != instance.data_fim:
                    old_date = old_data.get('data_fim').strftime('%d/%m/%Y') if old_data.get('data_fim') else 'Não definida'
                    new_date = instance.data_fim.strftime('%d/%m/%Y') if instance.data_fim else 'Não definida'
                    changes.append(f'Prazo de Entrega: {old_date} → {new_date}')

                # Card empurrado por um encaixe (RF5): as datas PREVISTAS também andam, e só esta
                # linha do tempo as mostra para quem abre o card. As previstas não entram na lista
                # geral porque um pedido de mudança aprovado já escreve a própria linha.
                if getattr(instance, '_log_acao', None) == 'encaixe' or getattr(instance, '_empurrao_por_atraso', False):
                    from .log_mudancas import CAMPOS as campos_do_log, foto as foto_do_card
                    antes = getattr(instance, '_foto_log', None) or {}
                    depois = foto_do_card(instance)
                    for campo in ('data_inicio_prevista', 'data_fim_prevista'):
                        if antes.get(campo) != depois.get(campo):
                            changes.append(f'{campos_do_log[campo][0]}: '
                                           f'{antes.get(campo) or "Não definida"} → {depois.get(campo) or "Não definida"}')
                
                # Verificar se card_comment mudou (tratando None e string vazia como equivalentes)
                old_card_comment = str(old_data.get('card_comment')) if old_data.get('card_comment') else ''
                new_card_comment = str(instance.card_comment) if instance.card_comment else ''
                card_comment_changed = old_card_comment.strip() != new_card_comment.strip()
                
                import logging
                logger = logging.getLogger(__name__)
                logger.info(f'[Card Signal] Card {instance.id} - card_comment mudou: {card_comment_changed}')
                logger.info(f'[Card Signal] Comentário antigo: "{old_card_comment}", Comentário novo: "{new_card_comment}"')
                
                if card_comment_changed:
                    # O comentário do card é recado de andamento para quem
                    # coordena o trabalho alheio — o mesmo punhado de pessoas
                    # que antes eram supervisor/gerente/admin. `view_metrics`
                    # não serve aqui: é o gate das telas consolidadas e quase
                    # todo mundo tem, o que transformaria isto em spam.
                    #
                    # `alcancando` recorta por setor: coordenar trabalho alheio
                    # é coordenar o trabalho do SEU setor. Sem isso, a mensagem
                    # ('O comentário do card "<nome>" foi atualizado.') entrega
                    # o nome de um card do setor A a todo gerente da empresa.
                    acompanhamento = usuarios_com_permissao(
                        'manage_others_cards', alcancando=instance)  # fail-open enquanto flag OFF

                    user_ids = [user.id for user in acompanhamento]

                    # Também notificar o responsável do card e o gerente do projeto
                    if instance.responsavel:
                        if instance.responsavel.id not in user_ids:
                            user_ids.append(instance.responsavel.id)
                    
                    if instance.projeto and instance.projeto.gerente_atribuido:
                        if instance.projeto.gerente_atribuido.id not in user_ids:
                            user_ids.append(instance.projeto.gerente_atribuido.id)
                    
                    if user_ids:
                        send_notification_to_multiple_users(
                            user_ids=user_ids,
                            tipo=NotificationType.CARD_UPDATED,
                            titulo='Comentário do Card Atualizado',
                            mensagem=f'O comentário do card "{instance.nome}" foi atualizado.',
                            card_id=instance.id,
                            project_id=instance.projeto.id if instance.projeto else None,
                            metadata={
                                'card_nome': instance.nome,
                                'comment_changed': True
                            }
                        )
                
                # Mapeamento de complexidade (ID -> label e horas) - mesmo usado no log de criação
                complexidade_map = {
                    'ler_script': {'label': 'Ler script e conferir informações do video', 'hours': 1},
                    'solicitar_usuario': {'label': 'Solicitar criação de usuário / vm', 'hours': 1},
                    'testes_iniciais': {'label': 'Testes iniciais na maquina', 'hours': 3},
                    'configurar_projeto': {'label': 'Configurar projeto na vm', 'hours': 1},
                    'desenvolvimento_basico': {'label': 'Desenvolvimento básico', 'hours': 8},
                    'desenvolvimento_medio': {'label': 'Desenvolvimento médio', 'hours': 24},
                    'desenvolvimento_dificil': {'label': 'Desenvolvimento difícil', 'hours': 40},
                }
                
                # Função auxiliar para formatar lista de complexidade
                def format_complexidade_items(items, dev_item=None):
                    """Formata itens de complexidade no formato do log de criação"""
                    if not items and not dev_item:
                        return 'Nenhum'
                    
                    formatted = []
                    # Adicionar itens selecionados
                    if items:
                        for item_id in items:
                            if item_id in complexidade_map:
                                item_info = complexidade_map[item_id]
                                formatted.append(f'{item_info["label"]}: {item_info["hours"]}h')
                            else:
                                label = item_id.replace('_', ' ').title()
                                formatted.append(label)
                    
                    # Adicionar desenvolvimento selecionado (se não estiver já na lista de items)
                    if dev_item and dev_item not in items:
                        if dev_item in complexidade_map:
                            dev_info = complexidade_map[dev_item]
                            formatted.append(f'{dev_info["label"]}: {dev_info["hours"]}h')
                        else:
                            label = dev_item.replace('_', ' ').title()
                            formatted.append(label)
                    
                    return ', '.join(formatted) if formatted else 'Nenhum'
                
                # Verificar mudanças nos campos de complexidade
                old_selected_items = old_data.get('complexidade_selected_items') or []
                new_selected_items = instance.complexidade_selected_items or []
                old_selected_dev = old_data.get('complexidade_selected_development')
                new_selected_dev = instance.complexidade_selected_development
                old_custom_items = old_data.get('complexidade_custom_items') or []
                new_custom_items = instance.complexidade_custom_items or []
                
                # Verificar se houve mudança em qualquer campo de complexidade
                has_complexidade_change = (
                    old_selected_items != new_selected_items or
                    old_selected_dev != new_selected_dev or
                    old_custom_items != new_custom_items
                )
                
                if has_complexidade_change:
                    # Formatar complexidade antiga e nova no formato do log de criação
                    old_complexidade = []
                    new_complexidade = []
                    
                    # Itens selecionados antigos
                    if old_selected_items:
                        for item_id in old_selected_items:
                            if item_id in complexidade_map:
                                item_info = complexidade_map[item_id]
                                old_complexidade.append(f'{item_info["label"]}: {item_info["hours"]}h')
                            else:
                                label = item_id.replace('_', ' ').title()
                                old_complexidade.append(label)
                    
                    # Desenvolvimento antigo (se não estiver já na lista)
                    if old_selected_dev and old_selected_dev not in old_selected_items:
                        if old_selected_dev in complexidade_map:
                            dev_info = complexidade_map[old_selected_dev]
                            old_complexidade.append(f'{dev_info["label"]}: {dev_info["hours"]}h')
                        else:
                            label = old_selected_dev.replace('_', ' ').title()
                            old_complexidade.append(label)
                    
                    # Itens personalizados antigos
                    if old_custom_items:
                        for custom_item in old_custom_items:
                            if isinstance(custom_item, dict):
                                label = custom_item.get('label', 'Item personalizado')
                                hours = custom_item.get('hours', 0)
                                old_complexidade.append(f'{label}: {hours}h')
                            else:
                                old_complexidade.append(str(custom_item))
                    
                    # Itens selecionados novos
                    if new_selected_items:
                        for item_id in new_selected_items:
                            if item_id in complexidade_map:
                                item_info = complexidade_map[item_id]
                                new_complexidade.append(f'{item_info["label"]}: {item_info["hours"]}h')
                            else:
                                label = item_id.replace('_', ' ').title()
                                new_complexidade.append(label)
                    
                    # Desenvolvimento novo (se não estiver já na lista)
                    if new_selected_dev and new_selected_dev not in new_selected_items:
                        if new_selected_dev in complexidade_map:
                            dev_info = complexidade_map[new_selected_dev]
                            new_complexidade.append(f'{dev_info["label"]}: {dev_info["hours"]}h')
                        else:
                            label = new_selected_dev.replace('_', ' ').title()
                            new_complexidade.append(label)
                    
                    # Itens personalizados novos
                    if new_custom_items:
                        for custom_item in new_custom_items:
                            if isinstance(custom_item, dict):
                                label = custom_item.get('label', 'Item personalizado')
                                hours = custom_item.get('hours', 0)
                                new_complexidade.append(f'{label}: {hours}h')
                            else:
                                new_complexidade.append(str(custom_item))
                    
                    # Criar mensagem formatada como no log de criação (mostrando apenas o estado atual)
                    complexidade_change = ['Complexidade do projeto:']
                    if new_complexidade:
                        for item in new_complexidade:
                            complexidade_change.append(f'  - {item}')
                    else:
                        complexidade_change.append('  - Nenhum')
                    
                    changes.append('\n'.join(complexidade_change))
            
            # Criar mensagem com as mudanças
            if changes:
                mensagem = f'O card "{instance.nome}" foi atualizado:\n' + '\n'.join(f'• {change}' for change in changes)
                # Encaixe: quem abre o card precisa ver POR QUE a data andou, não só que andou.
                if (getattr(instance, '_log_acao', None) == 'encaixe' or getattr(instance, '_empurrao_por_atraso', False)) \
                        and getattr(instance, '_log_motivo', ''):
                    mensagem += f'\n\nMotivo: {instance._log_motivo}'
            else:
                mensagem = f'O card "{instance.nome}" foi atualizado.'
            
            # Criar CardLog se houver mudanças
            if changes:
                # Obter usuário da requisição se disponível
                usuario = None
                if hasattr(instance, '_request_user'):
                    usuario = instance._request_user
                elif hasattr(instance, '_updated_by'):
                    usuario = instance._updated_by
                
                CardLog.objects.create(
                    card=instance,
                    tipo_evento=CardLogEventType.ALTERACAO,
                    descricao=mensagem,
                    usuario=usuario
                )
            
            # Notificar responsável
            if instance.responsavel:
                send_notification(
                    user_id=instance.responsavel.id,
                    tipo=NotificationType.CARD_UPDATED,
                    titulo='Card Atualizado',
                    mensagem=mensagem,
                    card_id=instance.id,
                    project_id=instance.projeto.id,
                    metadata={
                        'card_nome': instance.nome,
                        'project_nome': instance.projeto.nome,
                        'changes': changes
                    }
                )
            
            # Notificar gerente do projeto
            if instance.projeto.gerente_atribuido:
                send_notification(
                    user_id=instance.projeto.gerente_atribuido.id,
                    tipo=NotificationType.CARD_UPDATED,
                    titulo='Card Atualizado',
                    mensagem=mensagem,
                    card_id=instance.id,
                    project_id=instance.projeto.id,
                    metadata={
                        'card_nome': instance.nome,
                        'project_nome': instance.projeto.nome,
                        'changes': changes
                    }
                )
            
            # Demanda (card no projeto "Sugestões"): quem avalia é quem gerencia
            # projetos, mesmo público avisado na criação — e com o mesmo recorte
            # de setor da criação, pelo mesmo motivo.
            if instance.projeto.nome == 'Sugestões':
                avaliadores = usuarios_com_permissao(
                    'manage_projects', alcancando=instance)  # fail-open enquanto flag OFF
                criador_nome = format_user_name(instance.criado_por) if instance.criado_por else 'Usuário desconhecido'
                for avaliador in avaliadores:
                    send_notification(
                        user_id=avaliador.id,
                        tipo=NotificationType.CARD_UPDATED,
                        titulo='Demanda Atualizada',
                        mensagem=f'A demanda "{instance.nome}" criada por {criador_nome} foi atualizada.',
                        card_id=instance.id,
                        project_id=instance.projeto.id,
                        metadata={'card_nome': instance.nome, 'criador': criador_nome, 'changes': changes}
                    )


@receiver(post_delete, sender=Card)
def card_deleted(sender, instance, **kwargs):
    """Notificar quando um card é deletado"""
    user_ids = []
    # Junção de duplicado (juntar_duplicados): o card continua existindo com o mesmo nome;
    # dizer ao dev que ele foi "deletado" seria mentira. O quadro ainda precisa recarregar.
    if getattr(instance, '_juncao_de_duplicado', False):
        from .realtime import broadcast_kanban_changed
        broadcast_kanban_changed(instance)
        return
    
    if instance.responsavel:
        user_ids.append(instance.responsavel.id)
    
    if instance.projeto.gerente_atribuido:
        user_ids.append(instance.projeto.gerente_atribuido.id)
    
    if user_ids:
        send_notification_to_multiple_users(
            user_ids=user_ids,
            tipo=NotificationType.CARD_DELETED,
            titulo='Card Deletado',
            mensagem=f'O card "{instance.nome}" foi deletado.',
            project_id=instance.projeto.id,
            metadata={'card_nome': instance.nome, 'project_nome': instance.projeto.nome}
        )

    from .realtime import broadcast_kanban_changed
    broadcast_kanban_changed(instance)


@receiver(post_save, sender=Sprint)
def sprint_created(sender, instance, created, **kwargs):
    """Notificar quando uma sprint é criada.

    A sprint é a autoridade do setor (ver o comentário em models.py:30), então
    o aviso de criação para a plataforma inteira era o vazamento mais direto
    que existia: o tipo `sprint_created` é opt-in livre em
    `PATCH /api/notifications/preferences/`, e quem o ligasse passava a receber
    nome e id de toda sprint de todo setor — um enumerador de ids de sprint que
    `scope_sprints` esconde em `/api/sprints/`.

    O supervisor entra sempre: ele acabou de criar a sprint e pode tê-la criado
    para outro setor (o campo `setor` é gravável por quem tem
    `manage_setor_sharing`), e um descompasso de cadastro não pode calar o aviso
    justamente para o autor.

    Limite conhecido: `setores_compartilhados` informado JÁ no POST de criação
    não é visto aqui — o DRF grava o M2M depois do `save()`, ou seja, depois
    deste `post_save`. Nesse caso o setor convidado não recebe o aviso de
    criação (recebe todo o resto). Corrigir exigiria adiar o envio para fora do
    signal, o que mudaria o comportamento atual — fora do escopo desta fase.
    """
    if created:
        try:
            users = usuarios_que_alcancam(
                User.objects.filter(is_active=True),
                instance,
                sempre_ids=(instance.supervisor_id,),
            )  # fail-open enquanto flag OFF
            user_ids = [user.id for user in users]
            if user_ids:
                send_notification_to_multiple_users(
                    user_ids=user_ids,
                    tipo=NotificationType.SPRINT_CREATED,
                    titulo='Nova Sprint Criada',
                    mensagem=f'A sprint "{instance.nome}" foi criada.',
                    sprint_id=int(instance.id) if instance.id is not None else None,
                    metadata={'sprint_nome': instance.nome}
                )
        except Exception as e:
            import logging
            logging.getLogger(__name__).exception('Erro ao enviar notificação de sprint criada: %s', e)


@receiver(post_save, sender=Project)
def project_created(sender, instance, created, **kwargs):
    """Notificar quando um projeto é criado"""
    if created:
        # Notificar gerente atribuído
        if instance.gerente_atribuido:
            send_notification(
                user_id=instance.gerente_atribuido.id,
                tipo=NotificationType.PROJECT_CREATED,
                titulo='Novo Projeto Atribuído',
                mensagem=f'Um novo projeto "{instance.nome}" foi criado e atribuído a você.',
                project_id=instance.id,
                sprint_id=instance.sprint.id,
                metadata={'project_nome': instance.nome, 'sprint_nome': instance.sprint.nome}
            )


@receiver(post_save, sender=User)
def user_role_changed(sender, instance, created, **kwargs):
    """Notificar quando o cargo de um usuário é alterado"""
    if not created:
        # Verificar se o role mudou
        if hasattr(instance, '_previous_role'):
            if instance._previous_role != instance.role:
                send_notification(
                    user_id=instance.id,
                    tipo=NotificationType.ROLE_CHANGED,
                    titulo='Cargo Alterado',
                    mensagem=f'Seu cargo foi alterado para {instance.get_role_display()}.',
                    metadata={'old_role': instance._previous_role, 'new_role': instance.role}
                )


# Signal de CardLog removido - logs não geram mais notificações
# As notificações de atualização de card já mostram os dados alterados



# Signals de CardTodo removidos — tipo card_todo_updated foi removido da plataforma.
# Notificações sobre subtarefas (TODOs) eram muito ruidosas (Supervisores+Gerentes+Admins+Responsável).


@receiver(post_save, sender=Card)
def remove_pins_when_card_finalized(sender, instance, created, **kwargs):
    """Remove fixações (CardPin) quando o card é finalizado ou inviabilizado.

    A página "Meus Afazeres → Cards Fixados" só lista cards em andamento da
    sprint atual. Ao concluir/inviabilizar o card, a fixação perde o sentido.
    """
    if created:
        return
    previous_status = getattr(instance, '_previous_status', None)
    terminal_statuses = (CardStatus.FINALIZADO, CardStatus.INVIABILIZADO)
    if instance.status in terminal_statuses and previous_status not in terminal_statuses:
        CardPin.objects.filter(card=instance).delete()


@receiver(post_save, sender=ScoreCriterion)
@receiver(post_delete, sender=ScoreCriterion)
def recompute_card_scores_on_criterion_change(sender, instance, **kwargs):
    """Recalcula o score_final de todos os CardScores quando um critério é
    criado, editado (peso/sinal/ativo) ou removido — mantendo o valor consistente
    com a fórmula atual.

    Necessário porque `score_final` é denormalizado: sem isto, mudar um peso ou
    remover um critério (que apaga os valores por cascade) deixaria os scores
    defasados.
    """
    for cs in CardScore.objects.all():
        antigo = cs.score_final
        novo = cs.calcular_score()
        if antigo != novo:
            cs.save(update_fields=['score_final'])
