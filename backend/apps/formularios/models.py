from django.conf import settings
from django.db import models
from apps.accounts.models import CompartilhamentoSetorBase


class SuporteTipo(models.Model):
    nome = models.CharField(max_length=200)
    ativo = models.BooleanField(default=True)

    class Meta:
        ordering = ['nome']
        verbose_name = 'Tipo de suporte'
        verbose_name_plural = 'Tipos de suporte'

    def __str__(self):
        return self.nome


class SuporteItem(models.Model):
    tipo = models.ForeignKey(
        SuporteTipo,
        on_delete=models.CASCADE,
        related_name='itens',
    )
    nome = models.CharField(max_length=200)
    ativo = models.BooleanField(default=True)

    class Meta:
        ordering = ['tipo_id', 'nome']
        verbose_name = 'Item de suporte'
        verbose_name_plural = 'Itens de suporte'

    def __str__(self):
        return f'{self.tipo.nome} · {self.nome}'


class SuporteMotivo(models.Model):
    nome = models.CharField(max_length=200)
    ativo = models.BooleanField(default=True)

    class Meta:
        ordering = ['nome']
        verbose_name = 'Motivo de suporte'
        verbose_name_plural = 'Motivos de suporte'

    def __str__(self):
        return self.nome


class ChamadoSuporteStatus(models.TextChoices):
    ABERTO = 'Aberto', 'Aberto'
    EM_ANDAMENTO = 'Em andamento', 'Em andamento'
    RESOLVIDO = 'Resolvido', 'Resolvido'
    CANCELADO = 'Cancelado', 'Cancelado'


class ChamadoSuporte(models.Model):
    usuario_nome = models.CharField(max_length=200)
    usuario_email = models.EmailField()
    usuario_setor = models.CharField(max_length=200, blank=True)
    empresa = models.CharField(max_length=200, blank=True)
    descricao = models.TextField()
    tipo = models.ForeignKey(SuporteTipo, on_delete=models.PROTECT, related_name='chamados')
    item = models.ForeignKey(SuporteItem, on_delete=models.PROTECT, related_name='chamados')
    motivo = models.ForeignKey(SuporteMotivo, on_delete=models.PROTECT, related_name='chamados')
    anexo_url = models.URLField(blank=True, null=True)
    status = models.CharField(
        max_length=20,
        choices=ChamadoSuporteStatus.choices,
        default=ChamadoSuporteStatus.ABERTO,
    )
    usuario_notificado = models.BooleanField(default=False)
    responsavel = models.CharField(max_length=200, blank=True, null=True)
    responsavel_solucao = models.CharField(max_length=200, blank=True, null=True)
    descricao_resolucao = models.TextField(blank=True, null=True)
    # Segmentação por setor (Fase 2 best-effort): derivado por e-mail no create.
    # NB: `usuario_setor` (acima) é outra coisa — texto livre preenchido pelo
    # solicitante e exibido na tela de Suporte. Este aqui é o vínculo com o
    # catálogo, usado pelo escopo.
    setor = models.ForeignKey(
        'accounts.SetorCatalogo', on_delete=models.SET_NULL, null=True, blank=True,
        db_index=True, related_name='chamados', verbose_name='Setor')
    setores_compartilhados = models.ManyToManyField(
        'accounts.SetorCatalogo', blank=True, related_name='chamados_compartilhados',
        through='formularios.ChamadoCompartilhamento',
        verbose_name='Setores com acesso compartilhado')
    data_abertura = models.DateTimeField(auto_now_add=True)
    data_atualizacao = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-data_abertura']
        verbose_name = 'Chamado de suporte'
        verbose_name_plural = 'Chamados de suporte'
        # Índices pra acelerar filtros do por_usuario (que faz iexact em
        # usuario_email + filter por tipo_id/status). count() + slice eram
        # lentos sem isso.
        indexes = [
            models.Index(fields=['usuario_email'], name='suporte_email_idx'),
            models.Index(fields=['tipo', 'status'], name='suporte_tipo_status_idx'),
            models.Index(fields=['-data_abertura'], name='suporte_aberta_desc_idx'),
        ]

    def __str__(self):
        return f'#{self.pk} {self.usuario_email}'


def caminho_resolucao_suporte(instance, filename):
    """Nome aleatório para o anexo de resolução, preservando só a extensão.

    Mesmo motivo do anexo de card: o arquivo é servido por `/media/` sem
    header, então o nome é a única barreira contra alguém adivinhar a URL."""
    import uuid
    from pathlib import Path

    extensao = Path(filename).suffix.lower()[:12]
    return f'suporte_resolucao/{uuid.uuid4().hex}{extensao}'


class ChamadoSuporteResolucao(models.Model):
    """Anexos de RESOLUÇÃO de um chamado: link + arquivo, adicionados ao concluir.

    Guardado localmente por `chamado_id` (como a timeline) — funciona mesmo quando
    o chamado vive no portal externo (a tabela `ChamadoSuporte` local fica vazia
    nesse modo). Um registro por chamado; a conclusão faz upsert.
    """

    chamado_id = models.PositiveIntegerField(unique=True, db_index=True)
    link = models.URLField(blank=True, null=True)
    arquivo = models.FileField(upload_to=caminho_resolucao_suporte, blank=True, null=True)
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='chamado_suporte_resolucoes',
        null=True,
        blank=True,
    )
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Resolução de chamado de suporte'
        verbose_name_plural = 'Resoluções de chamados de suporte'

    def __str__(self):
        return f'Resolução do chamado #{self.chamado_id}'


