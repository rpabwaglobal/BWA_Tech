"""Regras dos campos novos do card (RF1 do PRD de dez/2026).

Quando Prioridade, Área, Tipo, Solicitante e Contato são OBRIGATÓRIOS, e quais
valores de Prioridade, Área e Tipo ainda podem ser escolhidos.

A REGRA (decidida com o produto, seguindo a RF8 do PRD):

  * card NOVO criado por pessoa: obrigatório, sempre;
  * card existente: obrigatório quando o salvamento o deixa numa coluna em que
    ele está sendo TRABALHADO — as que a configuração do quadro marca com
    `requires_required_data` e que não são terminais (por padrão: Em
    Desenvolvimento, Parado por Pendências e Em Homologação). Em "A Desenvolver"
    o card antigo fica livre: ninguém é obrigado a reclassificar o backlog;
  * Finalizado e Inviabilizado: nunca. Mantêm os valores antigos (RF8);
  * card de projeto de SISTEMA (feedbacks, Suporte...): isento. Quem o cria é
    o sistema, e não há pessoa para escolher um Solicitante. Se uma pessoa o
    levar para um projeto comum, a regra comum passa a valer. A exceção é a
    demanda NOVA ("Sugestões"): uma pessoa a cria, e ela vira card comum no aceite.

A decisão de "qual coluna exige" não é cravada por NOME de coluna: vem do
`KanbanStage` do projeto, o mesmo flag que já abre a janela de dados
obrigatórios na tela. Coluna personalizada herda o comportamento sozinha.
"""
from .models import CardStatus, ProjectKanbanStageConfig

#: Usado só quando o projeto não tem NENHUMA configuração de quadro (projeto
#: criado direto no banco): a mesma saída que `_etapas_do_projeto` usa.
_STATUS_EM_TRABALHO_PADRAO = {
    CardStatus.EM_DESENVOLVIMENTO, CardStatus.PARADO_PENDENCIAS, CardStatus.EM_HOMOLOGACAO,
}


def etapa_exige_campos_novos(projeto, status) -> bool:
    """A coluna `status` do quadro de `projeto` é uma em que o card é trabalhado?"""
    if projeto is None or not status:
        return False
    configs = ProjectKanbanStageConfig.objects.filter(project=projeto)
    if not configs.exists():
        return status in _STATUS_EM_TRABALHO_PADRAO
    etapa = configs.filter(stage__key=status).values(
        'stage__requires_required_data', 'stage__is_terminal').first()
    if etapa is None:
        return False
    return bool(etapa['stage__requires_required_data']) and not etapa['stage__is_terminal']


def exige_campos_novos(projeto, status, criacao: bool) -> bool:
    """Este salvamento tem de trazer os cinco campos novos preenchidos?"""
    if projeto is None:
        return False
    if getattr(projeto, 'is_system', False):
        # Demanda NOVA é a exceção: ela vira card de projeto comum no aceite, e chegar lá
        # já preenchida é o que o RF-49 da TD pede. As antigas seguem editáveis sem isso.
        from .demandas import e_projeto_das_demandas
        return criacao and e_projeto_das_demandas(projeto)
    return criacao or etapa_exige_campos_novos(projeto, status)
