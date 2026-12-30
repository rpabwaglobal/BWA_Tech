"""API da Transformação Digital (`/api/td/`).

Ler é de quem vê conteúdo; escrever, só de quem tem `manage_transformacao_digital`
(RNF-03). O recorte por setor é o mesmo dos cards comuns.
"""
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import NaoVisitanteEscreve, PodeVerConteudo
from apps.accounts.scoping import checar_escrita_no_pai, scope_cards, scope_projects
from apps.formularios import portal_catalogo as pc
from apps.projects.models import (
    AREAS_ATUAIS, PRIORIDADES_ATUAIS, TIPOS_ATUAIS, Card, Project,
)

from . import passagem, regras, servicos
from .estrutura import projeto_da_td
from .etapas import ETAPAS, FASES, FUNIL, ROTULOS
from .models import ConfiguracaoTD, Iniciativa, ItemChecklist, Passagem, VinculoCard
from .opcoes import (
    BaseEstimativa, Confianca, DadosSensiveis, Esforco, MotivoInviabilizacao, Natureza,
    SituacaoItem, TipoRetorno, Unidade,
)
from .serializers import (
    BloqueioSerializer, CorrecaoSerializer, EntradaSerializer, NovaDemandaSerializer, PendenciaSerializer,
    avaliacao_como_dict, iniciativa_como_dict,
)

PERMISSAO = 'accounts.manage_transformacao_digital'
_METODOS_DE_LEITURA = ('GET', 'HEAD', 'OPTIONS')


class BaseTD(APIView):
    permission_classes = [IsAuthenticated, PodeVerConteudo, NaoVisitanteEscreve]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        # Aqui, e não em cada método: rota nova já nasce fechada para escrita.
        if request.method not in _METODOS_DE_LEITURA:
            if not request.user.has_perm(PERMISSAO):
                raise PermissionDenied('Só quem gerencia a Transformação Digital pode alterar.')
            projeto = projeto_da_td()
            if projeto is None:
                raise ValidationError(
                    {'detail': 'A Transformação Digital ainda não foi preparada neste ambiente.'})
            checar_escrita_no_pai(request.user, projeto)

    def visiveis(self):
        return servicos.consulta().filter(
            card__in=scope_cards(Card.objects.all(), self.request.user))

    def buscar(self, pk):
        ini = self.visiveis().filter(pk=pk).first()
        if ini is None:
            raise NotFound('Card da Transformação Digital não encontrado.')
        return ini

    def resposta(self, ini, codigo=200):
        return Response(iniciativa_como_dict(
            ini, servicos.itens_ativos(), *_quadro()), status=codigo)


def _quadro():
    """(vagas na descoberta, o Contato da TD está escolhido?)"""
    config = ConfiguracaoTD.carregar()
    return servicos.vagas_na_descoberta(config), bool(config.contato_id)


def _opcoes(pares):
    return [{'value': str(v), 'label': str(r)} for v, r in pares]


