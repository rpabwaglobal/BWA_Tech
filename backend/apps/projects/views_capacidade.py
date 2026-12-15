"""Visão de capacidade (PRD RF4): o calendário por dev e as abas abaixo dele.

Só leitura. O escopo por setor vem do `scope_cards`, e toda consulta ignora card
de projeto de sistema e card que sobrou em sprint encerrada (cópia antiga de um
card que já seguiu adiante: ele só entra de novo pela sprint em que está).
"""
import datetime as dt

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.permissions import PodeVerConteudo, ids_que_executam_o_trabalho
from apps.accounts.scoping import scope_cards

from . import capacidade, tabela_de_cards
from .models import (
    CARD_STATUS_FECHADOS, PRIORIDADE_PESO, Card, CardDueDateChangeRequest, Sprint,
)
from .serializers import format_user_name

LIMITE = 500  # as abas são listas de trabalho, e não a base inteira


def _abertos(request):
    """Cards não concluídos, de projeto comum e de sprint em aberto, no escopo de quem pede."""
    qs = (Card.objects
          .select_related('projeto', 'responsavel', 'sprint')
          .exclude(status__in=CARD_STATUS_FECHADOS)
          .filter(projeto__is_system=False)
          .filter(Q(sprint__isnull=True) | Q(sprint__finalizada=False)))
    return scope_cards(qs, request.user)


def _item(card, **extra):
    return {
        'id': card.pk, 'nome': card.nome, 'projeto': card.projeto_id,
        'projeto_nome': card.projeto.nome, 'status': card.status,
        'prioridade': card.prioridade, 'prioridade_display': card.get_prioridade_display(),
        'responsavel': card.responsavel_id,
        'responsavel_name': format_user_name(card.responsavel) if card.responsavel_id else '',
        'sprint_nome': card.sprint.nome if card.sprint_id else '',
        'prazo_solicitante': card.prazo_solicitante,
        'data_inicio_prevista': card.data_inicio_prevista,
        'data_fim_prevista': card.data_fim_prevista,
        'data_fim': card.data_fim,
        **extra,
    }


def _peso(card):
    return PRIORIDADE_PESO.get(card.prioridade, 9)


def _dia_livre(fins, hoje):
    """O primeiro dia útil DEPOIS do último card com data do dev; None se não há nada pela frente.

    Quem tem card vencido é tratado à parte (`atrasados`): o prazo passou, mas o card segue aberto.
    """
    ultimo = capacidade.livre_em(fins, hoje)
    if ultimo is None:
        return None
    from .encaixe import primeiro_util
    return primeiro_util(ultimo + dt.timedelta(days=1))


class CapacidadeViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated, PodeVerConteudo]

    # ── Calendário ──

    def list(self, request):
        """`?sprint=` mostra os dias da sprint; sem ela, os próximos 7 dias úteis.
        Filtros: responsavel, projeto, area, tipo, prioridade, solicitante."""
        hoje = timezone.localdate()
        periodo = (request.query_params.get('periodo') or '7').strip()
        sprint = None
        if periodo == 'sprint':
            # Os dias são os de uma sprint: a escolhida no filtro ou, sem ela, a em andamento.
            # A sprint SISTÊMICA (a do Monitoramento de Feedbacks) fica de fora: o fechamento dela
            # é daqui a ~100 anos, e viraria milhares de colunas.
            valor = (request.query_params.get('sprint') or '').strip()
            if valor.isdigit():
                sprint = Sprint.objects.filter(pk=valor).first()
            if sprint is None:
                agora = timezone.now()
                sprint = (Sprint.objects.filter(finalizada=False, is_system=False,
                                                data_inicio__lte=agora, fechamento_em__gte=agora)
                          .order_by('data_inicio').first())
        # A sprint de referência diz até quando vale a sprint, para a tela explicar se um card
        # encaixado cai fora dela: a do filtro ou, sem filtro, a em andamento (a sistêmica nunca).
        referencia = sprint
        if referencia is None:
            valor = (request.query_params.get('sprint') or '').strip()
            if valor.isdigit():
                referencia = Sprint.objects.filter(pk=valor).first()
        if referencia is None:
            agora = timezone.now()
            referencia = (Sprint.objects.filter(finalizada=False, is_system=False,
                                                data_inicio__lte=agora, fechamento_em__gte=agora)
                          .order_by('data_inicio').first())
        if referencia is not None and referencia.is_system:
            referencia = None
        if sprint:
            dias = capacidade.dias_uteis(
                timezone.localtime(sprint.data_inicio).date(),
                timezone.localtime(sprint.fechamento_em).date())
        else:
            dias = capacidade.dias_do_periodo(periodo, hoje)
        # Trava de segurança: nenhum calendário tem mais colunas do que isto.
        dias = dias[:capacidade.MAXIMO_DE_DIAS]

        todos = _abertos(request).filter(responsavel__isnull=False)
        # O filtro de sprint e dos demais campos recorta o que o calendário DESENHA;
        # o "Livre em" olha tudo que o dev tem, porque é quando ele termina de fato.
        # O filtro de Sprint recorta os cards como qualquer outro; os DIAS só dependem dele no
        # período "sprint inteira".
        filtrados = tabela_de_cards.filtrar(todos, request.query_params)

        ids_devs = ids_que_executam_o_trabalho()
        responsavel = (request.query_params.get('responsavel') or '').strip()
        if responsavel.isdigit():
            ids_devs &= {int(responsavel)}
        from django.contrib.auth import get_user_model
        devs = {u.pk: u for u in get_user_model().objects.filter(pk__in=ids_devs, is_active=True)}

        fins_por_dev, sem_data, atrasados = {}, {}, {}
        for card in todos:
            if card.responsavel_id in devs:
                intervalo = capacidade.intervalo_do_card(card)
                if intervalo:
                    # O "livre em" usa o fim estendido (o card atrasado em andamento ocupa até hoje).
                    fins_por_dev.setdefault(card.responsavel_id, []).append(
                        capacidade.intervalo_do_card(card, hoje)[1])
                    # Card aberto com prazo vencido: o dev NÃO está livre por causa dele.
                    if intervalo[1] < hoje:
                        atrasados[card.responsavel_id] = atrasados.get(card.responsavel_id, 0) + 1

        pendentes = set(CardDueDateChangeRequest.objects.filter(
            status='pending').values_list('card_id', flat=True))
        itens_por_dev = {}
        for card in filtrados:
            if card.responsavel_id not in devs:
                continue
            real = capacidade.intervalo_do_card(card)
            if real is None:
                sem_data[card.responsavel_id] = sem_data.get(card.responsavel_id, 0) + 1
                continue
            intervalo = capacidade.intervalo_do_card(card, hoje)
            if not dias or intervalo[1] < dias[0] or intervalo[0] > dias[-1]:
                continue
            itens_por_dev.setdefault(card.responsavel_id, []).append(_item(
                card, inicio=intervalo[0], fim=intervalo[1],
                fim_original=real[1] if real[1] != intervalo[1] else None,
                real=card.status in capacidade.EM_ANDAMENTO,
                mudanca_pendente=card.pk in pendentes))

        linhas = []
        for pk, user in sorted(devs.items(), key=lambda p: format_user_name(p[1]).lower()):
            itens = capacidade.distribuir_em_linhas(itens_por_dev.get(pk, []))
            linhas.append({
                'id': pk, 'nome': format_user_name(user), 'cards': itens,
                'linhas': 1 + max((i['linha'] for i in itens), default=0),
                'sem_data': sem_data.get(pk, 0),
                'livre_em': _dia_livre(fins_por_dev.get(pk, []), hoje),
                'atrasados': atrasados.get(pk, 0),
            })
        return Response({
            'hoje': hoje, 'dias': dias,
            'sprint': {'id': sprint.pk, 'nome': sprint.nome} if sprint else None,
            'sprint_referencia': {
                'nome': referencia.nome,
                'fim': timezone.localtime(referencia.fechamento_em).date(),
            } if referencia else None,
            'devs': linhas,
        })

    # ── Encaixe (RF5) ──

    def encaixe_simular(self, request):
        """Só calcula: nada é gravado até o painel chamar `cards/encaixar/`."""
        modo, dev, prop, sugestoes, devs = calcular_encaixe(request)

        def com_nome(item):
            if item is None:
                return None
            return {**item, 'nome': format_user_name(devs[item['dev']]),
                    'alternativas': [{**a, 'nome': format_user_name(devs[a['dev']])}
                                     for a in item.get('alternativas', [])]}

        return Response({
            'modo': modo, 'responsavel': dev, **prop,
            'sugestoes': {k: com_nome(v) for k, v in sugestoes.items()},
        })

    # ── Abas ──

    def _filtrada(self, request, qs):
        return tabela_de_cards.filtrar(qs, request.query_params)

    def backlog(self, request):
        """Cards sem responsável: prazo para o solicitante mais próximo, depois prioridade."""
        # O backlog é a fila de quem NÃO tem dono: um `responsavel` na consulta (o filtro do
        # calendário, repassado às abas) o esvaziaria.
        params = request.query_params.copy()
        params.pop('responsavel', None)
        qs = tabela_de_cards.filtrar(_abertos(request).filter(responsavel__isnull=True), params)
        cards = sorted(qs[:LIMITE], key=lambda c: (
            c.prazo_solicitante is None, c.prazo_solicitante or dt.date.max, _peso(c)))
        return Response([_item(c) for c in cards])

    def cards_dos_devs(self, request):
        """Cards com responsável: sem data prevista primeiro, depois o prazo mais próximo."""
        qs = self._filtrada(request, _abertos(request).filter(responsavel__isnull=False))
        itens = []
        for c in qs[:LIMITE * 2]:
            intervalo = capacidade.intervalo_do_card(c)
            itens.append((c, intervalo))
        itens.sort(key=lambda p: (p[1] is not None, p[1][1] if p[1] else dt.date.max))
        return Response([
            _item(c, sem_data_prevista=c.data_fim_prevista is None and (
                c.data_fim is None or c.status not in capacidade.EM_ANDAMENTO),
                prazo=i[1] if i else None)
            for c, i in itens[:LIMITE]])

    def terceira_sprint(self, request):
        """Cards não concluídos que já estão na 3ª sprint ou além: mais sprints primeiro."""
        qs = self._filtrada(request, _abertos(request).filter(responsavel__isnull=False))
        # O histórico guarda as sprints por onde o card já passou; a atual vem por cima.
        qs = qs.annotate(passadas=Count('historico_sprints__sprint', distinct=True))
        cards = [c for c in qs.filter(passadas__gte=2).order_by('-passadas')[:LIMITE]]
        return Response([_item(c, sprints=c.passadas + 1) for c in cards])

    def suporte(self, request):
        """Chamados abertos do Suporte, do mais novo para o mais antigo, como na tela de Suporte."""
        from apps.accounts.scoping import scope_chamados
        from apps.formularios.models import ChamadoSuporte, ChamadoSuporteStatus

        qs = scope_chamados(
            ChamadoSuporte.objects.select_related('tipo', 'item').filter(
                status__in=[ChamadoSuporteStatus.ABERTO, ChamadoSuporteStatus.EM_ANDAMENTO]),
            request.user)
        dev = (request.query_params.get('responsavel') or '').strip()
        if dev.isdigit():
            from django.contrib.auth import get_user_model
            pessoa = get_user_model().objects.filter(pk=dev).first()
            if pessoa:
                # O chamado guarda o responsável como TEXTO (o nome), não como id.
                nome = (pessoa.get_full_name() or pessoa.username).strip()
                qs = qs.filter(Q(responsavel__iexact=nome) | Q(responsavel__iexact=pessoa.username))
        return Response([{
            'id': c.pk, 'usuario_nome': c.usuario_nome, 'empresa': c.empresa,
            'tipo': c.tipo.nome, 'item': c.item.nome, 'status': c.status,
            'responsavel': c.responsavel or '', 'descricao': c.descricao[:200],
            'data_abertura': c.data_abertura,
        } for c in qs.order_by('-data_abertura')[:LIMITE]])


