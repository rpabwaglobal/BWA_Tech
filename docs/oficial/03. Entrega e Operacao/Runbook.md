# Runbook — BWA Tech

> Para quem opera, diagnostica e conserta. Escrito sobre a **v2.7.1**.
> Comandos assumem a raiz do repositório, salvo indicação contrária.

---

## 1. Como funciona (resumo de operação)

Uma **imagem Docker única** carrega o backend Django e o frontend já construído. Na VPS, o Compose sobe cinco serviços: `db` (Postgres), `redis`, `backend` (Daphne), `celery-worker` e `celery-beat`. O Traefik faz o TLS e encaminha para o backend pelo host `tech.bwa.global`.

**A cada start do container**, o comando roda `migrate`, `collectstatic` e sobe o Daphne. Ou seja: subir o container aplica migração.

**O deploy é automático.** Um push em `main` que toque `backend/`, `frontend/`, `Dockerfile`, `.env` ou `.dockerignore` constrói e publica a imagem; a publicação bem-sucedida dispara o deploy, que entra na VPS por SSH, sincroniza o repositório, puxa a imagem e sobe. **Não há teste, lint nem verificação de saúde nesse caminho** — se a imagem subir quebrada, ela vai ao ar.

## 2. Como subir o ambiente (dev)

O banco e o Redis rodam em Docker; o Django e o Vite rodam nativos na máquina.

**Pelos atalhos** (um terminal por serviço, na pasta `.bat/`):

```bash
".bat/BWA Tech - Banco e Redis.bat"
```

Depois, em janelas próprias: `BWA Tech - Backend.bat`, `BWA Tech - Frontend.bat`, `BWA Tech - Celery Worker.bat`, `BWA Tech - Celery Beat.bat`. Cada um garante Docker, imagens e banco saudável antes de subir o que lhe cabe.

**Na mão:**

```bash
docker compose up -d db redis
```

```bash
cd backend && python manage.py migrate && python manage.py runserver 127.0.0.1:8000
```

```bash
cd frontend && npm run dev
```

O Celery em desenvolvimento exige `--pool=solo` no Windows: o pool padrão depende de `fork()`, que o Windows não tem.

> **O worker do Celery não recarrega sozinho.** Diferente do `runserver`, ele carrega o código das tarefas uma vez e segura. Mexeu numa task ou num gerador de relatório: reinicie, senão você testa a versão antiga sem perceber.

> **O Redis não é publicado pelo `docker-compose.yml`** (em produção ele é interno, de propósito). O Celery de dev conecta em `127.0.0.1:6379`; sem ela ele recebe "conexão recusada". Para desenvolver, crie um `docker-compose.override.yml` local, **fora do git** (está no `.gitignore`), com `redis: { ports: ["127.0.0.1:6379:6379"] }`. Sem Redis alcançável o `runserver` sobe normalmente, mas as tarefas agendadas não rodam.

> **`kombu` não está fixado no `requirements.txt`.** Num `pip install` do zero ele vem na versão mais nova, que exige `redis-py` ≥ 6.1, e o worker morre com `VersionMismatch: Redis transport requires redis-py versions 6.1.0 or later`. Contorno em dev: `pip install "kombu==5.3.7"` (compatível com `celery==5.3.4` e `redis==5.0.1`). A correção definitiva é fixar a versão no arquivo — ver as dívidas na Arquitetura (§12).

### Sincronizar o banco de dev com produção

```bash
"sincronizar-banco-dev.bat"
```

Baixa o dump da VPS, restaura no Postgres local e roda as migrações. **Só lê a produção** — o dump é feito lá e restaurado aqui.

