"""Transformação Digital: os dados de negócio que só o card da TD tem.

O card da TD É um `projects.Card` (mesma timeline, anexos, links, Solicitante...).
O que é só da TD mora em `Iniciativa`, um para um com ele, em vez de colunas
novas no `Card`: o PRD proíbe que outro projeto exiba ou exija esses campos
(RNF-02), e uma tabela à parte garante isso sem depender de `if` em cada tela.
"""
from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from .opcoes import (
    SISTEMAS_INICIAIS, BaseEstimativa, Confianca, DadosSensiveis, Esforco,
    MotivoInviabilizacao, Natureza, SituacaoItem, SituacaoPassagem, Unidade,
)


def _sistemas_iniciais():
    return list(SISTEMAS_INICIAIS)


def _nota(rotulo):
    return models.PositiveSmallIntegerField(
        null=True, blank=True, verbose_name=rotulo,
        validators=[MinValueValidator(1), MaxValueValidator(5)])


def _valor(rotulo):
    return models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True, verbose_name=rotulo,
        validators=[MinValueValidator(0)])


class ConfiguracaoTD(models.Model):
    """Linha única (pk=1). Também é a TRAVA do limite da descoberta: quem move um
    card a bloqueia antes de contar as vagas (ver `servicos.mover`)."""
    limite_descoberta = models.PositiveSmallIntegerField(
        default=5, validators=[MinValueValidator(1), MaxValueValidator(50)],
        verbose_name='Limite de cards em descoberta')
    sistemas = models.JSONField(default=_sistemas_iniciais, verbose_name='Lista de sistemas')
    # O Contato dos cards que vão para os devs (o Líder TD). É gente do Portal, e
    # não usuário daqui: por isso se escolhe uma vez, em vez de sair do Responsável.
    contato_id = models.CharField(max_length=64, blank=True, default='')
    contato_nome = models.CharField(max_length=200, blank=True, default='')
    contato_setor = models.CharField(max_length=200, blank=True, default='')

    class Meta:
        verbose_name = 'Configuração da TD'
        verbose_name_plural = 'Configuração da TD'

    @classmethod
    def carregar(cls, travar=False):
        cls.objects.get_or_create(pk=1)
        qs = cls.objects.select_for_update() if travar else cls.objects
        return qs.get(pk=1)


class Iniciativa(models.Model):
    card = models.OneToOneField(
        'projects.Card', on_delete=models.CASCADE, primary_key=True, related_name='iniciativa')
    etapa_desde = models.DateTimeField(default=timezone.now, verbose_name='Na etapa desde')

    # Resumo
    unidade = models.CharField(max_length=10, choices=Unidade.choices, blank=True, default='')
    dono_processo = models.CharField(max_length=150, blank=True, default='')
    pontos_focais = models.JSONField(default=list, blank=True)
    natureza = models.CharField(max_length=30, choices=Natureza.choices, blank=True, default='')
    como_e_hoje = models.TextField(blank=True, default='', verbose_name='Como é feito hoje')
    sistema_recebe = models.CharField(max_length=60, blank=True, default='')
    sistemas_envolvidos = models.JSONField(default=list, blank=True)
    dados_sensiveis = models.CharField(
        max_length=10, choices=DadosSensiveis.choices, blank=True, default='')
    responsavel_tecnico = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='iniciativas_como_tecnico')

    # Valor e prioridade
    tipos_retorno = models.JSONField(default=list, blank=True)
    horas_mes = _valor('Horas economizadas por mês (estimado)')
    custo_mes = _valor('Custo evitado (R$ por mês)')
    receita_ano = _valor('Receita estimada (R$ por ano)')
    volume = models.CharField(max_length=200, blank=True, default='')
    pessoas_impactadas = models.PositiveIntegerField(null=True, blank=True)
    base_estimativa = models.CharField(
        max_length=15, choices=BaseEstimativa.choices, blank=True, default='')
    horas_medidas = _valor('Horas medidas por mês (realizado)')
    nota_valor = _nota('Valor')
    nota_urgencia = _nota('Urgência')
    nota_risco = _nota('Redução de risco')
    esforco = models.CharField(max_length=2, choices=Esforco.choices, blank=True, default='')
    confianca = models.CharField(max_length=3, choices=Confianca.choices, blank=True, default='')
    # A prioridade atual veio da sugestão (RF-19)? Enquanto for, ela acompanha as
    # notas; escolhida à mão, não muda mais sozinha.
    prioridade_automatica = models.BooleanField(default=False)

    # Descoberta
    versao_ddo = models.CharField(max_length=60, blank=True, default='')
    link_ddo = models.URLField(max_length=500, blank=True, default='')
    link_prd = models.URLField(max_length=500, blank=True, default='')
    proximo_passo = models.TextField(blank=True, default='')
    proximo_passo_em = models.DateField(null=True, blank=True)
    riscos = models.TextField(blank=True, default='')
    fora_escopo = models.TextField(blank=True, default='')

    # Entrega
    projeto_destino = models.ForeignKey(
        'projects.Project', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='iniciativas_destinadas', verbose_name='Projeto sugerido')
    aceite_dono = models.BooleanField(default=False)
    data_implantacao = models.DateField(null=True, blank=True)

    # Bloqueio (RF-22): marcação, e não coluna.
    bloqueado = models.BooleanField(default=False, db_index=True)
    bloqueio_motivo = models.TextField(blank=True, default='')
    bloqueio_de_quem = models.CharField(max_length=150, blank=True, default='')
    bloqueio_desde = models.DateField(null=True, blank=True)

    motivo_inviabilizacao = models.CharField(
        max_length=20, choices=MotivoInviabilizacao.choices, blank=True, default='')
    observacao_inviabilizacao = models.TextField(blank=True, default='')

    class Meta:
        verbose_name = 'Iniciativa da TD'
        verbose_name_plural = 'Iniciativas da TD'
        constraints = [
            models.CheckConstraint(
                condition=models.Q(bloqueado=False) | (
                    ~models.Q(bloqueio_motivo='') & ~models.Q(bloqueio_de_quem='')
                    & models.Q(bloqueio_desde__isnull=False)),
                name='td_bloqueio_completo'),
        ]

    def __str__(self):
        return f'Iniciativa do card {self.card_id}'


