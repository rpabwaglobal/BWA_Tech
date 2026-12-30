import logging
from celery import shared_task
from datetime import datetime, timedelta, time
from django.utils import timezone
from django.db.models import Q
from .models import Card, Notification, NotificationType, Sprint, WeeklyPriorityConfig
from .notification_utils import send_notification
from .prazo import prazo_vencido
from .services import finalizar_sprint_replicacao

logger = logging.getLogger(__name__)


@shared_task
def empurrar_atrasos_do_dia():
    """Uma vez por dia: empurra os cards a desenvolver que ficam atrás de um card atrasado.

    A regra, o porquê e a idempotência (repetir no mesmo dia não anda de novo) estão em
    `empurrar_atrasos`. O worker não recarrega: reinicie-o depois de mexer aqui.
    """
    from . import empurrar_atrasos

    itens = empurrar_atrasos.aplicar()
    logger.info('[empurrar_atrasos] %s card(s) empurrado(s)', len(itens))
    return len(itens)


@shared_task
def check_card_deadlines():
    """
    Verifica cards com data_fim próxima e cria notificações de alerta.
    Roda a cada minuto.

    SÓ olha cards de sprint NÃO finalizada (BUG2 do PRD de dez/2026). Antes
    varria o sistema inteiro: card que ficou aberto numa sprint já encerrada
    seguia "atrasado" para sempre e gerava aviso a cada 2 horas — em produção
    eram ~2.250 por dia e 357 mil acumulados, com o sino cheio de sprints que
    ninguém mais acompanha. Sprint finalizada já passou pela virada, e o que
    sobrou nela deixou de ser responsabilidade dela.

    O aviso de ATRASO é no máximo UM POR DIA por card (ver `inicio_do_dia`); os
    de 24 h, 1 h e 10 min já são pontuais (janela estreita) e só precisam do
    escopo acima.
    """
    now = timezone.now()
    # Início do dia no fuso do projeto: "um por dia" é por dia de calendário,
    # não "24 horas desde o último" (que deslizaria uns minutos a cada dia).
    inicio_do_dia = timezone.localtime(now).replace(
        hour=0, minute=0, second=0, microsecond=0)

    # Buscar cards com data_fim definida e que não estão finalizados/inviabilizados
    cards = Card.objects.filter(
        data_fim__isnull=False,
        sprint__finalizada=False,
    ).exclude(
        # A TD não usa Prazo de Entrega; o que sobrar de antes da migração
        # viraria um aviso de atraso por dia, para sempre.
        projeto__fluxo='transformacao_digital',
    ).exclude(
        status__in=['finalizado', 'inviabilizado']
    ).select_related('responsavel', 'projeto', 'projeto__gerente_atribuido')
    
    for card in cards:
        if not card.data_fim:
            continue
        
        time_remaining = card.data_fim - now
        
        # Verificar se já existe notificação do mesmo tipo criada recentemente (últimas 2 horas)
        recent_threshold = now - timedelta(hours=2)
        
        # Card atrasado
        if prazo_vencido(card.data_fim, now):
            # Já avisou HOJE? Atraso persiste (o card segue atrasado até ser
            # entregue), então a janela de 2 horas dos outros tipos geraria um
            # aviso novo a cada 2 horas, para sempre. Um por dia mantém o
            # lembrete sem virar spam.
            existing = Notification.objects.filter(
                card_id=card.id,
                tipo=NotificationType.CARD_OVERDUE,
                data_criacao__gte=inicio_do_dia
            ).exists()
            
            if not existing:
                user_ids = []
                if card.responsavel:
                    user_ids.append(card.responsavel.id)
                if card.projeto.gerente_atribuido:
                    user_ids.append(card.projeto.gerente_atribuido.id)
                
                for user_id in user_ids:
                    send_notification(
                        user_id=user_id,
                        tipo=NotificationType.CARD_OVERDUE,
                        titulo='Card Atrasado',
                        mensagem=f'O card "{card.nome}" está atrasado. Prazo de entrega: {card.data_fim.strftime("%d/%m/%Y %H:%M")}',
                        card_id=card.id,
                        project_id=card.projeto.id,
                        metadata={
                            'card_nome': card.nome,
                            'project_nome': card.projeto.nome,
                            'data_fim': card.data_fim.isoformat()
                        }
                    )
        
        # Faltam 24 horas
        elif timedelta(hours=23, minutes=50) <= time_remaining <= timedelta(hours=24, minutes=10):
            existing = Notification.objects.filter(
                card_id=card.id,
                tipo=NotificationType.CARD_DUE_24H,
                data_criacao__gte=recent_threshold
            ).exists()
            
            if not existing:
                user_ids = []
                if card.responsavel:
                    user_ids.append(card.responsavel.id)
                if card.projeto.gerente_atribuido:
                    user_ids.append(card.projeto.gerente_atribuido.id)
                
                for user_id in user_ids:
                    send_notification(
                        user_id=user_id,
                        tipo=NotificationType.CARD_DUE_24H,
                        titulo='Card Vence em 24 Horas',
                        mensagem=f'O card "{card.nome}" vence em 24 horas. Prazo de entrega: {card.data_fim.strftime("%d/%m/%Y %H:%M")}',
                        card_id=card.id,
                        project_id=card.projeto.id,
                        metadata={
                            'card_nome': card.nome,
                            'project_nome': card.projeto.nome,
                            'data_fim': card.data_fim.isoformat()
                        }
                    )
        
        # Faltam 1 hora
        elif timedelta(minutes=50) <= time_remaining <= timedelta(hours=1, minutes=10):
            existing = Notification.objects.filter(
                card_id=card.id,
                tipo=NotificationType.CARD_DUE_1H,
                data_criacao__gte=recent_threshold
            ).exists()
            
            if not existing:
                user_ids = []
                if card.responsavel:
                    user_ids.append(card.responsavel.id)
                if card.projeto.gerente_atribuido:
                    user_ids.append(card.projeto.gerente_atribuido.id)
                
                for user_id in user_ids:
                    send_notification(
                        user_id=user_id,
                        tipo=NotificationType.CARD_DUE_1H,
                        titulo='Card Vence em 1 Hora',
                        mensagem=f'O card "{card.nome}" vence em 1 hora. Prazo de entrega: {card.data_fim.strftime("%d/%m/%Y %H:%M")}',
                        card_id=card.id,
                        project_id=card.projeto.id,
                        metadata={
                            'card_nome': card.nome,
                            'project_nome': card.projeto.nome,
                            'data_fim': card.data_fim.isoformat()
                        }
                    )
        
        # Faltam 10 minutos
        elif timedelta(minutes=5) <= time_remaining <= timedelta(minutes=15):
            existing = Notification.objects.filter(
                card_id=card.id,
                tipo=NotificationType.CARD_DUE_10MIN,
                data_criacao__gte=recent_threshold
            ).exists()
            
            if not existing:
                user_ids = []
                if card.responsavel:
                    user_ids.append(card.responsavel.id)
                if card.projeto.gerente_atribuido:
                    user_ids.append(card.projeto.gerente_atribuido.id)
                
                for user_id in user_ids:
                    send_notification(
                        user_id=user_id,
                        tipo=NotificationType.CARD_DUE_10MIN,
                        titulo='Card Vence em 10 Minutos',
                        mensagem=f'O card "{card.nome}" vence em 10 minutos. Prazo de entrega: {card.data_fim.strftime("%d/%m/%Y %H:%M")}',
                        card_id=card.id,
                        project_id=card.projeto.id,
                        metadata={
                            'card_nome': card.nome,
                            'project_nome': card.projeto.nome,
                            'data_fim': card.data_fim.isoformat()
                        }
                    )
    
    return f'Verificados {cards.count()} cards'


