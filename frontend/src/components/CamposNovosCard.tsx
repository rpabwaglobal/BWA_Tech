import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CampoDeData } from '@/lib/datasTravadas';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/filter-select';
import { cn } from '@/lib/utils';
import type { ValoresCamposNovos } from '@/lib/camposNovos';
import { solicitanteDoContato } from '@/lib/setorDoContato';
import {
  portalCatalogoService,
  type ContatoOpcao,
  type SolicitantesResposta,
} from '@/services/portalCatalogoService';

/**
 * Os campos que o RF1 (PRD de dez/2026) acrescenta ao card, exceto Prioridade,
 * Área e Tipo, que continuam nos selects de cada tela só com as opções novas:
 * Contato, Solicitante, as duas datas previstas e o Prazo para o Solicitante.
 *
 * Mora aqui para o formulário de card da Sprint e o do Projeto não divergirem.
 * Obrigatoriedade é decidida por QUEM CHAMA (`exige`): a regra depende da coluna
 * do card e do projeto ser de sistema, e o backend é quem a faz valer — aqui só
 * se marca o asterisco e o anel do campo vazio, igual aos outros campos.
 */
function Marca({ falta }: { falta: boolean }) {
  return (
    <span
      aria-hidden="true"
      title={falta ? 'Campo obrigatório não preenchido' : 'Campo obrigatório'}
      className={cn(
        'ml-0.5 align-middle leading-none',
        falta ? 'text-[1.2em] font-bold text-[#C79200]' : 'text-[var(--color-muted-foreground)]',
      )}
    >
      *
    </span>
  );
}

const anel = (falta: boolean) => cn('rounded-[8px]', falta && 'required-ring-blink');

/** Um erro de campo devolvido pelo backend (`{campo: ['mensagem']}`), já resolvido para texto. */
function Erro({ texto }: { texto?: string }) {
  return texto ? <p className="text-xs text-[var(--color-destructive)]">{texto}</p> : null;
}

