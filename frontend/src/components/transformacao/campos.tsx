import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { UserSelect } from '@/components/ui/user-select';
import { SeletorDeContato } from '@/components/CamposNovosCard';
import { cn } from '@/lib/utils';
import { contaDaPontuacao, emLista, guiaDaNota } from '@/lib/transformacao';
import { portalCatalogoService, type SolicitantesResposta } from '@/services/portalCatalogoService';
import type { Iniciativa } from '@/services/transformacaoService';
import { useEdicao } from './contextoDeEdicao';

type ChaveDeTexto = {
  [K in keyof Iniciativa]: Iniciativa[K] extends string | number | null ? K : never
}[keyof Iniciativa];

export function Campo({ campo, rotulo, falta, children, className }: {
  campo: string; rotulo: string; falta?: boolean; children: ReactNode; className?: string;
}) {
  const { faltam, erros } = useEdicao();
  const necessario = falta ?? faltam.has(campo);
  return (
    <div data-campo={campo} className={cn('space-y-1.5 rounded-[8px]', className)}>
      <Label className="flex flex-wrap items-center gap-x-2">
        {rotulo}
        {necessario && (
          <span className="text-[11px] font-semibold text-[#9a7400] dark:text-[#e0b93a]">
            necessário para avançar
          </span>
        )}
      </Label>
      {children}
      {erros[campo] && <p className="text-xs text-[var(--color-destructive)]">{erros[campo]}</p>}
    </div>
  );
}

/**
 * Texto em edição por cima do que está gravado. O rascunho só some quando o servidor
 * confirma, para o texto não piscar para o valor antigo entre o `blur` e a resposta;
 * se a gravação falhar, ele fica no campo.
 */
function useRascunho(gravado: string, enviar: (valor: string) => Promise<boolean> | null) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const emVoo = useRef<string | null>(null);

  const gravar = () => {
    if (rascunho === null || rascunho === emVoo.current) return;
    const envio = rascunho === gravado ? null : enviar(rascunho);
    if (!envio) return setRascunho(null);
    emVoo.current = rascunho;
    void envio.then((gravou) => {
      emVoo.current = null;
      if (gravou) setRascunho((atual) => (atual === rascunho ? null : atual));
    });
  };
  // Fechar o card com o cursor no campo desmonta sem `blur`: sem isto o texto se perdia.
  const aoSair = useRef(gravar);
  useEffect(() => { aoSair.current = gravar; });
  useEffect(() => () => aoSair.current(), []);
  return [rascunho ?? gravado, setRascunho, gravar] as const;
}

export function CampoTexto({ campo, rotulo, tipo = 'text', linhas, className, dica }: {
  campo: ChaveDeTexto; rotulo: string; tipo?: 'text' | 'number' | 'date' | 'url';
  linhas?: number; className?: string; dica?: string;
}) {
  const { ini, pode, salvar } = useEdicao();
  const [texto, setTexto, gravar] = useRascunho(String(ini[campo] ?? ''), (valor) => {
    // Nome vazio o servidor recusa; volta o que estava, em vez de deixar o campo em erro.
    if (campo === 'nome' && !valor.trim()) return null;
    return salvar({ [campo]: (tipo === 'number' || tipo === 'date') && valor === '' ? null : valor });
  });
  const props = {
    value: texto, disabled: !pode, placeholder: dica, onBlur: gravar,
    onChange: (e: { target: { value: string } }) => setTexto(e.target.value),
  };
  return (
    <Campo campo={campo} rotulo={rotulo} className={className}>
      {linhas
        ? <Textarea rows={linhas} {...props} />
        : <Input type={tipo} {...(tipo === 'number' ? { min: 0, step: 'any' } : {})} {...props} />}
    </Campo>
  );
}