class ChamadoSuporteTimelineTipo(models.TextChoices):
    CRIADO = 'criado', 'Ticket criado'
    ETAPA_ALTERADA = 'etapa_alterada', 'Etapa alterada'
    RESPONSAVEL_ALTERADO = 'responsavel_alterado', 'Responsável alterado'
    NOTIFICACAO = 'notificacao', 'Notificação ao solicitante'
    PENDENCIA = 'pendencia', 'Pendência no quadro'
    COMENTARIO = 'comentario', 'Comentário'


class ChamadoSuporteTimeline(models.Model):
    """Observações/comentários da timeline do chamado (armazenados no BWA; id alinhado ao chamado na API)."""

    chamado_id = models.PositiveIntegerField(db_index=True)
    tipo_evento = models.CharField(
        max_length=30,
        choices=ChamadoSuporteTimelineTipo.choices,
        default=ChamadoSuporteTimelineTipo.COMENTARIO,
    )
    descricao = models.TextField()

    # A CHAVE da etapa de destino, quando o evento é `etapa_alterada`.
    #
    # EXISTE PARA O RELATÓRIO NÃO PRECISAR LER A `descricao`. Aquele texto é
    # montado pelo FRONTEND (`lib/suporteTimelineLog.ts`) com o RÓTULO de
    # exibição de `STAGES` (`pages/Support.tsx`):
    #
    #     Etapa do quadro: "Em desenvolvimento" → "Concluído".
    #
    # Contar "quantos chamados foram concluídos no mês" a partir dali faria um
    # relatório do backend depender de um texto de interface: renomear a etapa
    # na tela derrubaria o número em silêncio, e eventos antigos e novos
    # passariam a discordar entre si. É a dívida de "acoplamento por nome
    # literal" que este projeto já paga em outros lugares.
    #
    # Guardando a chave, o parsing acontece UMA VEZ — na migração que preencheu
    # o histórico — em vez de a cada consulta, para sempre. A chave é estável
    # por contrato; o rótulo é livre para mudar.
    #
    # Vazio em eventos que não são troca de etapa, e nos registros anteriores à
    # migração cujo rótulo não pôde ser mapeado (ver a migração: foram zero).
    etapa_destino = models.CharField(
        max_length=30,
        blank=True,
        default='',
        db_index=True,
        verbose_name='Chave da etapa de destino',
    )

    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='chamado_suporte_timeline_entries',
        null=True,
        blank=True,
    )
    data = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-data']
        verbose_name = 'Timeline do chamado de suporte'
        verbose_name_plural = 'Timeline dos chamados de suporte'

    def __str__(self):
        return f'Chamado #{self.chamado_id} · {self.get_tipo_evento_display()} ({self.data})'


class ChamadoCompartilhamento(CompartilhamentoSetorBase):
    """Chamado de suporte encaminhado a outro setor."""
    chamado = models.ForeignKey(
        ChamadoSuporte, on_delete=models.CASCADE, related_name='compartilhamentos')

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=['chamado', 'setor'], name='uniq_compartilhamento_chamado_setor')]
        indexes = [models.Index(fields=['setor', 'nivel'], name='idx_compart_chamado_setor')]
        verbose_name = 'Compartilhamento de chamado'
        verbose_name_plural = 'Compartilhamentos de chamado'


class PortalSnapshot(models.Model):
    """Última lista que o Portal BWA devolveu COM SUCESSO (setores, colaboradores).

    Existe para uma coisa só: o formulário de card exige Solicitante e Contato, e
    essas listas moram no Portal. Se o Portal cair, sem esta cópia ninguém criaria
    card até ele voltar. Aqui fica a última lista boa, para o formulário seguir
    funcionando (com aviso da data) em vez de travar.

    É BANCO, e não cache do Django, de propósito: o projeto não configura
    `CACHES`, então o cache é a memória de cada processo — some a cada reinício e
    não é compartilhado com o Celery. Uma cópia de segurança que some quando o
    sistema reinicia no meio de uma queda do Portal não serve para nada.

    Uma linha por lista (`chave`), regravada a cada atualização bem-sucedida:
    cerca de uma escrita por hora, e só leitura quando o Portal falha.
    """
    chave = models.CharField(max_length=40, unique=True, verbose_name='Lista')
    payload = models.JSONField(default=list, verbose_name='Conteúdo')
    atualizado_em = models.DateTimeField(verbose_name='Atualizado em')

    class Meta:
        verbose_name = 'Cópia de lista do Portal'
        verbose_name_plural = 'Cópias de listas do Portal'

    def __str__(self):
        return f'{self.chave} ({self.atualizado_em:%d/%m/%Y %H:%M})'