@shared_task
def verificar_fechamento_automatico_semana():
    """
    Verifica se chegou no horário limite de sexta-feira e fecha a semana automaticamente.
    Roda a cada minuto.
    """
    agora = timezone.now()
    
    # Verificar se é sexta-feira
    if agora.weekday() != 4:  # 4 = sexta-feira
        return 'Não é sexta-feira'
    
    # Obter configuração
    config = WeeklyPriorityConfig.get_config()
    
    # Verificar se o fechamento automático está habilitado
    if not config.fechamento_automatico:
        return 'Fechamento automático desabilitado'
    
    # Calcular início da semana (segunda-feira)
    dias_ate_segunda = agora.weekday()  # 0 = segunda, 4 = sexta
    semana_inicio = agora.date() - timedelta(days=dias_ate_segunda)
    
    # Verificar se a semana já está fechada
    if config.is_semana_fechada(semana_inicio):
        return 'Semana já está fechada'
    
    # Verificar se chegou no horário limite
    horario_atual = agora.time()
    horario_limite = config.horario_limite
    
    # Comparar horários
    if horario_atual >= horario_limite:
        # Fechar a semana
        config.fechar_semana(semana_inicio)
        return f'Semana fechada automaticamente às {horario_atual.strftime("%H:%M:%S")}'
    
    return f'Aguardando horário limite ({horario_limite.strftime("%H:%M:%S")}). Horário atual: {horario_atual.strftime("%H:%M:%S")}'