export function CampoOpcao({ campo, rotulo, opcoes, numerico, className }: {
  campo: ChaveDeTexto; rotulo: string; opcoes: { value: string; label: string }[];
  numerico?: boolean; className?: string;
}) {
  const { ini, pode, salvar } = useEdicao();
  const valor = String(ini[campo] ?? '');
  // Valor de escala antiga (prioridade "Alta", área "Backend") continua legível.
  const nome = campo === 'prioridade' ? ini.prioridade_nome : valor;
  const lista = valor && !opcoes.some((o) => o.value === valor)
    ? [{ value: valor, label: `${nome} (antiga)` }, ...opcoes] : opcoes;
  return (
    <Campo campo={campo} rotulo={rotulo} className={className}>
      <FilterSelect options={lista} value={valor} disabled={!pode} placeholder="Selecionar"
        onChange={(v) => salvar({ [campo]: numerico ? (v ? Number(v) : null) : v })} />
    </Campo>
  );
}

export function CampoMultiplo({ campo, rotulo, opcoes, className }: {
  campo: 'tipos_retorno' | 'sistemas_envolvidos'; rotulo: string;
  opcoes: { value: string; label: string }[]; className?: string;
}) {
  const { ini, pode, salvar } = useEdicao();
  return (
    <Campo campo={campo} rotulo={rotulo} className={className}>
      <FilterSelect multiple options={opcoes} values={ini[campo]} disabled={!pode} placeholder="Selecionar"
        onValuesChange={(v) => salvar({ [campo]: v })} />
    </Campo>
  );
}

export function CampoPessoa({ campo, rotulo }: { campo: 'responsavel' | 'responsavel_tecnico'; rotulo: string }) {
  const { ini, usuarios, pode, salvar } = useEdicao();
  return (
    <Campo campo={campo} rotulo={rotulo}>
      <UserSelect users={usuarios} value={String(ini[campo] ?? '')} disabled={!pode}
        placeholder={ini[`${campo}_nome`] || 'Selecionar'}
        onChange={(v) => salvar({ [campo]: v ? Number(v) : null })} />
    </Campo>
  );
}

/** Nomes livres, separados por vírgula. */
export function CampoPontosFocais() {
  const { ini, pode, salvar } = useEdicao();
  const [texto, setTexto, gravar] = useRascunho(
    ini.pontos_focais.join(', '), (valor) => salvar({ pontos_focais: emLista(valor) }));
  return (
    <Campo campo="pontos_focais" rotulo="Pontos focais">
      <Input value={texto} disabled={!pode} placeholder="Nomes separados por vírgula"
        onChange={(e) => setTexto(e.target.value)} onBlur={gravar} />
    </Campo>
  );
}

export function SeletorDeSolicitante({ valor, nome, desabilitado, onChange }: {
  valor: string; nome?: string; desabilitado?: boolean; onChange: (id: string) => void;
}) {
  const [lista, setLista] = useState<SolicitantesResposta | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let ativo = true;
    portalCatalogoService.solicitantes()
      .then((r) => ativo && setLista(r)).catch(() => ativo && setFalhou(true));
    return () => { ativo = false; };
  }, []);
  const opcoes = [
    ...(lista?.gestao ?? []).map((o) => ({ value: o.id, label: o.nome, group: 'Gestão' })),
    ...(lista?.setores ?? []).map((o) => ({ value: o.id, label: o.nome, group: 'Setores' })),
  ];
  if (valor && !opcoes.some((o) => o.value === valor)) {
    opcoes.unshift({ value: valor, label: nome || valor, group: 'Atual' });
  }
  return (
    <>
      <FilterSelect options={opcoes} value={valor} onChange={onChange} clearable={false}
        disabled={desabilitado || !lista} searchPlaceholder="Buscar setor..."
        placeholder={lista ? 'Selecionar solicitante' : falhou ? 'Lista indisponível' : 'Carregando…'} />
      {falhou && (
        <p className="text-xs text-[var(--color-destructive)]">
          Não foi possível carregar os solicitantes. Tente reabrir.
        </p>
      )}
    </>
  );
}

export function CampoSolicitante() {
  const { ini, pode, salvar } = useEdicao();
  return (
    <Campo campo="solicitante_id" rotulo="Solicitante">
      <SeletorDeSolicitante valor={ini.solicitante_id} nome={ini.solicitante_nome} desabilitado={!pode}
        onChange={(v) => salvar({ solicitante_id: v })} />
    </Campo>
  );
}

export function CampoContato() {
  const { ini, pode, salvar } = useEdicao();
  return (
    <Campo campo="contato_id" rotulo="Contato">
      <SeletorDeContato valor={ini} desabilitado={!pode} limpavel={false}
        onEscolher={(c) => c && salvar({ contato_id: c.id })} />
    </Campo>
  );
}