export function CamposNovosCard({
  valores,
  onChange,
  exige,
  desabilitado,
  podeEditarPrazo,
  prazoJaGravado,
  piscarFaltantes,
  travadas = [],
  acaoDaData,
  erros,
  semDatasPrevistas = false,
}: {
  valores: ValoresCamposNovos;
  onChange: (parcial: Partial<ValoresCamposNovos>) => void;
  /** O card está numa situação em que Solicitante e Contato são obrigatórios. */
  exige: boolean;
  desabilitado?: boolean;
  /** Tem a permissão `edit_prazo_solicitante`. */
  podeEditarPrazo: boolean;
  /** O card já existe (já tem prazo gravado ou foi criado): sem a permissão, o prazo trava. */
  prazoJaGravado: boolean;
  /** Faz o anel vermelho piscar no campo obrigatório vazio. Só em card EXISTENTE (o
   *  "faltam dados" ao mover para uma coluna de trabalho): na criação, Área e
   *  Prioridade também são obrigatórias e mostram só o asterisco, e os campos
   *  novos seguem o mesmo padrão. */
  piscarFaltantes: boolean;
  /** Datas já salvas: aparecem travadas (RF2) e só mudam por pedido. */
  travadas?: CampoDeData[];
  /** O que mostrar sob uma data travada (cadeado, selo e botão de pedir). */
  acaoDaData?: (campo: CampoDeData) => ReactNode;
  erros?: Partial<Record<keyof ValoresCamposNovos, string>>;
  /** Esconde Início e Fim previstos: no encaixe (RF5) elas saem do modo escolhido. */
  semDatasPrevistas?: boolean;
}) {
  const [solicitantes, setSolicitantes] = useState<SolicitantesResposta | null>(null);
  const [falhaSolicitantes, setFalhaSolicitantes] = useState(false);

  useEffect(() => {
    let cancelado = false;
    portalCatalogoService
      .solicitantes()
      .then((r) => !cancelado && setSolicitantes(r))
      .catch(() => !cancelado && setFalhaSolicitantes(true));
    return () => {
      cancelado = true;
    };
  }, []);

  // Contato escolhido antes de a lista de solicitantes chegar: o setor dele espera aqui.
  // Guarda de quem é, para não preencher outro card aberto nesse meio-tempo.
  const aguardando = useRef<ContatoOpcao | null>(null);

  // Só a ESCOLHA preenche o Solicitante. Abrir um card não passa por aqui, então o que
  // está gravado fica; e depois de preenchido ele continua editável.
  const escolherContato = (c: ContatoOpcao | null) => {
    const setor = c && solicitantes ? solicitanteDoContato(c.setor, solicitantes.setores) : '';
    aguardando.current = solicitantes ? null : c;
    onChange({
      contato_id: c?.id ?? '',
      contato_nome: c?.nome ?? '',
      contato_setor: c?.setor ?? '',
      ...(setor && { solicitante_id: setor }),
    });
  };

  useEffect(() => {
    const c = aguardando.current;
    if (!solicitantes || !c) return;
    aguardando.current = null;
    const setor = solicitanteDoContato(c.setor, solicitantes.setores);
    if (setor && c.id === valores.contato_id) onChange({ solicitante_id: setor });
  }, [solicitantes, valores.contato_id, onChange]);

  const opcoesSolicitante = [
    ...(solicitantes?.gestao ?? []).map((o) => ({ value: o.id, label: o.nome, group: 'Gestão' })),
    ...(solicitantes?.setores ?? []).map((o) => ({ value: o.id, label: o.nome, group: 'Setores' })),
  ];

  const prazoTravado = prazoJaGravado && !podeEditarPrazo;

  return (
    <div className="space-y-[16px]">
      <div className="grid grid-cols-2 gap-[16px]">
        <div className="space-y-[8px]">
          <Label>
            Contato
            {exige && <Marca falta={!valores.contato_id} />}
          </Label>
          <div className={anel(piscarFaltantes && exige && !valores.contato_id)}>
            <SeletorDeContato
              valor={valores}
              onEscolher={escolherContato}
              desabilitado={desabilitado}
              limpavel={!exige}
            />
          </div>
          <Erro texto={erros?.contato_id} />
        </div>

        <div className="space-y-[8px]">
          <Label>
            Solicitante
            {exige && <Marca falta={!valores.solicitante_id} />}
          </Label>
          <div className={anel(piscarFaltantes && exige && !valores.solicitante_id)}>
            <FilterSelect
              options={opcoesSolicitante}
              value={valores.solicitante_id}
              onChange={(v) => onChange({ solicitante_id: v })}
              placeholder={solicitantes ? 'Selecionar solicitante' : 'Carregando…'}
              searchPlaceholder="Buscar setor..."
              clearable={!exige}
              disabled={desabilitado || !solicitantes}
            />
          </div>
          <Erro texto={erros?.solicitante_id} />
          {falhaSolicitantes && (
            <p className="text-xs text-[var(--color-destructive)]">
              Não foi possível carregar os solicitantes. Tente reabrir o formulário.
            </p>
          )}
          {solicitantes?.desatualizado && (
            <p className="text-xs text-[var(--color-muted-foreground)]">
              O Portal está fora do ar; esta é a última lista guardada.
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-[16px]">
        {/* Duas colunas, e o prazo numa linha própria: o rótulo "Prazo para o
            solicitante" é longo e quebrava ao lado de outro campo. */}
        {!semDatasPrevistas && (<>
        <div className="space-y-[8px]">
          <Label htmlFor="card-inicio-previsto">Início previsto</Label>
          <Input
            id="card-inicio-previsto"
            type="date"
            value={valores.data_inicio_prevista}
            onChange={(e) => onChange({ data_inicio_prevista: e.target.value })}
            disabled={desabilitado || travadas.includes('data_inicio_prevista')}
          />
          {acaoDaData?.('data_inicio_prevista')}
          <Erro texto={erros?.data_inicio_prevista} />
        </div>
        <div className="space-y-[8px]">
          <Label htmlFor="card-fim-previsto">Fim previsto</Label>
          <Input
            id="card-fim-previsto"
            type="date"
            value={valores.data_fim_prevista}
            onChange={(e) => onChange({ data_fim_prevista: e.target.value })}
            disabled={desabilitado || travadas.includes('data_fim_prevista')}
          />
          {acaoDaData?.('data_fim_prevista')}
          <Erro texto={erros?.data_fim_prevista} />
        </div>
        </>)}
        <div className="col-span-2 space-y-[8px]">
          <Label htmlFor="card-prazo-solicitante">Prazo para o solicitante</Label>
          <Input
            id="card-prazo-solicitante"
            type="date"
            value={valores.prazo_solicitante}
            onChange={(e) => onChange({ prazo_solicitante: e.target.value })}
            disabled={desabilitado || prazoTravado}
          />
          {prazoTravado && (
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Só quem tem permissão altera o prazo depois que o card foi criado.
            </p>
          )}
          <Erro texto={erros?.prazo_solicitante} />
        </div>
      </div>
    </div>
  );
}

/**
 * Busca de colaborador do Portal: o texto digitado vai ao backend (que filtra a
 * lista inteira em memória, sem acento e por todas as palavras) com um atraso
 * curto, e a lista mostra "nome · setor". O contato já salvo é exibido pelo nome
 * guardado no card, então o campo continua legível com o Portal fora do ar.
 */
export function SeletorDeContato({
  valor,
  onEscolher,
  desabilitado,
  limpavel,
}: {
  valor: Pick<ValoresCamposNovos, 'contato_id' | 'contato_nome' | 'contato_setor'>;
  onEscolher: (c: ContatoOpcao | null) => void;
  desabilitado?: boolean;
  limpavel: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [itens, setItens] = useState<ContatoOpcao[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [falha, setFalha] = useState('');
  const [desatualizado, setDesatualizado] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  // Só a ÚLTIMA busca vale: digitar rápido não pode deixar a resposta velha por cima.
  const pedido = useRef(0);

  useEffect(() => {
    if (!aberto) return;
    const meu = ++pedido.current;
    const t = window.setTimeout(() => {
      setCarregando(true);
      portalCatalogoService
        .contatos(busca.trim(), 20)
        .then((r) => {
          if (meu !== pedido.current) return;
          setItens(r.itens);
          setTotal(r.total);
          setDesatualizado(r.desatualizado);
          setFalha('');
        })
        .catch(() => {
          if (meu !== pedido.current) return;
          setFalha('Não foi possível consultar os colaboradores agora.');
        })
        .finally(() => meu === pedido.current && setCarregando(false));
    }, 250);
    return () => window.clearTimeout(t);
  }, [aberto, busca]);

  // Próxima página, quando a lista é rolada até o fim. O servidor filtra uma lista
  // que já está em memória, então cada página é barata; o que se evita é baixar os
  // 600+ colaboradores de uma vez. `pedido` descarta a resposta se a busca mudou.
  const carregarMais = () => {
    if (carregandoMais || carregando || itens.length >= total) return;
    const meu = pedido.current;
    setCarregandoMais(true);
    portalCatalogoService
      .contatos(busca.trim(), 20, itens.length)
      .then((r) => {
        if (meu !== pedido.current) return;
        setItens((atuais) => {
          const jaTem = new Set(atuais.map((c) => c.id));
          return [...atuais, ...r.itens.filter((c) => !jaTem.has(c.id))];
        });
        setTotal(r.total);
      })
      .catch(() => {
        if (meu !== pedido.current) return;
        setFalha('Não foi possível carregar mais colaboradores.');
      })
      .finally(() => setCarregandoMais(false));
  };

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const rotulo = valor.contato_id
    ? `${valor.contato_nome || valor.contato_id}${valor.contato_setor ? ` · ${valor.contato_setor}` : ''}`
    : '';

  return (
    <div ref={raiz} className="relative w-full">
      <button
        type="button"
        disabled={desabilitado}
        onClick={() => setAberto((a) => !a)}
        className="flex h-[40px] w-full items-center justify-between rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={cn('truncate', !rotulo && 'text-[var(--color-muted-foreground)]')}>
          {rotulo || 'Buscar colaborador'}
        </span>
        {limpavel && rotulo && !desabilitado && (
          <span
            role="button"
            aria-label="Limpar contato"
            className="ml-2 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            onClick={(e) => {
              e.stopPropagation();
              onEscolher(null);
            }}
          >
            ×
          </span>
        )}
      </button>

      {aberto && (
        <div className="absolute z-50 mt-1 flex max-h-[300px] w-full flex-col overflow-hidden rounded-[8px] border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg">
          <div className="border-b border-[var(--color-border)] p-2">
            <Input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Digite o nome..."
              className="h-9"
            />
          </div>
          <div
            className="flex-1 overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) carregarMais();
            }}
          >
            {falha ? (
              <div className="p-4 text-center text-sm text-[var(--color-destructive)]">{falha}</div>
            ) : carregando && itens.length === 0 ? (
              <div className="p-4 text-center text-sm text-[var(--color-muted-foreground)]">Buscando…</div>
            ) : itens.length === 0 ? (
              <div className="p-4 text-center text-sm text-[var(--color-muted-foreground)]">
                Nenhum colaborador encontrado
              </div>
            ) : (
              itens.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onEscolher(c);
                    setAberto(false);
                    setBusca('');
                  }}
                  className={cn(
                    'flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--color-accent)]',
                    c.id === valor.contato_id && 'bg-[var(--color-accent)]',
                  )}
                >
                  <span className="truncate">{c.nome}</span>
                  {c.setor && (
                    <span className="shrink-0 text-xs text-[var(--color-muted-foreground)]">· {c.setor}</span>
                  )}
                </button>
              ))
            )}
            {total > itens.length && (
              <div className="p-2 text-center text-xs text-[var(--color-muted-foreground)]">
                {carregandoMais ? 'Carregando…' : `Role para ver mais (${itens.length} de ${total})`}
              </div>
            )}
            {desatualizado && (
              <div className="p-2 text-center text-xs text-[var(--color-muted-foreground)]">
                O Portal está fora do ar; esta é a última lista guardada.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