@shared_task
def fechar_sprint_em_hora(sprint_id: int, expected_close_at_iso: str):
    """
    Fecha uma sprint exatamente no horário agendado (Celery ETA).

    - expected_close_at_iso: instante em ISO8601 (deve coincidir com sprint.fechamento_em).
    """
    try:
        sprint = Sprint.objects.get(pk=sprint_id)
    except Sprint.DoesNotExist:
        return 'sprint not found'

    if sprint.finalizada:
        return 'already finalized'

    # Sprint sistêmica não fecha, nunca. Isto é cinto: `Sprint.save()` já não
    # agenda ETA para ela, mas um ETA publicado ANTES deste deploy (ou por uma
    # sprint que só depois virou sistêmica) ainda pode chegar ao worker.
    if sprint.is_system:
        return 'systemic'

    expected_dt = datetime.fromisoformat(expected_close_at_iso)
    if expected_dt.tzinfo is None:
        expected_dt = timezone.make_aware(expected_dt, timezone.get_current_timezone())

    stored = sprint.fechamento_em
    if stored is None:
        return 'no fechamento_em'
    if timezone.is_naive(stored):
        stored = timezone.make_aware(stored, timezone.get_current_timezone())

    # Se o fechamento foi alterado após o agendamento, não fecha com esta task.
    if abs((expected_dt - stored).total_seconds()) > 120:
        return 'fechamento mismatch'

    now = timezone.now()
    if now < stored:
        return 'not yet time'

    result = finalizar_sprint_replicacao(sprint, criado_por_user=None)
    if result is None:
        sprint.finalizada = True
        sprint.save(update_fields=['finalizada', 'updated_at'])

    return 'sprint closed'


@shared_task
def finalizar_sprints_por_data():
    """
    Finaliza sprints cujo instante fechamento_em já passou (fallback se Celery ETA falhar).
    """
    agora = timezone.now()

    # `is_system=False`: este é o FALLBACK por data, e a sprint sistêmica tem
    # `fechamento_em` no futuro só por causa do NOT NULL — o dia em que essa
    # data for encurtada por engano, esta varredura a fecharia e todo card de
    # feedback viraria "edição restrita" de uma vez.
    sprints = Sprint.objects.filter(
        finalizada=False, is_system=False, fechamento_em__lte=agora,
    ).order_by('fechamento_em')

    processadas = 0
    sem_destino = 0

    for sprint in sprints:
        result = finalizar_sprint_replicacao(sprint, criado_por_user=None)
        if result is None:
            sprint.finalizada = True
            sprint.save(update_fields=['finalizada', 'updated_at'])
            logger.warning(
                'Sprint %s (%s) finalizada por data mas nenhuma sprint de destino encontrada.',
                sprint.nome, sprint.id
            )
            sem_destino += 1
        else:
            processadas += 1

    return f'Sprints finalizadas por data: {processadas} replicadas, {sem_destino} sem destino.'
