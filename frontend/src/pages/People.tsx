import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { ROUTES } from '@/routes';
import { retornoPara } from '@/lib/voltar';
import { executaOTrabalho, participaDoTrabalho, userService, type User } from '@/services/userService';
import { projectService, type ProjetoComDonos } from '@/services/projectService';
import { EditarDonosDaPessoaDialog } from '@/components/EditarDonosDaPessoaDialog';
import { ProjetosSemDonoTabela } from '@/components/ProjetosSemDonoTabela';
import { projetoIncompleto } from '@/lib/donosProjeto';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Crown, Loader2, Pencil, Plus, Search, Settings, ShieldCheck, Users as UsersIcon } from 'lucide-react';
import { getCargoLabel, listarSetoresDoUsuario } from '@/lib/catalog-style';

function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/).filter(Boolean);
  if (p.length === 0) return '?';
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return `${p[0][0]}${p[p.length - 1][0]}`.toUpperCase();
}
function displayName(u: User): string {
  const nome = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim();
  return nome || u.username;
}

type ProjetosDaPessoa = { dono: string[]; segundo: string[] };
const SEM_PROJETOS: ProjetosDaPessoa = { dono: [], segundo: [] };

/** Quantos projetos sem Dono aparecem pelo nome antes de virar "e mais N". */
const MAX_SEM_DONO_NOMEADOS = 8;

/** Cor estável do avatar a partir do nome: a mesma pessoa sempre sai com a mesma
 * cor, e quem não tem foto deixa de ser uma fila de círculos cinza. Em HSL com
 * transparência, para continuar legível no tema claro e no escuro. */
function corDoAvatar(nome: string): { backgroundColor: string; color: string } {
  let h = 0;
  for (const ch of nome) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return { backgroundColor: `hsl(${h} 65% 50% / 0.18)`, color: `hsl(${h} 55% 42%)` };
}

/** Uma linha da tabela. `user` é nulo para quem é dono de projeto mas não vem em
 * `/users/` (ver `pessoas`). */
type PessoaLinha = { id: number | string; nome: string; user: User | null; executa: boolean };

type Visao = 'pessoas' | 'sem_dono';
type QuemMostrar = 'executam' | 'todos';

/**
 * Pessoas e os projetos de que cada uma é Dono ou Segundo dono (PRD RF13).
 *
 * Duas visões. "Pessoas" é a tabela por pessoa. "Projetos sem dono" existe
 * porque a tabela por pessoa não tem como mostrar um projeto que não tem pessoa;
 * nela entra o projeto a que falta o Dono OU o Segundo dono (`projetoIncompleto`).
 *
 * A lista abre só com quem EXECUTA o trabalho (`executa_o_trabalho`: participa e
 * não supervisiona as prioridades), porque são essas as pessoas que recebem
 * projeto no dia a dia; "Todos" traz também quem supervisiona, inclusive o admin.
 * O admin entra no "Todos" de propósito: ele pode ser dono (a tabela do PRD tem
 * projetos no nome de uma conta admin) e, se a tela o escondesse, esses donos
 * simplesmente não apareceriam em lugar nenhum. O corte vem de um campo do
 * servidor, e não do nome do cargo (cargo é dado de catálogo; autorização é
 * permissão); o admin sai do padrão porque supervisiona, não por ser "admin".
 *
 * O Editar de cada linha só existe para quem tem `manage_donos_projeto`. A
 * gestão de cargos, setores e permissões continua em Configurações.
 */
