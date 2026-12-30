"""Entrada e saída da API da TD."""
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers

from apps.formularios import portal_catalogo as pc
from apps.projects.models import (
    AREAS_ATUAIS, CARD_STATUS_FECHADOS, PRIORIDADES_ATUAIS, TIPOS_ATUAIS, Project,
)

from . import regras
from .etapas import INVIABILIZADO, ROTULOS
from .models import Iniciativa, Pendencia
from .opcoes import TipoRetorno

User = get_user_model()

CAMPOS_DO_CARD = ('nome', 'descricao', 'responsavel', 'solicitante_id', 'contato_id',
                  'prioridade', 'area', 'tipo', 'prazo_solicitante', 'links')

CAMPOS_DA_INICIATIVA = (
    'unidade', 'dono_processo', 'pontos_focais', 'natureza', 'como_e_hoje', 'sistema_recebe',
    'sistemas_envolvidos', 'dados_sensiveis', 'responsavel_tecnico', 'tipos_retorno',
    'horas_mes', 'custo_mes', 'receita_ano', 'volume', 'pessoas_impactadas', 'base_estimativa',
    'horas_medidas', 'nota_valor', 'nota_urgencia', 'nota_risco', 'esforco', 'confianca',
    'versao_ddo', 'link_ddo', 'link_prd', 'proximo_passo', 'proximo_passo_em', 'riscos',
    'fora_escopo', 'projeto_destino', 'aceite_dono', 'data_implantacao')


def nome_do_usuario(u):
    return (u.get_full_name() or u.username) if u else ''


def _lista_de_textos(valor, rotulo):
    if not isinstance(valor, list) or not all(isinstance(v, str) for v in valor):
        raise serializers.ValidationError(f'{rotulo} deve ser uma lista de textos.')
    # Sem repetição e sem vazio, na ordem em que vieram.
    return list(dict.fromkeys(v.strip()[:150] for v in valor if v.strip()))


LINK_INVALIDO = 'Informe um endereço completo, começando por http:// ou https://.'


class LinkSerializer(serializers.Serializer):
    # Só http e https: o endereço vira um `href` na tela de quem abrir o card.
    url = serializers.URLField(max_length=500)
    label = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')

    def validate_url(self, v):
        if not v.lower().startswith(('http://', 'https://')):
            raise serializers.ValidationError(LINK_INVALIDO)
        return v


class EntradaSerializer(serializers.ModelSerializer):
    """Valida os campos do card e os da iniciativa num corpo só.

    `separar()` devolve os dois dicionários prontos para gravar; quem grava é
    `servicos`, por isso não há `create`/`update` aqui.
    """
    nome = serializers.CharField(max_length=200, required=False)
    descricao = serializers.CharField(required=False, allow_blank=True)
    responsavel = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True), required=False, allow_null=True)
    responsavel_tecnico = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True), required=False, allow_null=True)
    solicitante_id = serializers.CharField(required=False, allow_blank=True)
    contato_id = serializers.CharField(required=False, allow_blank=True)
    prioridade = serializers.ChoiceField(
        choices=[(p.value, p.label) for p in PRIORIDADES_ATUAIS], required=False, allow_blank=True)
    area = serializers.ChoiceField(
        choices=[(a.value, a.label) for a in AREAS_ATUAIS], required=False, allow_blank=True)
    tipo = serializers.ChoiceField(
        choices=[(t.value, t.label) for t in TIPOS_ATUAIS], required=False, allow_blank=True)
    prazo_solicitante = serializers.DateField(required=False, allow_null=True)
    links = serializers.JSONField(required=False)
    projeto_destino = serializers.PrimaryKeyRelatedField(
        queryset=Project.objects.filter(is_system=False), required=False, allow_null=True)

    class Meta:
        model = Iniciativa
        fields = [*CAMPOS_DO_CARD, *CAMPOS_DA_INICIATIVA]

    def validate_links(self, v):
        s = LinkSerializer(data=v, many=True)
        if not s.is_valid():
            # Um texto só: a tela mostra o erro embaixo da lista, não link a link.
            raise serializers.ValidationError(LINK_INVALIDO)
        return [dict(x) for x in s.validated_data]

    def validate_pontos_focais(self, v):
        return _lista_de_textos(v, 'Pontos focais')

    def validate_tipos_retorno(self, v):
        v = _lista_de_textos(v, 'Tipo de retorno')
        if set(v) - set(TipoRetorno.values):
            raise serializers.ValidationError('Tipo de retorno inválido.')
        return v

    def _sistemas_validos(self, novos, atuais):
        # O que já estava gravado continua valendo depois de sair da lista.
        fora = set(novos) - set(self.context['sistemas']) - set(atuais)
        if fora:
            raise serializers.ValidationError(f'Fora da lista de sistemas: {", ".join(sorted(fora))}.')

    def validate_sistemas_envolvidos(self, v):
        v = _lista_de_textos(v, 'Sistemas envolvidos')
        self._sistemas_validos(v, self.instance.sistemas_envolvidos if self.instance else [])
        return v

    def validate_sistema_recebe(self, v):
        if v:
            self._sistemas_validos([v], [self.instance.sistema_recebe] if self.instance else [])
        return v

    def validate(self, attrs):
        """Solicitante e Contato: o id vem da tela, o NOME sai do Portal, aqui.

        Só consulta o Portal quando o id muda, para salvar outro campo não
        depender de ele estar no ar (mesma regra do card comum).
        """
        card = self.instance.card if self.instance else None
        erros = {}
        for campo, busca in (('solicitante_id', pc.solicitante_valido),
                             ('contato_id', pc.contato_valido)):
            if campo not in attrs:
                continue
            novo = attrs[campo].strip()
            if card is not None and novo == getattr(card, campo):
                attrs.pop(campo)
                continue
            achado = None
            if novo:
                try:
                    achado = busca(novo)
                except pc.CatalogoIndisponivel:
                    erros[campo] = ['O Portal está indisponível e não há lista guardada.']
                    continue
                if achado is None:
                    erros[campo] = ['Opção inválida.']
                    continue
            attrs[campo] = novo
            if campo == 'solicitante_id':
                attrs['solicitante_nome'] = achado or ''
            else:
                attrs['contato_nome'] = achado['nome'] if achado else ''
                attrs['contato_setor'] = achado['setor'] if achado else ''
        if erros:
            raise serializers.ValidationError(erros)
        return attrs

    def separar(self):
        dados = dict(self.validated_data)
        ini = {c: dados.pop(c) for c in CAMPOS_DA_INICIATIVA if c in dados}
        return dados, ini


