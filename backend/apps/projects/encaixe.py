"""Encaixe de card (PRD RF5): a conta, sem HTTP e sem gravar nada.

O painel mostra o resultado ANTES de confirmar, então a mesma função serve à
simulação e à gravação — o servidor refaz a conta ao confirmar, em vez de
acreditar no que o navegador mostrou.

Três jeitos de encaixar (o modo só decide a data de início e se alguém é empurrado):
- agora: começa hoje e empurra os cards do dev;
- paralelo: começa hoje, numa linha nova, sem empurrar ninguém;
- fila: começa quando o dev ficar livre.
Arrastar no calendário vira um início escolhido (`manual`), com o mesmo empurrão.

Regra do empurrão. Card que ainda não começou (início a partir do novo início)
anda inteiro, início e fim. Card já em curso (começou antes e termina depois)
mantém o início e só tem o fim adiado: o trabalho dele é interrompido, não
recomeçado. Nos dois casos o deslocamento é a duração do card encaixado, em dias
úteis. Card que já terminou antes do novo início não é tocado.
"""
import datetime as dt
from dataclasses import dataclass

from .feriados import e_dia_util, feriados_entre

MODOS = ('agora', 'paralelo', 'fila', 'manual')


@dataclass
class CardNoDev:
    id: int
    nome: str
    inicio: dt.date
    fim: dt.date


def _uteis_a_partir_de(dia: dt.date, quantos: int) -> list[dt.date]:
    """`quantos` dias úteis a partir de `dia`, inclusive."""
    # A folga cobre fim de semana e feriados em sequência.
    feriados = feriados_entre(dia, dia + dt.timedelta(days=quantos * 2 + 40))
    achados, atual = [], dia
    while len(achados) < quantos:
        if e_dia_util(atual, feriados):
            achados.append(atual)
        atual += dt.timedelta(days=1)
    return achados


def primeiro_util(dia: dt.date) -> dt.date:
    return _uteis_a_partir_de(dia, 1)[0]


def deslocar(dia: dt.date, dias_uteis: int) -> dt.date:
    """O dia útil que fica `dias_uteis` depois de `dia` (que vira o primeiro útil, se não for)."""
    return _uteis_a_partir_de(dia, dias_uteis + 1)[-1]


def duracao_em_dias_uteis(inicio: dt.date, fim: dt.date) -> int:
    """Dias úteis de `inicio` a `fim`, inclusive. No mínimo 1: todo card ocupa um dia."""
    if fim < inicio:
        return 1
    feriados = feriados_entre(inicio, fim)
    total, dia = 0, inicio
    while dia <= fim:
        if e_dia_util(dia, feriados):
            total += 1
        dia += dt.timedelta(days=1)
    return max(1, total)


def livre_a_partir_de(cards: list[CardNoDev], hoje: dt.date) -> dt.date:
    """O primeiro dia útil em que o dev pode começar algo na fila."""
    fins = [c.fim for c in cards if c.fim >= hoje]
    return primeiro_util(max(fins) + dt.timedelta(days=1)) if fins else primeiro_util(hoje)


def proposta(cards: list[CardNoDev], inicio: dt.date, duracao: int, empurrar: bool) -> dict:
    """O que acontece se um card de `duracao` dias úteis começar em `inicio`."""
    inicio = primeiro_util(inicio)
    fim = deslocar(inicio, duracao - 1)
    empurrados = []
    if empurrar:
        for c in sorted(cards, key=lambda c: (c.inicio, c.id)):
            if c.fim < inicio:
                continue
            if c.inicio >= inicio:
                novo_inicio, novo_fim = deslocar(c.inicio, duracao), deslocar(c.fim, duracao)
            else:
                novo_inicio, novo_fim = c.inicio, deslocar(c.fim, duracao)
            empurrados.append({
                'id': c.id, 'nome': c.nome,
                'inicio_antes': c.inicio, 'fim_antes': c.fim,
                'inicio_depois': novo_inicio, 'fim_depois': novo_fim,
                'dias_de_atraso': duracao,
            })
    fins = [c.fim for c in cards if c.id not in {e['id'] for e in empurrados}]
    fins += [e['fim_depois'] for e in empurrados] + [fim]
    return {'inicio': inicio, 'fim': fim, 'duracao': duracao,
            'empurrados': empurrados, 'livre_em': max(fins)}