class Pendencia(models.Model):
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='pendencias')
    numero = models.PositiveSmallIntegerField()
    descricao = models.TextField()
    de_quem = models.CharField(max_length=150)
    aberta_em = models.DateField(default=timezone.localdate)
    bloqueia = models.BooleanField(default=False)
    resolvida_em = models.DateTimeField(null=True, blank=True)
    resolvida_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='+')

    class Meta:
        ordering = ['numero']
        constraints = [
            models.UniqueConstraint(
                fields=['iniciativa', 'numero'], name='td_pendencia_numero_unico'),
        ]

    @property
    def codigo(self):
        return f'P-{self.numero:02d}'


class ItemChecklist(models.Model):
    """Item do checklist de prontidão, configurável pelo Líder TD (RF-12).

    Tirar um item é desativá-lo: apagar levaria junto a resposta e a justificativa
    já registradas nos cards.
    """
    ordem = models.PositiveSmallIntegerField(default=0)
    texto = models.CharField(max_length=250)
    ativo = models.BooleanField(default=True)

    class Meta:
        ordering = ['ordem', 'id']


class RespostaChecklist(models.Model):
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='respostas')
    item = models.ForeignKey(ItemChecklist, on_delete=models.CASCADE, related_name='respostas')
    situacao = models.CharField(
        max_length=15, choices=SituacaoItem.choices, default=SituacaoItem.NAO)
    justificativa = models.TextField(blank=True, default='')

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['iniciativa', 'item'], name='td_uma_resposta_por_item'),
            models.CheckConstraint(
                condition=~models.Q(situacao='desconsiderado') | ~models.Q(justificativa=''),
                name='td_desconsiderado_com_justificativa'),
        ]


class VinculoCard(models.Model):
    """Card dos devs que nasceu de (ou atende) uma iniciativa. A fonte dos dados
    de negócio continua sendo o card da TD: vincula, não copia."""
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='vinculos')
    card = models.ForeignKey(
        'projects.Card', on_delete=models.CASCADE, related_name='vinculos_td')
    criado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='+')
    criado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['criado_em', 'id']
        constraints = [
            models.UniqueConstraint(fields=['iniciativa', 'card'], name='td_vinculo_unico'),
        ]


class Passagem(models.Model):
    """Cada vez que a iniciativa foi entregue à Tecnologia, e a resposta.

    `card` é a demanda na fila de Aprovações; aceita, ela mesma vira o primeiro card
    dos devs. As passagens antigas ficam: é o histórico de devoluções.
    """
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='passagens')
    card = models.OneToOneField(
        'projects.Card', on_delete=models.SET_NULL, null=True, related_name='passagem_td')
    direto = models.BooleanField(default=False, verbose_name='Enviada direto da triagem')
    situacao = models.CharField(
        max_length=12, choices=SituacaoPassagem.choices, default=SituacaoPassagem.AGUARDANDO)
    motivo = models.TextField(blank=True, default='')
    criada_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='+')
    criada_em = models.DateTimeField(auto_now_add=True)
    decidida_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='+')
    decidida_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(
                fields=['iniciativa'], condition=models.Q(situacao='aguardando'),
                name='td_uma_demanda_aguardando'),
        ]


class EtapaPercorrida(models.Model):
    """Cada permanência do card numa etapa (RF-08): é de onde saem os tempos da Visão
    geral. A timeline conta a mesma história em texto, que não dá para somar.

    INVARIANTE: a linha aberta (`ate` vazio) é a etapa atual. Quem grava é só
    `servicos.entrar_na_etapa`. Card migrado começa na etapa em que estava: o que
    veio antes usava outras colunas e não tem como ser medido.
    """
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='percurso')
    etapa = models.CharField(max_length=20)
    desde = models.DateTimeField()
    ate = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['desde', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['iniciativa'], condition=models.Q(ate__isnull=True),
                name='td_uma_etapa_aberta'),
        ]


class Lembrete(models.Model):
    """Lembrete já enviado (RF-47). A `chave` diz qual foi e de quando é o fato: a
    tarefa roda todo dia e cada situação avisa uma vez só."""
    iniciativa = models.ForeignKey(
        Iniciativa, on_delete=models.CASCADE, related_name='lembretes')
    chave = models.CharField(max_length=60)
    enviado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['iniciativa', 'chave'], name='td_lembrete_uma_vez'),
        ]