class NovaDemandaSerializer(EntradaSerializer):
    """O formulário "Nova demanda" (RF-21): os obrigatórios são os que a etapa
    Entrada exige para sair."""
    nome = serializers.CharField(max_length=200)
    descricao = serializers.CharField()
    solicitante_id = serializers.CharField()
    contato_id = serializers.CharField()
    tipos_retorno = serializers.JSONField()

    class Meta(EntradaSerializer.Meta):
        fields = ['nome', 'descricao', 'solicitante_id', 'contato_id', 'unidade', 'como_e_hoje',
                  'dono_processo', 'volume', 'horas_mes', 'prazo_solicitante', 'tipos_retorno',
                  'responsavel']

    def validate_tipos_retorno(self, v):
        v = super().validate_tipos_retorno(v)
        if not v:
            raise serializers.ValidationError('Escolha ao menos um tipo de retorno.')
        return v


class BloqueioSerializer(serializers.Serializer):
    motivo = serializers.CharField()
    de_quem = serializers.CharField(max_length=150)
    desde = serializers.DateField(required=False)

    def validate_desde(self, v):
        if v > timezone.localdate():
            raise serializers.ValidationError('A data não pode ser futura.')
        return v


class PendenciaSerializer(serializers.ModelSerializer):
    codigo = serializers.CharField(read_only=True)
    resolvida = serializers.SerializerMethodField()
    resolvida_por_nome = serializers.SerializerMethodField()
    dias = serializers.SerializerMethodField()

    class Meta:
        model = Pendencia
        fields = ['id', 'codigo', 'descricao', 'de_quem', 'aberta_em', 'bloqueia', 'resolvida',
                  'resolvida_em', 'resolvida_por_nome', 'dias']
        read_only_fields = ['resolvida_em']

    def validate_aberta_em(self, v):
        if v > timezone.localdate():
            raise serializers.ValidationError('A data não pode ser futura.')
        return v

    def get_resolvida(self, p):
        return p.resolvida_em is not None

    def get_resolvida_por_nome(self, p):
        return nome_do_usuario(p.resolvida_por)

    def get_dias(self, p):
        fim = timezone.localtime(p.resolvida_em).date() if p.resolvida_em else timezone.localdate()
        return max(0, (fim - p.aberta_em).days)


def _numero(v):
    return float(v) if v is not None else None


def avaliacao_como_dict(a):
    if a is None:
        return None
    return {
        'destino': a.destino, 'destino_nome': ROTULOS[a.destino], 'tipo': a.tipo,
        'motivo': a.motivo, 'liberado': a.liberado, 'confirmar': a.confirmar,
        'exigencias': [e.como_dict() for e in a.exigencias],
    }


def _passagem_como_dict(p):
    if p is None:
        return None
    return {'demanda': p.card_id, 'situacao': p.situacao, 'situacao_nome': p.get_situacao_display(),
            'direto': p.direto, 'motivo': p.motivo, 'criada_em': p.criada_em,
            'decidida_em': p.decidida_em, 'decidida_por_nome': nome_do_usuario(p.decidida_por)}


