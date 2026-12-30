"""As 11 etapas do funil da Transformação Digital, mais a saída (PRD da TD).

Só constantes, sem importar modelo nenhum: `apps.projects` lê os rótulos daqui
(timeline, log e notificações), e um import de modelo criaria ciclo.

AS KEYS TÊM PREFIXO `td_` DE PROPÓSITO. `Card.status` é uma string comparada crua
em métricas, relatórios e no gatilho de feedback: uma etapa da TD chamada
`em_desenvolvimento` entraria nas contas dos devs sem ninguém pedir. E cabem em
20 caracteres, que é o tamanho da coluna. `inviabilizado` é a exceção: é a etapa
global, porque quer dizer a mesma coisa nos dois lados.
"""
from collections import namedtuple

FLUXO_TD = 'transformacao_digital'

ENTRADA = 'td_entrada'
TRIAGEM = 'td_triagem'
FILA = 'td_fila'
DESCOBERTA = 'td_descoberta'
VALIDACAO = 'td_validacao'
ESPECIFICACAO = 'td_especificacao'
PASSAGEM = 'td_passagem'
DESENVOLVIMENTO = 'td_desenvolvimento'
HOMOLOGACAO = 'td_homologacao'
IMPLANTADO = 'td_implantado'
VALOR = 'td_valor_confirmado'
INVIABILIZADO = 'inviabilizado'

Etapa = namedtuple('Etapa', 'key nome curto fase aprova descricao')

ETAPAS = (
    Etapa(ENTRADA, 'Entrada', 'Entrada', 'Entrada', 'Líder TD', 'Pedido registrado.'),
    Etapa(TRIAGEM, 'Triagem', 'Triagem', 'Entrada', 'Líder TD', 'Qualificação e nota.'),
    Etapa(FILA, 'Fila priorizada', 'Fila', 'Entrada', 'Líder TD',
          'Espera uma vaga na descoberta, em ordem de pontuação.'),
    Etapa(DESCOBERTA, 'Em Descoberta', 'Descoberta', 'Descoberta', 'Líder TD',
          'Coleta, fluxo atual e regras.'),
    Etapa(VALIDACAO, 'Em Validação', 'Validação', 'Descoberta', 'Dono do processo',
          'Decisões com o solicitante.'),
    Etapa(ESPECIFICACAO, 'Em Especificação', 'Especificação', 'Descoberta',
          'Dono do processo e Supervisor de Tecnologia', 'PRD e casos de teste.'),
    Etapa(PASSAGEM, 'Passagem para Dev', 'Passagem', 'Entrega', 'Supervisor de Tecnologia',
          'Esperando o primeiro card dos devs começar.'),
    Etapa(DESENVOLVIMENTO, 'Em Desenvolvimento', 'Em dev', 'Entrega', 'Automático',
          'Espelho do trabalho dos devs.'),
    Etapa(HOMOLOGACAO, 'Homologação', 'Homologação', 'Entrega', 'Dono do processo',
          'Teste com os casos reais.'),
    Etapa(IMPLANTADO, 'Implantado', 'Implantado', 'Valor', 'Líder TD com o dono do processo',
          'Em uso real, esperando a medição do ganho.'),
    Etapa(VALOR, 'Valor confirmado', 'Valor', 'Valor', 'Etapa final',
          'Ganho medido e registrado.'),
    Etapa(INVIABILIZADO, 'Inviabilizado', 'Inviabilizado', 'Saída', 'Líder TD',
          'Encerrado com motivo registrado.'),
)

# As quatro cores aparecem lado a lado na Visão geral: foram conferidas para serem
# distinguíveis por quem não diferencia todas as cores, nos temas claro e escuro.
FASES = (
    ('Entrada', '#c27c0e'), ('Descoberta', '#8a4fbf'),
    ('Entrega', '#0891b2'), ('Valor', '#4d8f1f'), ('Saída', '#9a96a8'),
)

ROTULOS = {e.key: e.nome for e in ETAPAS}
#: O funil em ordem, sem a saída: a posição aqui é o que diz se um movimento avança.
FUNIL = tuple(e.key for e in ETAPAS if e.key != INVIABILIZADO)
#: Fora do funil ativo: não entram em Bloqueios nem aceitam bloqueio novo.
ENCERRADAS = (VALOR, INVIABILIZADO)


def com_rotulos_da_td(rotulos):
    """`rotulos` (status -> texto) mais os das etapas da TD, sem trocar os existentes."""
    return {**ROTULOS, **rotulos}
