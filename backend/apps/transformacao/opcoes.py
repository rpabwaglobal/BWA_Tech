"""Listas fechadas dos campos da TD e os dez itens iniciais do checklist (RF-12)."""
from decimal import Decimal

from django.db import models


class Unidade(models.TextChoices):
    RECIFE = 'recife', 'Recife'
    NATAL = 'natal', 'Natal'
    OUTRA = 'outra', 'Outra'


class Natureza(models.TextChoices):
    AUTOMACAO = 'automacao_rotina', 'Automação de rotina'
    SISTEMA_NOVO = 'sistema_novo', 'Sistema novo'
    MELHORIA = 'melhoria_sistema', 'Melhoria de sistema existente'
    INTEGRACAO = 'integracao', 'Integração'
    PAINEL = 'painel_bi', 'Painel ou BI'
    IA = 'ia', 'IA'
    SUBSTITUICAO = 'substituicao_terceiro', 'Substituição de ferramenta de terceiro'


class DadosSensiveis(models.TextChoices):
    NAO = 'nao', 'Não'
    FISCAL = 'fiscal', 'Sim, fiscal'
    SALARIAL = 'salarial', 'Sim, salarial'
    PESSOAL = 'pessoal', 'Sim, pessoal'


class TipoRetorno(models.TextChoices):
    HORAS = 'economia_horas', 'Economia de horas'
    CUSTO = 'custo_evitado', 'Custo evitado'
    RECEITA = 'receita_nova', 'Receita nova'
    ERRO = 'reducao_erro', 'Redução de erro ou multa'
    LGPD = 'conformidade_lgpd', 'Conformidade e LGPD'
    EXPERIENCIA = 'experiencia_cliente', 'Experiência do cliente'
    RETENCAO = 'retencao', 'Retenção'


class BaseEstimativa(models.TextChoices):
    INFORMADO = 'informado', 'Informado pelo setor'
    CRONOMETRADO = 'cronometrado', 'Cronometrado'
    MEDIDO = 'medido', 'Medido no sistema'


class Esforco(models.TextChoices):
    P = 'P', 'P'
    M = 'M', 'M'
    G = 'G', 'G'
    GG = 'GG', 'GG'


class Confianca(models.TextChoices):
    """Texto, e não número, para a tela e o banco compararem o mesmo valor exato."""
    INFORMADO = '0.5', '0,5 · informado'
    PARTE = '0.8', '0,8 · parte medida'
    MEDIDO = '1.0', '1,0 · medido'


class MotivoInviabilizacao(models.TextChoices):
    SEM_RETORNO = 'sem_retorno', 'Sem retorno suficiente'
    SEM_DONO = 'sem_dono', 'Sem dono do processo'
    SUBSTITUIDO = 'substituido', 'Substituído por outra solução'
    TERCEIRO = 'depende_terceiro', 'Depende de terceiro'


class SituacaoItem(models.TextChoices):
    NAO = 'nao', 'Não'
    PARCIAL = 'parcial', 'Parcial'
    FEITO = 'feito', 'Feito'
    DESCONSIDERADO = 'desconsiderado', 'Desconsiderado'


PESO_ESFORCO = {'P': Decimal(1), 'M': Decimal(2), 'G': Decimal(3), 'GG': Decimal(5)}

SISTEMAS_INICIAIS = [
    'Portal BWA', 'Easy Fiscal', 'Inteligência', 'Conecta CX', 'N Send', 'n8n', 'Supabase',
    'SCI', 'Domínio', 'Acessórias', 'Integra Contador', 'SIEG', 'Sittax', 'WhatsApp',
    'Omie', 'Bitrix',
]

CHECKLIST_INICIAL = [
    'Demandante, dono do processo e responsável técnico definidos',
    'Problema, objetivo e não objetivos confirmados pelo demandante',
    'Escopo da primeira entrega fechado',
    'AS-IS observado em caso real, com quem executa',
    'Entradas e saídas mapeadas, com origem, formato e destino',
    'Regras de negócio validadas pelo operacional, sem pendência bloqueante',
    'Exceções com comportamento esperado decidido',
    'Linha de base medida, com volume e tempo',
    'Realidade técnica confirmada: sistema de destino, forma de acesso testada e '
    'governança de dados',
    'Casos reais com resultado esperado para a homologação',
]


class SituacaoPassagem(models.TextChoices):
    AGUARDANDO = 'aguardando', 'Aguardando a Tecnologia'
    ACEITA = 'aceita', 'Aceita'
    DEVOLVIDA = 'devolvida', 'Devolvida'
    RECOLHIDA = 'recolhida', 'Recolhida pela TD'