export default function People() {
  const navigate = useNavigate();
  const { user } = useAuth();
  // Botao 'Gerenciar usuarios' aparece para quem administra usuarios.
  const canManage = hasPermission(user, 'manage_users');
  // Dono e Segundo dono dos projetos (RF13): só quem tem a permissão edita.
  const podeDefinirDonos = hasPermission(user, 'manage_donos_projeto');

  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filtroProjeto, setFiltroProjeto] = useState('');
  const [projetos, setProjetos] = useState<ProjetoComDonos[]>([]);
  const [editando, setEditando] = useState<{ id: number; nome: string } | null>(null);
  const [visao, setVisao] = useState<Visao>('pessoas');
  const [quemMostrar, setQuemMostrar] = useState<QuemMostrar>('executam');

  useEffect(() => {
    let mounted = true;
    // `loading` já nasce true: não precisa ligar de novo aqui.
    userService
      .getAll()
      .then((list) => mounted && setUsers(list))
      .catch(() => mounted && setError('Não foi possível carregar a equipe.'))
      .finally(() => mounted && setLoading(false));
    // Os donos são o assunto da tela, mas a lista de pessoas continua útil sem eles.
    projectService
      .getDonos()
      .then((list) => mounted && setProjetos(list))
      .catch(() => mounted && setError('Não foi possível carregar os donos dos projetos.'));
    return () => {
      mounted = false;
    };
  }, []);

  // De quais projetos cada pessoa é Dono e de quais é Segundo dono.
  const projetosPorPessoa = useMemo(() => {
    const mapa = new Map<string, ProjetosDaPessoa>();
    const entrada = (id: number) => {
      const chave = String(id);
      const e = mapa.get(chave) ?? { dono: [], segundo: [] };
      mapa.set(chave, e);
      return e;
    };
    for (const p of projetos) {
      if (p.dono) entrada(p.dono).dono.push(p.nome);
      if (p.segundo_dono) entrada(p.segundo_dono).segundo.push(p.nome);
    }
    for (const e of mapa.values()) {
      e.dono.sort((a, b) => a.localeCompare(b, 'pt-BR'));
      e.segundo.sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }
    return mapa;
  }, [projetos]);

  const opcoesProjeto = useMemo(
    () =>
      [...projetos]
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        .map((p) => ({ value: p.nome, label: p.nome })),
    [projetos],
  );

  // Falta o Dono OU o Segundo dono. O mesmo critério da visão "Projetos sem dono".
  const semDono = useMemo(
    () => projetos.filter(projetoIncompleto).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [projetos],
  );

  // Quem aparece na tela: quem participa do trabalho e tem conta ativa, MAIS toda
  // pessoa que é dona de algum projeto mesmo sem vir em `/users/`. A listagem de
  // usuários exclui contas admin de propósito; se a tela dependesse só dela, o
  // projeto de uma conta admin teria dono e ninguém o veria (a tabela do PRD tem
  // projetos no nome de uma). Essas pessoas entram a partir dos próprios dados
  // dos donos e contam como quem não executa: só aparecem em "Todos", na busca
  // ou no filtro de projeto. O seletor de pessoas do resto do sistema esconde o
  // admin, e este não é o mesmo caso: lá a pergunta é "quem pode ser responsável
  // de um card", aqui é "quem é dono de quê".
  const pessoas = useMemo<PessoaLinha[]>(() => {
    const lista: PessoaLinha[] = users
      .filter((u) => participaDoTrabalho(u) && u.is_active !== false)
      .map((u) => ({ id: u.id, nome: displayName(u), user: u, executa: executaOTrabalho(u) }));
    const mostradas = new Set(lista.map((l) => String(l.id)));
    const extras = new Map<string, string>();
    for (const p of projetos) {
      if (p.dono && p.dono_name && !mostradas.has(String(p.dono))) extras.set(String(p.dono), p.dono_name);
      if (p.segundo_dono && p.segundo_dono_name && !mostradas.has(String(p.segundo_dono))) {
        extras.set(String(p.segundo_dono), p.segundo_dono_name);
      }
    }
    for (const [id, nome] of extras) lista.push({ id, nome, user: null, executa: false });
    return lista;
  }, [users, projetos]);
  const totalExecutam = useMemo(() => pessoas.filter((l) => l.executa).length, [pessoas]);

  const linhas = useMemo(() => {
    const q = search.trim().toLowerCase();
    // O corte "só quem executa" vale para a listagem padrão. Com busca ou projeto
    // escolhido a pergunta é outra ("onde está fulano?", "quem é dono deste
    // projeto?"), e esconder o supervisor que é dono daria uma resposta errada.
    const aplicaCorte = quemMostrar === 'executam' && !q && !filtroProjeto;
    return pessoas
      .filter((l) => !aplicaCorte || l.executa)
      .filter((l) => {
        const meus = projetosPorPessoa.get(String(l.id)) ?? SEM_PROJETOS;
        const todos = [...meus.dono, ...meus.segundo];
        if (filtroProjeto && !todos.includes(filtroProjeto)) return false;
        if (!q) return true;
        if (`${l.nome} ${l.user?.username ?? ''} ${l.user?.email ?? ''}`.toLowerCase().includes(q)) return true;
        // "Busca por pessoa ou projeto" (PRD): achar o projeto traz seus donos.
        return todos.some((nome) => nome.toLowerCase().includes(q));
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [pessoas, search, filtroProjeto, quemMostrar, projetosPorPessoa]);

  return (
    // Pessoa e Carga têm largura fixa, então o espaço que sobra vai para os chips
    // (menos quebra de linha) e não abre vazio entre as colunas. O teto de 1680px
    // só protege monitor muito largo: lá os chips ficariam soltos no meio da célula.
    // Um teto menor (1240px) já foi tentado e deixou uma faixa vazia à direita.
    <div className="max-w-[1680px] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-[var(--color-foreground)]">
            <UsersIcon className="h-6 w-6" /> Pessoas
          </h1>
          <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
            Dono e segundo dono de cada projeto.{' '}
            {podeDefinirDonos
              ? 'Você pode editar.'
              : 'Só quem tem permissão para gerenciar os donos edita.'}
            {canManage ? ' Cargos, setores e permissões ficam em Configurações.' : ''}
          </p>
        </div>
      </div>

      {/* Uma barra só: abas e corte à esquerda, busca, filtro e atalho à direita.
          Em duas linhas sobrava um vazio no meio de cada uma. */}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={visao} onValueChange={(v) => setVisao(v as Visao)}>
          <TabsList>
            <TabsTrigger value="pessoas">Pessoas</TabsTrigger>
            <TabsTrigger value="sem_dono">
              Projetos sem dono{!loading ? ` (${semDono.length})` : ''}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {visao === 'pessoas' && (
          <Tabs value={quemMostrar} onValueChange={(v) => setQuemMostrar(v as QuemMostrar)}>
            <TabsList>
              <TabsTrigger
                value="executam"
                title="Quem executa o trabalho. Fica de fora quem supervisiona as prioridades (supervisores e gestores)."
              >
                Quem executa{!loading ? ` (${totalExecutam})` : ''}
              </TabsTrigger>
              <TabsTrigger value="todos" title="Inclui também quem supervisiona as prioridades.">
                Todos{!loading ? ` (${pessoas.length})` : ''}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted-foreground)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={visao === 'pessoas' ? 'Buscar pessoa ou projeto' : 'Buscar projeto'}
              className="pl-9"
            />
          </div>
          {visao === 'pessoas' && (
            <FilterSelect
              options={opcoesProjeto}
              value={filtroProjeto}
              onChange={setFiltroProjeto}
              placeholder="Projeto: Todos"
              searchPlaceholder="Buscar projeto..."
              className="w-[220px]"
            />
          )}
          {canManage && (
            <Button variant="outline" className="gap-2" onClick={() => navigate('/configuracoes?tab=usuarios', { state: retornoPara(ROUTES.pessoas, 'Pessoas') })}>
              <Settings className="h-4 w-4" /> Gerenciar usuários
            </Button>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-[var(--color-destructive)]">{error}</p>}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--color-muted-foreground)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
        </div>
      ) : visao === 'sem_dono' ? (
        <Card>
          <CardContent className="p-0">
            <ProjetosSemDonoTabela
              projetos={projetos}
              users={users}
              podeEditar={podeDefinirDonos}
              busca={search}
              onChange={setProjetos}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            {linhas.length === 0 ? (
              <p className="py-16 text-center text-sm text-[var(--color-muted-foreground)]">
                {filtroProjeto
                  ? 'Este projeto ainda não tem Dono nem Segundo dono.'
                  : 'Nenhuma pessoa encontrada.'}
              </p>
            ) : (
              <>
              {/* Faixa acima da tabela: quantas pessoas aparecem e a legenda dos
                  chips, para quem lê a tabela pela primeira vez não ter que adivinhar. */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-3 py-2 text-xs text-[var(--color-muted-foreground)]">
                <span>
                  {linhas.length === 1 ? '1 pessoa' : `${linhas.length} pessoas`}
                </span>
                <span className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <ChipDeProjeto nome="Dono" tom="dono" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ChipDeProjeto nome="Segundo dono" tom="segundo" />
                  </span>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] table-fixed text-sm">
                  <thead>
                    <tr
                      className="text-left text-xs font-semibold uppercase tracking-wide text-[var(--color-primary)]"
                      style={{ backgroundColor: 'color-mix(in srgb, var(--color-primary) 8%, transparent)' }}
                    >
                      <th className="w-[210px] px-3 py-2.5">Pessoa</th>
                      <th
                        className="w-[190px] px-3 py-2.5"
                        title="Um quadrado por projeto: forte para Dono, claro para Segundo dono."
                      >
                        Carga
                      </th>
                      <th className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Crown className="h-3.5 w-3.5" /> Dono de
                        </span>
                      </th>
                      <th className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck className="h-3.5 w-3.5" /> Segundo dono de
                        </span>
                      </th>
                      {podeDefinirDonos && <th className="w-[56px] px-2 py-2.5" aria-label="Ações" />}
                    </tr>
                  </thead>
                  <tbody>
                    {linhas.map((l) => {
                      const u = l.user;
                      const meus = projetosPorPessoa.get(String(l.id)) ?? SEM_PROJETOS;
                      const detalhe = u
                        ? [getCargoLabel(u.role) || u.role_display, ...listarSetoresDoUsuario(u).map((s) => s.nome)]
                            .filter(Boolean)
                            .join(' · ')
                        : '';
                      return (
                        <tr
                          key={l.id}
                          className="border-t border-[var(--color-border)] align-middle transition-colors hover:bg-[var(--color-muted)]/50"
                        >
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <Avatar className="h-9 w-9 shrink-0">
                                {u?.profile_picture_url ? <AvatarImage src={u.profile_picture_url} alt={l.nome} /> : null}
                                <AvatarFallback className="text-xs font-semibold" style={corDoAvatar(l.nome)}>
                                  {iniciais(l.nome)}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[var(--color-foreground)]">{l.nome}</p>
                                {detalhe && (
                                  <p className="truncate text-xs text-[var(--color-muted-foreground)]" title={detalhe}>
                                    {detalhe}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <CargaDaPessoa dono={meus.dono.length} segundo={meus.segundo.length} />
                          </td>
                          <td className="px-3 py-3">
                            <ChipsDeProjeto
                              nomes={meus.dono}
                              destaque={filtroProjeto}
                              tom="dono"
                              onAtribuir={podeDefinirDonos ? () => setEditando({ id: Number(l.id), nome: l.nome }) : undefined}
                            />
                          </td>
                          <td className="px-3 py-3">
                            <ChipsDeProjeto
                              nomes={meus.segundo}
                              destaque={filtroProjeto}
                              tom="segundo"
                              onAtribuir={podeDefinirDonos ? () => setEditando({ id: Number(l.id), nome: l.nome }) : undefined}
                            />
                          </td>
                          {podeDefinirDonos && (
                            <td className="px-2 py-3 text-right">
                              <Button
                                variant="outline"
                                className="h-9 w-9 p-0"
                                title={`Editar os projetos de ${l.nome}`}
                                aria-label={`Editar os projetos de ${l.nome}`}
                                onClick={() => setEditando({ id: Number(l.id), nome: l.nome })}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {podeDefinirDonos && (
              <div className="space-y-1 border-t border-[var(--color-border)] px-4 py-3 text-xs text-[var(--color-muted-foreground)]">
                <p>
                  Para trocar o dono ou o segundo dono, use Editar na pessoa. Cada projeto tem um único dono e um
                  único segundo dono.
                </p>
                {semDono.length > 0 && (
                  <p title={semDono.map((p) => p.nome).join(', ')}>
                    {semDono.length === 1
                      ? '1 projeto sem Dono ou Segundo dono'
                      : `${semDono.length} projetos sem Dono ou Segundo dono`}
                    :{' '}
                    {semDono.slice(0, MAX_SEM_DONO_NOMEADOS).map((p) => p.nome).join(', ')}
                    {semDono.length > MAX_SEM_DONO_NOMEADOS ? ` e mais ${semDono.length - MAX_SEM_DONO_NOMEADOS}` : ''}.{' '}
                    <button
                      type="button"
                      className="font-medium text-[var(--color-primary)] hover:underline"
                      onClick={() => setVisao('sem_dono')}
                    >
                      Ver projetos sem dono
                    </button>
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {podeDefinirDonos && (
        <EditarDonosDaPessoaDialog
          open={editando !== null}
          onClose={() => setEditando(null)}
          pessoa={editando}
          projetos={projetos}
          onSaved={setProjetos}
        />
      )}
    </div>
  );
}

/** Um chip de projeto. O Dono é cheio e roxo, com coroa; o Segundo dono é só
 * contorno, com escudo: dá para distinguir os dois de relance, sem ler a coluna. */
function ChipDeProjeto({ nome, tom, destacado = false }: { nome: string; tom: 'dono' | 'segundo'; destacado?: boolean }) {
  const Icone = tom === 'dono' ? Crown : ShieldCheck;
  const estilo =
    tom === 'dono'
      ? {
          backgroundColor: 'color-mix(in srgb, var(--color-primary) 14%, transparent)',
          color: 'var(--color-primary)',
          borderColor: 'color-mix(in srgb, var(--color-primary) 28%, transparent)',
        }
      : { backgroundColor: 'transparent', color: 'var(--color-foreground)', borderColor: 'var(--color-border)' };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${
        destacado ? 'ring-2 ring-[var(--color-primary)] ring-offset-1 ring-offset-[var(--color-background)]' : ''
      }`}
      style={estilo}
    >
      <Icone className={`h-3 w-3 shrink-0 ${tom === 'segundo' ? 'text-[var(--color-muted-foreground)]' : ''}`} />
      {nome}
    </span>
  );
}

/** Projetos de uma pessoa em um dos papéis. Sem nenhum, um traço, como no PRD.
 * Mostra TODOS, sem "+N": a linha cresce com os chips e quebra de linha, porque
 * esconder projeto atrás de um clique fazia a tabela responder "de que é fulano
 * dono?" só pela metade. */
function ChipsDeProjeto({
  nomes,
  destaque,
  tom,
  onAtribuir,
}: {
  nomes: string[];
  /** Projeto escolhido no filtro: aparece com contorno para não se perder entre os outros. */
  destaque: string;
  tom: 'dono' | 'segundo';
  /** Quando existe (quem pode editar), a célula vazia vira um convite a atribuir
   * projeto, em vez de um traço mudo. Sem permissão, continua o traço. */
  onAtribuir?: () => void;
}) {
  if (nomes.length === 0) {
    if (!onAtribuir) return <span className="text-[var(--color-muted-foreground)]">–</span>;
    return (
      <button
        type="button"
        onClick={onAtribuir}
        className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--color-border)] px-3 py-1 text-xs text-[var(--color-muted-foreground)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
      >
        <Plus className="h-3 w-3" /> Atribuir projeto
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {nomes.map((nome) => (
        <ChipDeProjeto key={nome} nome={nome} tom={tom} destacado={nome === destaque} />
      ))}
    </div>
  );
}

/** Carga de trabalho em quadradinhos: um por projeto, forte para Dono e claro para
 * Segundo dono. Mostra de relance quem está cheio e quem está livre, sem número.
 * A coluna comporta 12 quadrados numa linha só (hoje o maior é 9); passando disso
 * a fileira quebra em vez de vazar para a coluna ao lado.
 * Quem não tem projeto nenhum fica com um traço (e não com uma fileira vazia). */
function CargaDaPessoa({ dono, segundo }: { dono: number; segundo: number }) {
  if (dono + segundo === 0) return <span className="text-[var(--color-muted-foreground)]">–</span>;
  const descricao = `${dono} como Dono · ${segundo} como Segundo dono`;
  return (
    <div className="flex max-w-[164px] flex-wrap gap-1" title={descricao} aria-label={descricao} role="img">
      {Array.from({ length: dono }, (_, i) => (
        <span key={`d${i}`} className="h-2.5 w-2.5 rounded-[3px] bg-[var(--color-primary)]" />
      ))}
      {Array.from({ length: segundo }, (_, i) => (
        <span
          key={`s${i}`}
          className="h-2.5 w-2.5 rounded-[3px]"
          style={{ backgroundColor: 'color-mix(in srgb, var(--color-primary) 28%, transparent)' }}
        />
      ))}
    </div>
  );
}
