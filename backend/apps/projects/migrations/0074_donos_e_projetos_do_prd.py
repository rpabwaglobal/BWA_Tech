"""RF13 do PRD de dez/2026: Dono e Segundo dono dos projetos, na entrega.

Faz três coisas, nesta ordem, e é segura de rodar duas vezes:

1. RENOMEIA os projetos que o PRD chama de outro jeito (decisão do time, 11/12/2026):
   "Fim do GOB" passa a ser "Radar" e "Boticário" passa a ser "Sistema Boticário
   Fiscal". Os demais nomes que só diferem em espaço ou maiúscula ("Easy Fiscal"
   x "EasyFiscal") ficam como estão — foi o que o time pediu.
2. CRIA os projetos da tabela que ainda não existem, na sprint em andamento. É uma
   linha por sprint hoje; a virada da sprint leva o projeto adiante enquanto ele
   não estiver concluído, então não é preciso criar nas seguintes.
3. GRAVA Dono e Segundo dono em TODAS as linhas de cada projeto — só onde os dois
   estão vazios, para uma segunda execução (ou uma troca já feita pela tela de
   Pessoas) nunca ser desfeita.

Projetos que não estão na tabela ficam "Sem dono", como o PRD manda. Os de sistema
(Suporte, Sugestões...) nunca recebem dono.

A migração NUNCA derruba o deploy por dado que não bate: pessoa não encontrada,
mais de uma sprint em andamento ou nenhuma só geram um aviso e pulam aquele item.
"""
from django.db import migrations
from django.utils import timezone

# nome na tabela do PRD (p. 20) -> (Dono, Segundo dono)
TABELA = {
    'Admissão': ('Jefferson', 'Ilton'),
    'Agente de Atendimento': ('Jefferson', 'Kallon'),
    'Balancete': ('Douglas', 'Jefferson'),
    'BWA Tech': ('Robert', 'Italo'),
    'Conecta CX': ('Italo', 'Lucas Felix'),
    'Easy Certificados': ('Neilton', 'Robert'),
    'Easy Fiscal': ('Neilton', 'Thiago'),
    'Easy Time': ('Neilton', 'Ilton'),
    'Financeiro': ('Ilton', 'Italo'),
    'Flow': ('Thiago', 'Jefferson'),
    'Sistemas Pessoal': ('Jefferson', 'Kallon'),
    'Game': ('Thiago', 'Lucas Antonino'),
    'Infra Linode': ('Robert', 'Thiago'),
    'Inteligência contábil': ('Douglas', 'Kallon'),
    'Onboarding': ('Ilton', 'Italo'),
    'Paineis Gerais': ('Lucas Felix', 'Lucas Antonino'),
    'Painel Externo/Interno': ('Robert', 'Lucas Antonino'),
    'PerTax': ('Thiago', 'Kallon'),
    'Portal BWA': ('Italo', 'Douglas'),
    'Chat': ('Italo', 'Douglas'),
    'Radar': ('Ilton', 'Robert'),
    'Certidões': ('Ilton', 'Robert'),
    'Raspagem de Dados': ('Thiago', 'Douglas'),
    'Simples Nacional': ('Neilton', 'Lucas Felix'),
    'Sistema Boticário Fiscal': ('Robert', 'Kallon'),
    'Sistema Legalização': ('Italo', 'Lucas Antonino'),
    'Sistemas de Atendimento': ('Jefferson', 'Ilton'),
    'Sistemas de Marketing': ('Lucas Felix', 'Douglas'),
    'Sistemas RH': ('Douglas', 'Lucas Felix'),
    'Unibwa': ('Lucas Felix', 'Lucas Antonino'),
}

RENOMEAR = {
    'Fim do GOB': 'Radar',
    'Boticário': 'Sistema Boticário Fiscal',
}

# Nome curto da tabela -> (id no banco de produção, nome completo esperado).
# O id é só um atalho: se a pessoa daquele id não tiver o nome esperado, a busca
# cai para o nome. "Italo" tem duas contas (admin e desenvolvedor); vale a de
# desenvolvedor, que é a que trabalha nos projetos.
PESSOAS = {
    'Douglas': (8, 'Douglas'),
    'Ilton': (10, 'Ilton'),
    'Italo': (2, 'Italo'),
    'Jefferson': (7, 'Jefferson'),
    'Kallon': (16, 'Kallon'),
    'Lucas Felix': (12, 'Lucas Felix'),
    'Lucas Antonino': (17, 'Lucas Antonino'),
    'Neilton': (4, 'Neilton'),
    'Robert': (13, 'Robert'),
    'Thiago': (6, 'Thiago'),
}


def _nome_completo(u):
    return f'{u.first_name} {u.last_name}'.strip()


def _resolver_pessoas(User):
    achadas = {}
    for curto, (pk, esperado) in PESSOAS.items():
        u = User.objects.filter(pk=pk, is_active=True).first()
        if u is not None and _nome_completo(u).startswith(esperado):
            achadas[curto] = u
            continue
        candidatos = [x for x in User.objects.filter(is_active=True)
                      if _nome_completo(x).startswith(esperado)]
        if curto == 'Italo' and len(candidatos) > 1:
            candidatos = [x for x in candidatos if x.role == 'desenvolvedor']
        if len(candidatos) == 1:
            achadas[curto] = candidatos[0]
        else:
            print(f'  [RF13] pessoa "{curto}" não resolvida ({len(candidatos)} candidatos): '
                  f'projetos dela ficam sem esse papel')
    return achadas


def _sprint_em_andamento(Sprint):
    agora = timezone.now()
    ativas = list(Sprint.objects.filter(
        is_system=False, finalizada=False,
        data_inicio__lte=agora, fechamento_em__gte=agora))
    if len(ativas) == 1:
        return ativas[0]
    print(f'  [RF13] {len(ativas)} sprints em andamento: os projetos novos NÃO foram '
          f'criados (precisa de exatamente uma)')
    return None


def aplicar(apps, schema_editor):
    Project = apps.get_model('projects', 'Project')
    Sprint = apps.get_model('projects', 'Sprint')
    User = apps.get_model('accounts', 'User')

    # 1) renomear
    for antigo, novo in RENOMEAR.items():
        if Project.objects.filter(nome=novo).exists():
            continue
        Project.objects.filter(nome=antigo, is_system=False).update(nome=novo)

    # 2) criar o que falta
    sprint = None
    for nome in TABELA:
        if Project.objects.filter(nome=nome).exists():
            continue
        if sprint is None:
            sprint = _sprint_em_andamento(Sprint)
            if sprint is None:
                break
        Project.objects.create(nome=nome, sprint=sprint, setor_id=sprint.setor_id)

    # 3) donos
    pessoas = _resolver_pessoas(User)
    for nome, (dono, segundo) in TABELA.items():
        d, s = pessoas.get(dono), pessoas.get(segundo)
        if d is not None and s is not None and d.pk == s.pk:
            continue
        Project.objects.filter(
            nome=nome, is_system=False, dono__isnull=True, segundo_dono__isnull=True,
        ).update(dono=d, segundo_dono=s)


def desfazer(apps, schema_editor):
    """Desfazer NÃO apaga os projetos criados nem desfaz os renomeios: eles já
    podem ter cards. Só limpa os donos que esta migração gravou."""
    Project = apps.get_model('projects', 'Project')
    Project.objects.filter(nome__in=list(TABELA)).update(dono=None, segundo_dono=None)


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0073_donos_do_projeto'),
        ('accounts', '0032_permissao_manage_donos_projeto'),
    ]

    operations = [
        migrations.RunPython(aplicar, desfazer),
    ]