## 3. Verificação rápida (smoke test)

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://tech.bwa.global/api/
```

```bash
cd backend && python manage.py portal_healthcheck --probe
```

O segundo confere a integração mais frágil: autentica no portal de chamados e faz uma chamada real. Códigos de saída: **2** é erro de configuração, **3** é erro de login.

Na VPS:

```bash
docker compose ps
```

Os cinco serviços devem estar de pé, e `db` e `redis` com `(healthy)`.

## 4. Onde olhar para diagnosticar

| O quê | Onde |
| --- | --- |
| Erros da aplicação | `docker compose logs -f backend` |
| Tarefas agendadas | `docker compose logs -f celery-worker celery-beat` |
| Banco | `docker compose logs db` |
| Backup diário | log do próprio script na VPS, e o e-mail do cron |
| O que está no ar | rodapé do perfil, que lê o `VERSION` da imagem em execução |

## 5. Diagnóstico de problemas

### O site inteiro caiu / responde 404 em tudo

**Já aconteceu, e a causa não foi a óbvia.** Em 24/08/2026 o site respondeu 404 geral. Não era rota nem deploy: o portal externo de chamados estava fora, e **cada pedido à tela de Suporte segurava o servidor por até 90 segundos** esperando resposta. As instâncias acabaram, e nada mais era servido.

Como confirmar que é isso (ou descartar):

```bash
curl -sS -m 10 -o /dev/null -w "%{http_code} em %{time_total}s\n" http://127.0.0.1:8000/api/
```

Direto no container, sem passar pelo Traefik. **Se demorar e não responder nada, o processo está travado** — não é problema de rota. Compare o horário da última linha do log com a hora atual: um log que parou é o mesmo sinal.

O conserto imediato é reiniciar só o backend:

```bash
docker compose restart backend
```

Hoje isso não deve mais acontecer: o disjuntor responde na hora quando o portal está fora. Se voltar a acontecer, é sinal de que há **outra** espera longa sem proteção.

### A tela de Suporte não carrega

Normal quando o portal externo está fora — e **só ela** deve cair. Confira:

```bash
cd backend && python manage.py portal_healthcheck
```

- Erro de configuração (saída 2): confira se `PORTAL_BASE_URL` aponta para a **API**, não para o site do portal. São hosts diferentes; apontar para o site devolve HTML e o erro vira "resposta não é JSON válido", que não se parece com a causa.
- Erro de login (saída 3): credencial do portal.
- Tudo certo no healthcheck mas a tela falha: o disjuntor pode estar aberto. Ele fecha sozinho em até 30 segundos após o portal voltar.
- A tela diz que o portal "está recusando o login do BWA Tech por excesso de tentativas" (motivo `portal_login_limitado`): o Portal v6 limita o login a 10 por minuto por e-mail. O BWA Tech espera sozinho e volta a tentar (no máximo 5 min). Se não passar, alguém mais está logando com a mesma conta de serviço — e **rodar o `portal_healthcheck` em laço piora**, porque cada tentativa conta para o limite.

### Cards não atualizam sozinhos / tempo real parado

O Redis provavelmente caiu. Além do tempo real, isso para **todas** as tarefas agendadas. Confira `docker compose ps` e o log do `redis`.

### Nenhuma sprint fechou por data

O agendamento acontece na gravação da sprint e depende do Redis. Se ele esteve fora, o agendamento virou só um aviso no log. Há duas redes de segurança: uma varredura a cada cinco minutos e um comando que reagenda o que ficou órfão, rodado no deploy manual.

### Relatório gerado não baixa

O relatório é **gerado pelo worker** e **baixado pelo backend**. Se o volume de mídia não estiver montado no worker, o arquivo é escrito num lugar que o backend não enxerga. Confira o volume nos dois serviços.

### Foto de perfil não aparece para uma pessoa só

Se aparece em outra máquina, é do lado do cliente. Os arquivos são servidos com **cache de um ano, imutável** — um cache local ruim gruda. Teste abrindo a URL da imagem direto na barra de endereços; se abrir, o problema é a página. Fechar e reabrir o navegador resolveu numa ocorrência real.

### Depois do deploy, comportamento estranho e intermitente

O aplicativo é um PWA com service worker. Uma máquina pode ficar com metade da versão velha e metade da nova. Fechar e reabrir o navegador resolve.

**O build falha com "Assets exceeding the limit"?** O arquivo principal do frontend passou dos 2 MiB que o PWA guarda. Aconteceu ao preparar a 5.6.0; a saída foi baixar a tela Transformação Digital só quando ela é aberta (`lazy` em `App.tsx`). Sobraram cerca de 90 KB: a próxima tela grande deve seguir o mesmo caminho, em vez de aumentar o limite. Se alguém estiver com o app aberto durante uma publicação, a tela sob demanda recarrega a página sozinha para pegar a versão nova.

### O banco não sobe depois de reiniciar a VPS

**Desde 19/10/2026 `db` e `redis` têm `restart: unless-stopped` no compose** (commit `6048142`), então este quadro não deve se repetir num reinício normal. O procedimento abaixo continua valendo para o caso em que os dois containers tenham sido parados à mão (`docker stop`, ou `docker compose down`): `unless-stopped` **não** os religa depois de uma parada explícita.

**O sintoma no `docker ps`**, medido na ocorrência de 19/10/2026: os containers `db` e `redis` **não aparecem na lista** (estão parados, e `docker ps` sem `-a` só mostra os de pé), e `backend` e `celery-worker` ficam em `Restarting`. O `celery-beat` pode aparecer `Up (unhealthy)` — ele sobe mas não funciona sem o Redis.

Atenção: em `/root` o `docker compose` falha com *"no configuration file provided"*, porque o arquivo não está lá. Use `docker start` pelo nome do container, que funciona de qualquer diretório:

```bash
docker start bwa_tech-db-1 bwa_tech-redis-1
```

Ou, da pasta do compose:

```bash
docker compose up -d db redis
```


## 6. Procedimentos comuns

### Rodar os testes do backend

```bash
cd backend && DOTENV_OVERRIDE=false DB_NAME=test_alvo python manage.py test apps.projects.tests_replicacao_sprint --keepdb
```

**Use um `DB_NAME` próprio** por execução: sem isso, duas execuções paralelas se derrubam. E cuidado com `--keepdb` depois de uma suíte que use `TransactionTestCase` — ela limpa o seed das migrações com `TRUNCATE`, e o erro aparece numa suíte diferente da que o causou.

### Publicar as mudanças do PRD de dez/2026 (versões 5.0.0 e 5.1.0, publicadas em 15/12/2026)

Há migrações que alteram dados existentes (avisos antigos marcados como lidos, grupos do Geek Day unidos, projetos renomeados, criados e com donos). **Faça backup do banco antes.** O deploy é **automático no push para a `main`**: o workflow constrói a imagem e o "Deploy to Hostinger VPS" sobe os containers, e a migração roda quando o backend inicia. Por isso tudo que vem "antes" tem de estar pronto antes do push.

**Antes do push na `main`**

1. Backup do banco de produção (`scripts/fetch-prod-dump.ps1`), **no dia e antes de subir o container**: a migração `0083` junta os cadastros de projeto **sem volta** (só restaurando o backup). Confira o arquivo: o teste de integridade do `.gz` e uma restauração num banco temporário com `--exit-on-error`.
2. Ter **exatamente uma sprint em andamento**: a carga dos donos cria os projetos que faltam só nessa condição.
3. Levar o CSV do histórico ao servidor por fora do git (abaixo). Deixe-o em `/root/`, e não dentro de `/opt/bwa_tech`.

**Depois do deploy, nesta ordem**

4. Conferir os containers (`docker ps`: backend, `celery-worker` e `celery-beat` com poucos minutos e `healthy`) e as migrações (`docker logs bwa_tech-backend-1 2>&1 | grep -E "Applying|Error|Traceback"`). A `0083` imprime "cadastros de projeto: A -> B" e o `OK` numa linha separada, que um filtro só por "Applying" não mostra. Em 15/12 foi 232 -> 45.
5. O deploy **recria também o worker e o beat do Celery**, então a tarefa `empurrar_atrasos_do_dia` (08:00, todo dia) passa a existir sozinha. Só reinicie à mão se o `docker ps` mostrar os dois com o tempo antigo (o worker não recarrega). Ela empurra as datas previstas dos cards a desenvolver que ficam atrás de um card atrasado em andamento. Para ver o que ela faria sem gravar: `python manage.py empurrar_atrasos` (com `--executar` grava). É idempotente: rodar duas vezes no mesmo dia não anda duas vezes. **Rode o ensaio no dia da publicação**, porque é o único passo que muda datas sozinho.
6. **Avisar quem vai esbarrar na trava de datas (RF2), logo depois do deploy.** O comando `avisar_datas_travadas` só existe na versão nova, então **não dá para rodá-lo antes de publicar**: `python manage.py avisar_datas_travadas --quando <dia>` faz o ensaio e conta as pessoas; com `--executar` envia o aviso. Rode uma vez só: não há controle de "já avisado". A trava vale desde o deploy, e o aviso sai minutos depois; publicar à noite faz o aviso chegar antes do expediente.
7. Montar o histórico de sprints (abaixo) e juntar os cards duplicados, se houver.
8. Avisar o time: card novo exige Solicitante, Contato, Prioridade, Área e Tipo, e as datas já salvas não mudam mais direto no card.
9. Limpeza: apague o CSV do servidor e do container, e remova do `authorized_keys` da VPS a chave usada só para o backup.

**Como foi em 15/12/2026:** `0083` com 232 -> 45 cadastros (45 projetos e 2.679 cards depois); 12 avisos de data enviados; histórico com 2.016 cards únicos e 2.436 fotos de sprint, com 1 par recusado (2076 -> 2217); `empurrar_atrasos` em ensaio com 0 cards.

### Publicar a Transformação Digital (versão 5.6.0)

O deploy só cria tabelas e a permissão. **Os cards da TD só mudam de lugar quando alguém roda o comando abaixo.** Até lá a tela abre vazia, com um aviso, e o projeto antigo segue funcionando na sprint.

1. Backup do banco. O comando não tem volta automática.
2. Conceder **Gerenciar a Transformação Digital** ao Líder TD, em Configurações. Nenhum cargo recebe sozinho; admin já tem.
3. Simular e ler o relatório inteiro:

```bash
# sem --aplicar só simula: faz tudo numa transação e a desfaz
python manage.py migrar_transformacao_digital --projeto ID --dono usuario --vinculo CARD_TD:CARD_DEV
python manage.py migrar_transformacao_digital --projeto ID --dono usuario --vinculo CARD_TD:CARD_DEV --aplicar
```

- `--dono` e `--segundo-dono` (opcionais) são quem recebe o aviso de demanda nova. Sem dono, o aviso vai para todos que têm a permissão.
- `--vinculo` liga o card da TD ao card dos devs, e pode repetir. **"Concluído" no quadro antigo vira Em Desenvolvimento**, porque lá queria dizer "especificação entregue"; sem vínculo, o card não consegue sair dessa etapa. Se os cards dos devs já tiverem terminado, ele segue sozinho para Homologação.
- "Parado por Pendências" volta para a etapa anterior, com bloqueio registrado.
- Uma coluna que o comando não conhece **para tudo**; decida com `--etapa CARD:ETAPA`.
- Nenhuma notificação é enviada, salvo a de "cards dos devs concluídos" de quem já for para Homologação.

4. Em **Etapas e regras**, escolher o **Contato da TD** (a pessoa precisa existir no Portal). Sem ele, nenhum card passa para os devs.
5. Conferir que o projeto **Sugestões** existe e não está arquivado: é a fila onde a passagem cria a demanda.
6. Conferir que o worker e o beat do Celery foram recriados no deploy: os lembretes ao Líder TD saem deles, todo dia às 8h05. **Na primeira manhã pode vir uma leva**, porque tudo que já está vencido avisa de uma vez; depois, só o que vencer.

Ensaiado em 30/12/2026 numa cópia do banco de desenvolvimento, com um card real e cinco criados para o ensaio. **Ainda não foi rodado em produção.**

### Montar o histórico de sprints dos cards antigos

```bash
# sem --aplicar só simula e mostra os números
python manage.py reconstruir_historico_sprints --revisao pares.csv
python manage.py reconstruir_historico_sprints --revisao pares.csv --aplicar
```

O CSV traz os pares confirmados à mão (`anterior_card`, `seguinte_card` e `MESMO_CARD`; só entram os marcados com "sim"). **Tem dados reais: leve ao servidor por fora do git e apague depois.** Dentro do container, o arquivo copiado com `docker cp` continua do `root` e o Django não o lê (`PermissionError`): libere a leitura com `docker exec -u root bwa_tech-backend-1 chmod 644 /tmp/pares.csv`, e apague o arquivo no fim. O comando recusa um par que contradiga uma ligação comprovada e não sobrescreve sem `--refazer`; as linhas gravadas pela própria virada nunca são apagadas.

### Juntar cards duplicados

```bash
# sem --executar só ensaia e mostra o texto do log
python manage.py juntar_cards_duplicados --par 2529:2517
python manage.py juntar_cards_duplicados --par 2529:2517 --executar
```

Cada `--par` é `CARD_QUE_FICA:CARD_DUPLICADO`, e **fica o mais novo**. O antigo vira uma linha no log do que fica (datas, status, dias úteis e cada linha do log dele) e é apagado. O comando só aceita cards do mesmo projeto, sprint, nome e responsável, e recusa apagar um duplicado que tenha score, anexo, pedido de feedback, de data ou de reabertura, evento, link ou comentário. **Apagar não tem volta e tira o card das métricas e do score de quem o fez:** rode sempre o ensaio antes. Isto **não** é o histórico de sprints: aquele liga o mesmo card em sprints seguidas; aqui os dois estão na mesma sprint. O CSV de revisão dos 67 grupos de nome repetido (`revisar_cards_duplicados.csv`) tem dados reais e fica fora do git.

### Feriados: não há mais o que sincronizar

O comando `sync_feriados_natal`, a tabela de cache e a variável
`FERIADOS_API_KEY` **foram removidos na v2.8.0**. Nunca funcionaram em produção:
a tabela tinha zero linhas, a chave nunca foi configurada e o comando só rodava
à mão — o cálculo caía num fallback de oito datas fixas, sem erro visível.

Hoje:

- **Nacionais** — calculados, inclusive Carnaval, Sexta-feira Santa e Corpus
  Christi. Nada a fazer, nenhuma rede envolvida.
- **Estaduais, municipais e recessos** — cadastrados pela interface, em
  **Configurações → Feriados**, por quem tem `manage_feriados`. Marcar "repete
  todo ano" dispensa o recadastro anual.

Para conferir o que o sistema considera feriado num intervalo:

```
GET /api/feriados/?inicio=2026-01-01&fim=2026-12-31
```

### Ligar as demandas de processos do Portal (5.4.0)

1. Publicar o Portal (backend) com as migrações e rodar `seed_permissoes_demandas_processos`.
2. No Portal, conceder `gestao_demandas_processos.tecnologia` ao usuário de serviço (o de `PORTAL_USERNAME`).
3. Publicar o BWA Tech. Não há variável nova.

Aba sem demandas quando deveria ter: conferir a permissão do usuário de serviço e as variáveis `PORTAL_*`. Sino sem aviso: conferir o Celery Beat.

### Forçar um deploy sem commit novo

Pela aba Actions do GitHub, executando o workflow de build manualmente.

### Restaurar o banco de produção

Há script para isso na VPS. Ele para backend, worker e beat, restaura e religa. **Confirme antes qual banco você está restaurando** — produção e o deploy manual local usam nomes de projeto Compose diferentes, e portanto conjuntos de volumes diferentes.

### Descobrir o que está no ar

O rodapé da tela de perfil mostra a versão da imagem em execução. No git, a tag correspondente aponta para o commit exato:

```bash
git show v2.6.10:VERSION
```

## 7. Dependências e impacto

| Se cair | O que para | O que continua |
| --- | --- | --- |
| Portal de chamados | Só a tela de Suporte | Todo o resto |
| Redis | Tempo real e todas as tarefas agendadas | Navegação e escrita normais |
| Postgres | Tudo | Nada |
| Volume de mídia (no worker) | Download de relatório | O resto |

## 8. Limitações conhecidas

- **Não há alerta automático de nada.** Nem erro, nem indisponibilidade, nem falha de tarefa. O que se sabe vem do log e de quem usa. O único e-mail automático do ecossistema é o do cron de backup.
- **O deploy não tem verificação de saúde**: imagem quebrada vai ao ar.
- **Não há teste no pipeline** — nem backend, nem frontend.
- **O frontend testa só lógica pura** (`vitest`, 63 testes em `lib/`, `npm test`). **Nenhuma tela é testada**, então regressão de interface aparece em produção — e o pipeline não roda teste algum, de qualquer forma.
- **Segredos estão no repositório**, e o deploy sobrescreve o `.env` da VPS com o do git a cada execução.
- **O script que sincroniza o banco de dev não está versionado** (está no `.gitignore`), apesar de o atalho que o chama afirmar o contrário. Num clone novo, ele quebra na hora.

## 9. Escalonamento

1. Confirme o alcance: é só uma tela ou o site inteiro? O `curl` direto no container separa as duas coisas em segundos.
2. Se for o site inteiro, reinicie **só o backend** antes de mexer em mais nada.
3. Cuidado na VPS: **há outros sistemas em produção na mesma máquina.** Não mexa em containers e volumes que não sejam do BWA Tech.
4. Para reverter, volte a imagem anterior. **Migração não volta sozinha** — confira no `CHANGELOG.md` se a versão teve migração antes de reverter.

## 10. Registro de incidentes

| Data | O que aconteceu | Causa | Conserto |
| --- | --- | --- | --- |
| 24/08/2026 | Site inteiro em 404 | Portal de chamados fora; espera de 90 s por pedido esgotou as instâncias | Timeouts curtos + disjuntor (v2.4.1 e v2.4.2) |
| 14/09/2026 | Chamados de Suporte pararam | O portal saiu da porta 3334 e passou a atender na padrão | `PORTAL_BASE_URL` para `https://api.bwa.global` (v2.6.7) |
| 19/10/2026 | BWA Tech fora do ar | A VPS reiniciou e `db` e `redis` não voltaram (sem `restart:` no compose); backend e worker ficaram em laço de reinício | `docker start bwa_tech-db-1 bwa_tech-redis-1` na hora; `restart: unless-stopped` nos dois em seguida (v2.7.2) — **a causa está corrigida** |
| 19/11/2026 | Login do BWA Tech no portal recusado com 429, de forma intermitente | O Portal v6 virou a produção com limite de login (10/min por e-mail, 60/min por IP); depois de um 429 o BWA Tech tentava logar de novo a cada pedido e realimentava o bloqueio | Espera depois do 429 e token em cache até perto do `exp` (v2.10.1). Rotas e formato dos chamados não mudaram |