def proposta_do_modo(cards, modo: str, hoje: dt.date, duracao: int, inicio_manual=None) -> dict:
    # "Agora" e "em paralelo" podem começar num dia escolhido ao soltar o card na grade do
    # calendário (dia x modo); sem dia, começam hoje. Dia no passado vale como hoje.
    if modo in ('agora', 'paralelo'):
        inicio = max(inicio_manual, hoje) if inicio_manual else hoje
        return proposta(cards, inicio, duracao, modo == 'agora')
    if modo == 'fila':
        return proposta(cards, livre_a_partir_de(cards, hoje), duracao, False)
    if modo == 'manual' and inicio_manual:
        return proposta(cards, inicio_manual, duracao, True)
    raise ValueError(f'Modo de encaixe inválido: {modo!r}')


def sugestoes(devs: dict[int, list[CardNoDev]], hoje: dt.date, duracao: int,
              abertos: dict[int, int] | None = None) -> dict:
    """Quem pega o card: o que entrega mais cedo na fila e o que menos atrapalha agora.

    `devs` é {id do dev: cards COM data}. `abertos` é {id do dev: TODOS os cards abertos}, com ou
    sem data; sem ele vale só o que está em `devs`.

    O EMPATE é o caso comum, e não o raro: todo dev que não tem card datado à frente "entrega"
    no mesmo dia, e desempatar pelo id sempre sugeria o mesmo dev, mesmo havendo outro com a
    agenda mais vazia. A ordem é: o critério da sugestão; depois menos cards VENCIDOS (quem está
    em atraso não está livre, como a coluna "Livre em" já diz); depois menos cards abertos no
    total, datados ou não; por último o id, só para a resposta ser estável.
    """
    if not devs:
        return {'fica_livre_mais_cedo': None, 'menor_impacto': None}
    abertos = abertos or {}
    vencidos = {d: sum(1 for c in cards if c.fim < hoje) for d, cards in devs.items()}
    total = {d: max(abertos.get(d, 0), len(cards)) for d, cards in devs.items()}
    fila, impacto = {}, {}
    for dev, cards in devs.items():
        fila[dev] = proposta(cards, livre_a_partir_de(cards, hoje), duracao, False)['fim']
        agora = proposta(cards, hoje, duracao, True)
        impacto[dev] = (len(agora['empurrados']), sum(e['dias_de_atraso'] for e in agora['empurrados']))

    def carga(d):
        return {'atrasados': vencidos[d], 'abertos': total[d]}

    por_fila = sorted(devs, key=lambda d: (fila[d], vencidos[d], total[d], d))
    por_impacto = sorted(devs, key=lambda d: (impacto[d], vencidos[d], total[d], d))
    mais_cedo, menor = por_fila[0], por_impacto[0]
    return {
        'fica_livre_mais_cedo': {
            'dev': mais_cedo, 'entrega': fila[mais_cedo], **carga(mais_cedo),
            'alternativas': [{'dev': d, 'entrega': fila[d], **carga(d)} for d in por_fila[1:3]],
        },
        'menor_impacto': {
            'dev': menor, 'empurrados': impacto[menor][0], 'dias_de_atraso': impacto[menor][1],
            **carga(menor),
            'alternativas': [{'dev': d, 'empurrados': impacto[d][0], 'dias_de_atraso': impacto[d][1],
                              **carga(d)} for d in por_impacto[1:3]],
        },
    }