# ── Encaixe de card (RF5) ──

def _cards_por_dev(request):
    """Intervalo de cada card aberto, por dev (só quem executa o trabalho e está ativo)."""
    from django.contrib.auth import get_user_model

    from .encaixe import CardNoDev

    hoje = timezone.localdate()
    ids = ids_que_executam_o_trabalho()
    devs = {u.pk: u for u in get_user_model().objects.filter(pk__in=ids, is_active=True)}
    por_dev = {pk: [] for pk in devs}
    abertos = {pk: 0 for pk in devs}
    for card in _abertos(request).filter(responsavel_id__in=list(devs)):
        abertos[card.responsavel_id] += 1  # conta também o card sem data
        # O encaixe também enxerga o card atrasado em andamento ocupando o dev até hoje.
        intervalo = capacidade.intervalo_do_card(card, hoje)
        if intervalo:
            por_dev[card.responsavel_id].append(
                CardNoDev(card.pk, card.nome, intervalo[0], intervalo[1]))
    return devs, por_dev, abertos


def _dados_do_encaixe(request):
    """Lê e valida o que o painel manda: modo, dev, duração e início escolhido."""
    from rest_framework.exceptions import ValidationError

    from .encaixe import MODOS

    dados = request.data
    modo = dados.get('modo')
    if modo not in MODOS:
        raise ValidationError({'modo': 'Escolha como encaixar.'})
    try:
        dev = int(dados.get('responsavel'))
    except (TypeError, ValueError):
        raise ValidationError({'responsavel': 'Escolha o dev.'})
    inicio = None
    if dados.get('inicio'):
        try:
            inicio = dt.date.fromisoformat(str(dados['inicio'])[:10])
        except ValueError:
            raise ValidationError({'inicio': 'Data de início inválida.'})
    if modo == 'manual' and inicio is None:
        raise ValidationError({'inicio': 'Informe o dia de início.'})
    # A duração SAI DAS DATAS (o PRD não tem campo de esforço): do início — hoje, ou o dia
    # escolhido ao arrastar — até a data de fim que a pessoa pôs. `duracao` só vem pronta
    # quando o painel já a conhece (depois de arrastar o card, a duração se mantém).
    if dados.get('duracao'):
        try:
            duracao = max(1, int(dados['duracao']))
        except (TypeError, ValueError):
            raise ValidationError({'duracao': 'Duração inválida.'})
    else:
        try:
            fim = dt.date.fromisoformat(str(dados.get('data_fim'))[:10])
        except ValueError:
            raise ValidationError({'data_fim': 'Informe a data de fim.'})
        base = inicio or timezone.localdate()
        if fim < base:
            raise ValidationError({'data_fim': 'A data de fim não pode ser anterior ao início.'})
        from .encaixe import duracao_em_dias_uteis
        duracao = duracao_em_dias_uteis(base, fim)
    return modo, dev, duracao, inicio


def calcular_encaixe(request):
    """(proposta do dev escolhido, sugestões, cards do dev). Usado pela simulação e pela gravação."""
    from rest_framework.exceptions import ValidationError

    from . import encaixe

    modo, dev, duracao, inicio = _dados_do_encaixe(request)
    devs, por_dev, abertos = _cards_por_dev(request)
    if dev not in devs:
        raise ValidationError({'responsavel': 'Esse usuário não executa o trabalho.'})
    hoje = timezone.localdate()
    prop = encaixe.proposta_do_modo(por_dev[dev], modo, hoje, duracao, inicio)
    return modo, dev, prop, encaixe.sugestoes(por_dev, hoje, duracao, abertos), devs