def iniciativa_como_dict(ini, itens, vagas, tem_contato):
    """O card da TD inteiro. São dezenas de cards, então a lista já traz tudo e a
    tela não precisa de um segundo pedido para abrir um."""
    c = ini.card
    nota = regras.pontuacao(ini)
    hoje = timezone.localdate()
    dados = {campo: getattr(ini, campo) for campo in CAMPOS_DA_INICIATIVA
             if campo not in ('responsavel_tecnico', 'projeto_destino', 'horas_mes', 'custo_mes',
                              'receita_ano', 'horas_medidas')}
    dados.update({
        'id': c.pk, 'nome': c.nome, 'descricao': c.descricao, 'etapa': c.status,
        'etapa_nome': ROTULOS.get(c.status, c.status),
        'etapa_desde': ini.etapa_desde,
        'dias_na_etapa': max(0, (hoje - timezone.localtime(ini.etapa_desde).date()).days),
        'criado_em': c.created_at,
        'responsavel': c.responsavel_id, 'responsavel_nome': nome_do_usuario(c.responsavel),
        'responsavel_cargo': c.responsavel.role if c.responsavel else '',
        'responsavel_tecnico': ini.responsavel_tecnico_id,
        'responsavel_tecnico_nome': nome_do_usuario(ini.responsavel_tecnico),
        'solicitante_id': c.solicitante_id, 'solicitante_nome': c.solicitante_nome,
        'contato_id': c.contato_id, 'contato_nome': c.contato_nome,
        'contato_setor': c.contato_setor,
        'prioridade': c.prioridade,
        'prioridade_nome': c.get_prioridade_display() if c.prioridade else '',
        'prioridade_automatica': ini.prioridade_automatica,
        'prioridade_sugerida': regras.prioridade_sugerida(ini),
        'area': c.area, 'tipo': c.tipo, 'prazo_solicitante': c.prazo_solicitante,
        'links': c.links or [],
        'horas_mes': _numero(ini.horas_mes), 'custo_mes': _numero(ini.custo_mes),
        'receita_ano': _numero(ini.receita_ano), 'horas_medidas': _numero(ini.horas_medidas),
        'pontuacao': _numero(nota), 'desvio_percentual': regras.desvio_percentual(ini),
        'projeto_destino': ini.projeto_destino_id,
        'projeto_destino_nome': ini.projeto_destino.nome if ini.projeto_destino_id else '',
        'bloqueio': {
            'motivo': ini.bloqueio_motivo, 'de_quem': ini.bloqueio_de_quem,
            'desde': ini.bloqueio_desde, 'dias': max(0, (hoje - ini.bloqueio_desde).days),
        } if ini.bloqueado else None,
        'inviabilizacao': {
            'motivo': ini.motivo_inviabilizacao,
            'motivo_nome': ini.get_motivo_inviabilizacao_display(),
            'observacao': ini.observacao_inviabilizacao,
        } if c.status == INVIABILIZADO else None,
        'pendencias': PendenciaSerializer(ini.pendencias.all(), many=True).data,
        'checklist': [
            {'item': i.pk, 'texto': i.texto, 'situacao': s, 'justificativa': j}
            for i, s, j in regras.situacoes_do_checklist(ini, itens)],
        'prontidao': regras.prontidao(ini, itens),
        'vinculos': [
            {'card': v.card_id, 'nome': v.card.nome, 'projeto_nome': v.card.projeto.nome,
             'projeto': v.card.projeto_id, 'responsavel': v.card.responsavel_id,
             'responsavel_nome': nome_do_usuario(v.card.responsavel), 'status': v.card.status,
             'status_nome': v.card.get_status_display(),
             'concluido': v.card.status in CARD_STATUS_FECHADOS, 'sprint': v.card.sprint_id}
            for v in ini.vinculos.all()],
        'proxima': avaliacao_como_dict(regras.proxima_etapa(ini, itens, vagas, tem_contato)),
        # O que falta para sair de Entrada e de Triagem juntas: é o que libera
        # "Aceitar na fila" (RF-17), venha o card de uma ou de outra.
        'para_a_fila': (avaliacao_como_dict(regras.avaliar(ini, 'td_fila', itens, vagas, tem_contato))
                        if c.status in ('td_entrada', 'td_triagem') else None),
        'envio_direto': (avaliacao_como_dict(regras.avaliar_envio_direto(ini, tem_contato))
                         if c.status in ('td_entrada', 'td_triagem') else None),
        'revisao': regras.revisao(ini, hoje),
        'percurso': [{'etapa': p.etapa, 'desde': p.desde, 'ate': p.ate}
                     for p in ini.percurso.all()],
        # A última: as anteriores estão na timeline.
        'passagem': _passagem_como_dict(next(reversed(ini.passagens.all()), None)),
    })
    return dados


class CorrecaoSerializer(serializers.Serializer):
    nome = serializers.CharField(max_length=200)
    descricao = serializers.CharField()
    projeto = serializers.IntegerField(required=False, allow_null=True)
    responsavel = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True), required=False, allow_null=True)