function Notas({ campo, rotulo }: {
  campo: 'nota_valor' | 'nota_urgencia' | 'nota_risco'; rotulo: string;
}) {
  const { ini, pode, salvar, faltam } = useEdicao();
  return (
    <Campo campo={campo} rotulo={rotulo} falta={faltam.has('pontuacao') && ini[campo] === null}>
      <div role="group" aria-label={rotulo} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" disabled={!pode} aria-pressed={ini[campo] === n} title={guiaDaNota(campo, n)}
            onClick={() => salvar({ [campo]: n })}
            className={cn(
              'h-9 flex-1 rounded-md border text-sm font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              ini[campo] === n
                ? 'border-transparent bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'border-[var(--color-input)] bg-[var(--color-background)] hover:bg-[var(--color-accent)]',
            )}>
            {n}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-[var(--color-muted-foreground)]">{guiaDaNota(campo, ini[campo])}</p>
    </Campo>
  );
}

/** As cinco notas e a prioridade, iguais na Triagem e no card (RF-15 e RF-19). */
export function PainelDeNotas() {
  const { ini, config, faltam } = useEdicao();
  const o = config.opcoes;
  const nomeDaSugestao = o.prioridade.find((p) => p.value === ini.prioridade_sugerida)?.label;
  const faltaNota = faltam.has('pontuacao');
  return (
    <div data-campo="pontuacao" className="space-y-[16px] rounded-[8px]">
      <div className="grid items-start gap-4 sm:grid-cols-3">
        <Notas campo="nota_valor" rotulo="Valor" />
        <Notas campo="nota_urgencia" rotulo="Urgência" />
        <Notas campo="nota_risco" rotulo="Redução de risco" />
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-3">
        <div data-campo="esforco">
          <CampoOpcaoDeNota campo="esforco" rotulo="Esforço" falta={faltaNota && !ini.esforco} opcoes={o.esforco}
            ajuda="P leva dias, M e G semanas, GG meses. Confirme com a Tecnologia." />
        </div>
        <CampoOpcaoDeNota campo="confianca" rotulo="Confiança" falta={faltaNota && !ini.confianca} opcoes={o.confianca}
          ajuda="0,5 com número só informado, 0,8 com parte medida, 1,0 medido." />
        <div className="rounded-lg bg-[var(--color-muted)]/60 px-4 py-2">
          <div className="text-xs text-[var(--color-muted-foreground)]">Pontuação</div>
          <div aria-live="polite" className="text-2xl font-bold tabular-nums">
            {ini.pontuacao === null ? '—' : ini.pontuacao.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}
          </div>
          <div className="text-[11px] text-[var(--color-muted-foreground)]">
            {contaDaPontuacao(ini) || 'Preencha as cinco notas: (valor + urgência + risco) ÷ esforço × confiança'}
          </div>
        </div>
      </div>
      <CampoOpcao campo="prioridade" rotulo="Prioridade" opcoes={o.prioridade} className="sm:max-w-xs" />
      {ini.prioridade_automatica
        ? <p className="text-xs text-[var(--color-muted-foreground)]">Sugerida pelas notas. Ao trocar, a escolha manual passa a valer.</p>
        : ini.pontuacao !== null && ini.prioridade !== ini.prioridade_sugerida && (
          <p className="text-xs text-[var(--color-muted-foreground)]">Pelas notas, a sugestão seria {nomeDaSugestao}.</p>
        )}
    </div>
  );
}

function CampoOpcaoDeNota({ campo, rotulo, falta, opcoes, ajuda }: {
  campo: 'esforco' | 'confianca'; rotulo: string; falta: boolean; ajuda: string; opcoes: { value: string; label: string }[];
}) {
  const { ini, pode, salvar } = useEdicao();
  return (
    <Campo campo={campo} rotulo={rotulo} falta={falta}>
      <FilterSelect options={opcoes} value={ini[campo]} disabled={!pode} placeholder="Selecionar"
        onChange={(v) => salvar({ [campo]: v })} />
      <p className="text-[11px] text-[var(--color-muted-foreground)]">{ajuda}</p>
    </Campo>
  );
}