class ConfiguracaoView(BaseTD):
    """Etapas com o que exigem, listas dos campos, limite e checklist (RF-09, RF-12)."""

    def get(self, request):
        projeto = projeto_da_td()
        config = ConfiguracaoTD.carregar()
        # Uma iniciativa em branco responde "o que cada etapa exige" pela MESMA
        # função que decide a passagem: a tela de regras não tem como divergir.
        vazia = Iniciativa(card=Card(pk=0, area='', tipo='', prioridade=''))
        itens = servicos.itens_ativos()
        etapas = []
        for e in ETAPAS:
            exige = _exigencias_em_branco(vazia, e.key, itens) if e.key in FUNIL else ['Motivo']
            etapas.append({**e._asdict(), 'exige': exige,
                           'automatica': e.key in regras.AUTOMATICAS})
        return Response({
            'preparada': projeto is not None,
            'projeto': projeto.pk if projeto else None,
            'pode_editar': projeto is not None and request.user.has_perm(PERMISSAO),
            'contato_id': config.contato_id, 'contato_nome': config.contato_nome,
            'fases': [{'id': f, 'cor': cor} for f, cor in FASES],
            'etapas': etapas,
            'limite_descoberta': config.limite_descoberta,
            'prazos': regras.PRAZOS,
            'sistemas': config.sistemas,
            'checklist': list(ItemChecklist.objects.values('id', 'ordem', 'texto', 'ativo')),
            'opcoes': {
                'unidade': _opcoes(Unidade.choices), 'natureza': _opcoes(Natureza.choices),
                'dados_sensiveis': _opcoes(DadosSensiveis.choices),
                'tipos_retorno': _opcoes(TipoRetorno.choices),
                'base_estimativa': _opcoes(BaseEstimativa.choices),
                'esforco': _opcoes(Esforco.choices), 'confianca': _opcoes(Confianca.choices),
                'motivo_inviabilizacao': _opcoes(MotivoInviabilizacao.choices),
                'situacao_checklist': _opcoes(SituacaoItem.choices),
                'prioridade': _opcoes((p.value, p.label) for p in PRIORIDADES_ATUAIS),
                'area': _opcoes((a.value, a.label) for a in AREAS_ATUAIS),
                'tipo': _opcoes((t.value, t.label) for t in TIPOS_ATUAIS),
                'projeto_destino': _opcoes(
                    scope_projects(Project.objects.filter(is_system=False, arquivado=False),
                                   request.user).order_by('nome').values_list('id', 'nome')),
            },
        })

    @transaction.atomic
    def patch(self, request):
        config = ConfiguracaoTD.carregar(travar=True)
        if 'limite_descoberta' in request.data:
            try:
                limite = int(request.data['limite_descoberta'])
            except (TypeError, ValueError):
                limite = 0
            if not 1 <= limite <= 50:
                raise ValidationError({'limite_descoberta': ['Informe um número de 1 a 50.']})
            config.limite_descoberta = limite
        if 'sistemas' in request.data:
            lista = request.data['sistemas']
            if not isinstance(lista, list) or not all(isinstance(s, str) for s in lista):
                raise ValidationError({'sistemas': ['Envie uma lista de nomes.']})
            lista = list(dict.fromkeys(s.strip()[:60] for s in lista if s.strip()))
            if not lista:
                raise ValidationError({'sistemas': ['A lista não pode ficar vazia.']})
            config.sistemas = lista
        if 'contato_id' in request.data:
            self._contato(config, str(request.data['contato_id'] or '').strip())
        config.save()
        return self.get(request)


    def _contato(self, config, novo):
        if novo == config.contato_id:
            return
        try:
            pessoa = pc.contato_valido(novo) if novo else None
        except pc.CatalogoIndisponivel:
            raise ValidationError(
                {'contato_id': ['O Portal está indisponível e não há lista guardada.']})
        if pessoa is None:
            raise ValidationError({'contato_id': ['Escolha uma pessoa do Portal.']})
        config.contato_id = novo
        config.contato_nome, config.contato_setor = pessoa['nome'], pessoa['setor']


def _exigencias_em_branco(vazia, etapa, itens):
    # Nada aqui é gravado: o cache de prefetch vazio faz `.all()` responder "nada"
    # sem ir ao banco (e o `pk=0` acima só existe para o Django aceitar perguntar).
    vazia._prefetched_objects_cache = {'pendencias': [], 'respostas': [], 'vinculos': []}
    nomes = [e.rotulo for e in regras.exigencias_da_etapa(vazia, etapa, itens, 1, True)]
    return [f'Checklist de prontidão ({len(itens)} itens)' if n.startswith('Checklist') else n
            for n in nomes]


class ItemChecklistView(BaseTD):
    """Cria (`POST`) ou edita e desativa (`PATCH`) um item do checklist."""

    def _texto(self, valor):
        texto = str(valor or '').strip()
        if not texto or len(texto) > 250:
            raise ValidationError({'texto': ['Informe o texto do item (até 250 caracteres).']})
        return texto

    def post(self, request):
        ultimo = ItemChecklist.objects.order_by('-ordem').values_list('ordem', flat=True).first()
        ItemChecklist.objects.create(
            texto=self._texto(request.data.get('texto')), ordem=(ultimo or 0) + 1)
        return ConfiguracaoView().get(request)

    def patch(self, request, pk):
        item = ItemChecklist.objects.filter(pk=pk).first()
        if item is None:
            raise NotFound('Item não encontrado.')
        if 'texto' in request.data:
            item.texto = self._texto(request.data['texto'])
        if isinstance(request.data.get('ativo'), bool):
            item.ativo = request.data['ativo']
        item.save()
        return ConfiguracaoView().get(request)


class IniciativasView(BaseTD):
    def get(self, request):
        itens, quadro = servicos.itens_ativos(), _quadro()
        return Response([iniciativa_como_dict(i, itens, *quadro) for i in self.visiveis()])

    def post(self, request):
        s = NovaDemandaSerializer(
            data=request.data, context={'sistemas': ConfiguracaoTD.carregar().sistemas})
        s.is_valid(raise_exception=True)
        return self.resposta(servicos.criar(*s.separar(), request.user), status.HTTP_201_CREATED)


class IniciativaView(BaseTD):
    def get(self, request, pk):
        return self.resposta(self.buscar(pk))

    def patch(self, request, pk):
        ini = self.buscar(pk)
        s = EntradaSerializer(ini, data=request.data, partial=True,
                              context={'sistemas': ConfiguracaoTD.carregar().sistemas})
        s.is_valid(raise_exception=True)
        return self.resposta(servicos.salvar_campos(ini, *s.separar(), request.user))


class MoverView(BaseTD):
    """`409` = as regras não deixam; o corpo traz o que falta (RF-02).
    `200` com `confirmar` = pode, mas ainda não moveu: repita com `confirmado`.
    `conferencia` é o que os devs vão receber (RF-30)."""

    def post(self, request, pk):
        ini = self.buscar(pk)
        try:
            ini, pendente = servicos.mover(
                ini, str(request.data.get('destino') or ''), request.user,
                motivo=str(request.data.get('motivo') or ''),
                observacao=str(request.data.get('observacao') or ''),
                confirmado=request.data.get('confirmado') is True,
                direto=request.data.get('direto') is True)
        except servicos.PassagemRecusada as erro:
            return Response({'detail': str(erro), 'avaliacao': avaliacao_como_dict(erro.avaliacao)},
                            status=status.HTTP_409_CONFLICT)
        if pendente is not None:
            return Response({
                'confirmar': avaliacao_como_dict(pendente),
                'conferencia': passagem.dados_para_os_devs(
                    ini, servicos.itens_ativos(), ConfiguracaoTD.carregar())})
        return self.resposta(ini)


class BloqueioView(BaseTD):
    def post(self, request, pk):
        ini = self.buscar(pk)
        s = BloqueioSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        return self.resposta(servicos.bloquear(
            ini, d['motivo'], d['de_quem'], d.get('desde') or timezone.localdate(), request.user))

    def delete(self, request, pk):
        return self.resposta(servicos.desbloquear(self.buscar(pk), request.user))


class PendenciasView(BaseTD):
    def post(self, request, pk):
        ini = self.buscar(pk)
        s = PendenciaSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return self.resposta(
            servicos.abrir_pendencia(ini, s.validated_data, request.user), status.HTTP_201_CREATED)

    def patch(self, request, pk, pendencia):
        ini = self.buscar(pk)
        s = PendenciaSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        resolvida = request.data.get('resolvida')
        return self.resposta(servicos.alterar_pendencia(
            ini, pendencia, s.validated_data,
            resolvida if isinstance(resolvida, bool) else None, request.user))


class ChecklistView(BaseTD):
    def post(self, request, pk):
        try:
            item = int(request.data.get('item'))
        except (TypeError, ValueError):
            raise ValidationError({'item': ['Informe o item do checklist.']})
        return self.resposta(servicos.responder_checklist(
            self.buscar(pk), item, request.data.get('situacao'),
            str(request.data.get('justificativa') or ''), request.user))


class VinculosView(BaseTD):
    def post(self, request, pk):
        ini = self.buscar(pk)
        try:
            card_id = int(request.data.get('card'))
        except (TypeError, ValueError):
            raise ValidationError({'card': ['Informe o card dos devs.']})
        card = scope_cards(Card.objects.select_related('projeto'), request.user).filter(
            pk=card_id).first()
        if card is None:
            raise ValidationError({'card': ['Card não encontrado.']})
        return self.resposta(servicos.vincular(ini, card, request.user), status.HTTP_201_CREATED)

    def delete(self, request, pk, card):
        return self.resposta(servicos.desvincular(self.buscar(pk), card, request.user))


class CorrecaoView(BaseTD):
    """RF-38: abre um Bug para os devs, já vinculado, sem passar por Aprovações."""

    def post(self, request, pk):
        ini = self.buscar(pk)
        s = CorrecaoSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        return self.resposta(passagem.abrir_correcao(
            ini, d['nome'], d['descricao'], d.get('projeto'), d.get('responsavel'),
            request.user), status.HTTP_201_CREATED)


class OrigemView(BaseTD):
    """RF-34: de que card da TD vêm estes cards? `?cards=1,2` -> {"1": [...]}.

    Só leitura e sem copiar nada: os dados saem do card da TD na hora. Responde
    pela demanda que ainda espera e pelos cards já vinculados.
    """

    def get(self, request):
        ids = {int(x) for x in (request.query_params.get('cards') or '').split(',') if x.isdigit()}
        cards = set(scope_cards(Card.objects.filter(pk__in=list(ids)[:200]), request.user)
                    .values_list('pk', flat=True))
        pares = {*VinculoCard.objects.filter(card__in=cards).values_list('card_id', 'iniciativa_id'),
                 *Passagem.objects.filter(card__in=cards, situacao='aguardando')
                 .values_list('card_id', 'iniciativa_id')}
        inis = {i.pk: i for i in self.visiveis().filter(pk__in={i for _c, i in pares})}
        itens, config = servicos.itens_ativos(), ConfiguracaoTD.carregar()
        saida = {}
        for card_id, ini_id in sorted(pares):
            if ini_id in inis:
                i = inis[ini_id]
                saida.setdefault(str(card_id), []).append({
                    'id': i.pk, 'nome': i.card.nome, 'etapa_nome': ROTULOS.get(i.card.status, ''),
                    'projeto_sugerido': i.projeto_destino_id,
                    'dados': passagem.dados_para_os_devs(i, itens, config)})
        return Response(saida)
