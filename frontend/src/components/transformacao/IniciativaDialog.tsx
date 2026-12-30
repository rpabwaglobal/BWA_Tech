import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bug, Check, Clock, ExternalLink, Lock, LockOpen, RotateCcw, X } from 'lucide-react';
import { CardAnexosSection } from '@/components/CardAnexosSection';
import { CardLogsModal } from '@/components/CardLogsModal';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ENTRADA, ESPECIFICACAO, HOMOLOGACAO, INVIABILIZADO, PASSAGEM, TRIAGEM, camposQueFaltam, dataBr, dias, hojeIso, textoDaRevisao, textoDoDesvio } from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/routes';
import { cardService } from '@/services/cardService';
import {
  transformacaoService, type AbaDoCard, type ConfiguracaoTD, type Exigencia, type Iniciativa,
} from '@/services/transformacaoService';
import type { User } from '@/services/userService';
import {
  Campo, CampoContato, CampoMultiplo, CampoOpcao, CampoPessoa, CampoPontosFocais, CampoSolicitante,
  CampoTexto, PainelDeNotas,
} from './campos';
import { useEdicao } from './contextoDeEdicao';
import { pilula, tomDaRevisao } from './tons';
import { ProvedorDeEdicao, type SalvarTD } from './ProvedorDeEdicao';

export type AcaoNoCard = (acao: () => Promise<Iniciativa>) => Promise<boolean>;
export type FocoNoCard = { aba: AbaDoCard; campo: string } | null;

const ABAS: { id: AbaDoCard; nome: string }[] = [
  { id: 'resumo', nome: 'Resumo' }, { id: 'valor', nome: 'Valor e prioridade' },
  { id: 'descoberta', nome: 'Descoberta' }, { id: 'entrega', nome: 'Entrega' },
];

/** O card da TD: trilha de etapas, "Próxima etapa" e as quatro abas (RF-07, RF-10 e RF-11). */
export function IniciativaDialog({ ini, config, usuarios, aba, setAba, foco, versao, aviso, salvar, agir, mover, bloquear, corrigir, fechar }: {
  ini: Iniciativa; config: ConfiguracaoTD; usuarios: User[];
  aba: AbaDoCard; setAba: (aba: AbaDoCard) => void; foco: FocoNoCard;
  /** Sobe a cada gravação: é o sinal para a timeline aberta reler. */
  versao: number;
  /** Erro da última ação: o da página fica atrás do modal. */
  aviso: ReactNode;
  salvar: SalvarTD; agir: AcaoNoCard;
  mover: (ini: Iniciativa, destino: string) => void; bloquear: (ini: Iniciativa) => void;
  corrigir: (ini: Iniciativa) => void;
  fechar: () => void;
}) {
  const [timeline, setTimeline] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);
  const pode = config.pode_editar && !ini.inviabilizacao;
  const faltam = camposQueFaltam(ini.proxima?.exigencias);

  const destacar = useCallback((campo: string) => {
    // Depois da troca de aba: o campo só existe quando a aba dele está montada.
    window.setTimeout(() => {
      const no = corpo.current?.querySelector<HTMLElement>(`[data-campo="${campo}"]`);
      if (!no) return;
      no.scrollIntoView({ block: 'center', behavior: 'smooth' });
      no.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true });
      no.classList.add('required-ring-blink');
      window.setTimeout(() => no.classList.remove('required-ring-blink'), 2500);
    }, 60);
  }, []);
  useEffect(() => { if (foco) destacar(foco.campo); }, [foco, destacar]);
  const irPara = (onde: AbaDoCard | '', campo: string) => {
    if (onde) setAba(onde);
    destacar(campo);
  };

  const faltasDaAba = (id: AbaDoCard) => (ini.proxima?.exigencias ?? []).filter((e) => !e.ok && e.aba === id).length;

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && fechar()}
        containerClassName={cn('max-w-4xl', timeline && 'xl:left-[calc(50%-244px)]')}>
        <DialogContent onClose={fechar}>
          <div ref={corpo} className="space-y-[20px]">
            <DialogHeader>
              <DialogTitle className="pr-8">{ini.nome}</DialogTitle>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-muted-foreground)]">
                <span>#{ini.id}</span>
                <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{dias(ini.dias_na_etapa)} em {ini.etapa_nome}</span>
                <button type="button" className="font-medium text-[var(--color-foreground)] underline-offset-4 hover:underline"
                  onClick={() => setTimeline(true)}>Timeline</button>
              </div>
            </DialogHeader>

            {aviso}
            <Trilha ini={ini} config={config} />

            {ini.inviabilizacao && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-muted)]/60 p-4 text-sm">
                <div>
                  <b>Inviabilizado:</b> {ini.inviabilizacao.motivo_nome || 'motivo não registrado'}
                  {ini.inviabilizacao.observacao && <p className="mt-1 text-[var(--color-muted-foreground)]">{ini.inviabilizacao.observacao}</p>}
                </div>
                {config.pode_editar && (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => mover(ini, ENTRADA)}>
                    <RotateCcw className="h-3.5 w-3.5" />Reabrir na Entrada
                  </Button>
                )}
              </div>
            )}

            {ini.bloqueio && (
              <div data-campo="bloqueio" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-100 p-4 text-sm text-red-900 dark:bg-red-950/50 dark:text-red-100">
                <div>
                  <b className="inline-flex items-center gap-1.5"><Lock className="h-4 w-4" />Bloqueado há {dias(ini.bloqueio.dias)}</b>, esperando {ini.bloqueio.de_quem}
                  <p className="mt-1">{ini.bloqueio.motivo}</p>
                </div>
                {pode && (
                  <Button size="sm" variant="outline" className="gap-1.5 text-[var(--color-foreground)]"
                    onClick={() => void agir(() => transformacaoService.desbloquear(ini.id))}>
                    <LockOpen className="h-3.5 w-3.5" />Desbloquear
                  </Button>
                )}
              </div>
            )}

            <SituacaoDaPassagem ini={ini} />
            <ProximaEtapa ini={ini} pode={pode} irPara={irPara} avancar={() => ini.proxima && mover(ini, ini.proxima.destino)} />

            <ProvedorDeEdicao ini={ini} config={config} usuarios={usuarios} salvar={salvar} exigencias={ini.proxima?.exigencias}>
              <Tabs value={aba} onValueChange={(v) => setAba(v as AbaDoCard)}>
                <TabsList className="h-auto w-full flex-wrap justify-start">
                  {ABAS.map((a) => (
                    <TabsTrigger key={a.id} value={a.id} className="gap-1.5">
                      {a.nome}
                      {faltasDaAba(a.id) > 0 && (
                        <span title="Itens que faltam para avançar"
                          className="rounded-full bg-amber-200 px-1.5 text-[11px] font-bold tabular-nums text-amber-900">{faltasDaAba(a.id)}</span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="resumo" className="mt-4"><Resumo mover={mover} /></TabsContent>
                <TabsContent value="valor" className="mt-4"><Valor /></TabsContent>
                <TabsContent value="descoberta" className="mt-4"><Descoberta agir={agir} faltam={faltam} /></TabsContent>
                <TabsContent value="entrega" className="mt-4"><Entrega agir={agir} /></TabsContent>
              </Tabs>
            </ProvedorDeEdicao>

            {pode && (
              <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4">
                {ini.etapa === HOMOLOGACAO && ini.vinculos.length > 0 && (
                  <Button variant="outline" className="gap-2" onClick={() => corrigir(ini)}><Bug className="h-4 w-4" />Abrir correção</Button>
                )}
                {!ini.bloqueio && ini.proxima && (
                  <Button variant="outline" className="gap-2" onClick={() => bloquear(ini)}><Lock className="h-4 w-4" />Bloquear</Button>
                )}
                <Button variant="outline" className="gap-2 text-[var(--color-destructive)]" onClick={() => mover(ini, INVIABILIZADO)}>
                  <X className="h-4 w-4" />Inviabilizar
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <CardLogsModal cardId={String(ini.id)} isOpen={timeline} onClose={() => setTimeline(false)}
        refreshTrigger={versao} />
    </>
  );
}

function Trilha({ ini, config }: { ini: Iniciativa; config: ConfiguracaoTD }) {
  const funil = config.etapas.filter((e) => e.key !== INVIABILIZADO);
  const atual = funil.findIndex((e) => e.key === ini.etapa);
  return (
    <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Etapas do funil">
      {funil.map((e, n) => {
        const cor = config.fases.find((f) => f.id === e.fase)?.cor;
        return (
          <li key={e.key} aria-current={n === atual ? 'step' : undefined} className="min-w-[64px] flex-1">
            <div className="h-1.5 rounded-full"
              style={{ backgroundColor: n <= atual ? cor : 'var(--color-muted)' }} />
            <div className={cn('mt-1 text-center text-[10px] leading-tight',
              n === atual ? 'font-bold' : 'text-[var(--color-muted-foreground)]')}>{e.curto}</div>
          </li>
        );
      })}
    </ol>
  );
}

/** Onde está a demanda na Tecnologia: esperando, ou devolvida com o motivo. */
function SituacaoDaPassagem({ ini }: { ini: Iniciativa }) {
  const p = ini.passagem;
  if (p?.situacao === 'aguardando' && ini.etapa === PASSAGEM) {
    return (
      <p className="rounded-xl bg-[var(--color-muted)]/60 p-4 text-sm">
        <b>Na fila de Aprovações desde {dataBr(p.criada_em)}.</b> A Tecnologia escolhe sprint, projeto e responsável.
        Para recolher a demanda, volte o card de etapa.
      </p>
    );
  }
  // Some quando o card segue adiante: a timeline guarda a devolução.
  if (p?.situacao === 'devolvida' && (ini.etapa === ESPECIFICACAO || ini.etapa === TRIAGEM)) {
    return (
      <div className="rounded-xl bg-amber-100 p-4 text-sm text-amber-950 dark:bg-amber-950/50 dark:text-amber-100">
        <b>Devolvida pela Tecnologia</b>{p.decidida_por_nome && `, por ${p.decidida_por_nome}`}
        <p className="mt-1 whitespace-pre-wrap">{p.motivo}</p>
      </div>
    );
  }
  return null;
}

export function ListaDeFaltas({ exigencias, irPara }: {
  exigencias: Exigencia[]; irPara: (aba: AbaDoCard | '', campo: string) => void;
}) {
  return (
    <ul className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
      {exigencias.map((e) => (
        <li key={`${e.etapa}-${e.campo}-${e.rotulo}`} className="flex items-start gap-2">
          {e.ok
            ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Pronto" />
            : <span className="mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-amber-500" role="img" aria-label="Falta" />}
          {!e.ok && e.campo
            ? <button type="button" className="text-left font-medium underline underline-offset-4" onClick={() => irPara(e.aba, e.campo)}>{e.rotulo}</button>
            : <span className={cn(e.ok ? 'text-[var(--color-muted-foreground)]' : 'font-medium')}>{e.rotulo}</span>}
        </li>
      ))}
    </ul>
  );
}

function ProximaEtapa({ ini, pode, irPara, avancar }: {
  ini: Iniciativa; pode: boolean; irPara: (aba: AbaDoCard | '', campo: string) => void; avancar: () => void;
}) {
  const p = ini.proxima;
  if (!p) return null;
  const prontos = p.exigencias.filter((e) => e.ok).length;
  return (
    <section className="space-y-[12px] rounded-xl border border-[var(--color-border)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-[var(--color-muted-foreground)]">Próxima etapa</div>
          <div className="font-semibold">
            {p.destino_nome}
            {p.exigencias.length > 0 && (
              <span className="ml-2 text-sm font-normal tabular-nums text-[var(--color-muted-foreground)]">
                {prontos} de {p.exigencias.length} {p.exigencias.length === 1 ? 'item pronto' : 'itens prontos'}
              </span>
            )}
          </div>
        </div>
        {pode && p.tipo !== 'recusado' && <Button className="gap-2" disabled={!p.liberado} onClick={avancar}>Avançar<ArrowRight className="h-4 w-4" /></Button>}
      </div>
      {p.motivo && <p className="text-sm">{p.motivo}</p>}
      <ListaDeFaltas exigencias={p.exigencias} irPara={irPara} />
    </section>
  );
}

const GRADE = 'grid gap-4 md:grid-cols-2';

function Resumo({ mover }: { mover: (ini: Iniciativa, destino: string) => void }) {
  const { ini, config, pode } = useEdicao();
  const o = config.opcoes;
  const sistemas = [...new Set([...config.sistemas, ...ini.sistemas_envolvidos, ini.sistema_recebe])]
    .filter(Boolean).map((s) => ({ value: s, label: s }));
  return (
    <div className={GRADE}>
      <CampoTexto campo="nome" rotulo="Nome" className="md:col-span-2" />
      <CampoTexto campo="descricao" rotulo="Descrição" linhas={5} className="md:col-span-2" />
      <CampoTexto campo="como_e_hoje" rotulo="Como é feito hoje" linhas={3} className="md:col-span-2" />
      <Campo campo="status" rotulo="Status">
        <FilterSelect options={config.etapas.map((e) => ({ value: e.key, label: e.nome }))} value={ini.etapa}
          clearable={false} disabled={!pode} onChange={(v) => v && v !== ini.etapa && mover(ini, v)} />
      </Campo>
      <CampoPessoa campo="responsavel" rotulo="Responsável" />
      <CampoSolicitante />
      <CampoContato />
      <CampoTexto campo="dono_processo" rotulo="Dono do processo" />
      <CampoOpcao campo="unidade" rotulo="Unidade" opcoes={o.unidade} />
      <CampoPontosFocais />
      <CampoOpcao campo="natureza" rotulo="Natureza" opcoes={o.natureza} />
      <CampoOpcao campo="sistema_recebe" rotulo="Sistema que recebe a solução" opcoes={sistemas} />
      <CampoMultiplo campo="sistemas_envolvidos" rotulo="Sistemas envolvidos" opcoes={sistemas} />
      <CampoOpcao campo="dados_sensiveis" rotulo="Dados sensíveis" opcoes={o.dados_sensiveis} />
      <CampoPessoa campo="responsavel_tecnico" rotulo="Responsável técnico" />
    </div>
  );
}

function Valor() {
  const { ini, config } = useEdicao();
  return (
    <div className="space-y-[24px]">
      <PainelDeNotas />
      <div className={cn(GRADE, 'border-t border-[var(--color-border)] pt-5')}>
        <CampoMultiplo campo="tipos_retorno" rotulo="Tipo de retorno" opcoes={config.opcoes.tipos_retorno} />
        <CampoOpcao campo="base_estimativa" rotulo="Base da estimativa" opcoes={config.opcoes.base_estimativa} />
        <CampoTexto campo="horas_mes" rotulo="Horas economizadas por mês (estimado)" tipo="number" />
        <CampoTexto campo="custo_mes" rotulo="Custo evitado (R$ por mês)" tipo="number" />
        <CampoTexto campo="receita_ano" rotulo="Receita estimada (R$ por ano)" tipo="number" />
        <CampoTexto campo="volume" rotulo="Volume afetado" dica="Ex.: 300 empresas por mês" />
        <CampoTexto campo="pessoas_impactadas" rotulo="Pessoas impactadas" tipo="number" />
        <div className="space-y-1.5">
          <CampoTexto campo="horas_medidas" rotulo="Horas medidas por mês (realizado)" tipo="number" />
          {ini.revisao && (
            <span className={cn(pilula, tomDaRevisao(ini))}>
              {textoDaRevisao(ini)}{ini.revisao.dias !== null && `, implantado há ${dias(ini.revisao.dias)}`}
            </span>
          )}
          {ini.desvio_percentual !== null && (
            <p className={cn('text-sm font-medium', ini.desvio_percentual < 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}>
              {textoDoDesvio(ini.desvio_percentual)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function LinkDoCampo({ url }: { url: string }) {
  if (!/^https?:\/\//.test(url)) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline underline-offset-4">
      Abrir<ExternalLink className="h-3 w-3" />
    </a>
  );
}

function Descoberta({ agir, faltam }: { agir: AcaoNoCard; faltam: Set<string> }) {
  const { ini, config, pode } = useEdicao();
  return (
    <div className="space-y-[24px]">
      <div className={GRADE}>
        <CampoTexto campo="versao_ddo" rotulo="Versão do DDO" dica="Ex.: v3" />
        <div className="space-y-[4px]"><CampoTexto campo="link_ddo" rotulo="Link do DDO" tipo="url" dica="https://" /><LinkDoCampo url={ini.link_ddo} /></div>
        <div className="space-y-[4px]"><CampoTexto campo="link_prd" rotulo="Link do PRD" tipo="url" dica="https://" /><LinkDoCampo url={ini.link_prd} /></div>
        <CampoTexto campo="proximo_passo_em" rotulo="Data do próximo passo" tipo="date" />
        <CampoTexto campo="proximo_passo" rotulo="Próximo passo" linhas={2} className="md:col-span-2" />
        <CampoTexto campo="riscos" rotulo="Riscos" linhas={3} />
        <CampoTexto campo="fora_escopo" rotulo="Fora do escopo" linhas={3} />
      </div>

      <section data-campo="checklist" className="space-y-[8px] rounded-[8px]">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          Checklist de prontidão
          <span className="font-normal tabular-nums text-[var(--color-muted-foreground)]">{ini.prontidao.atendidos} de {ini.prontidao.total}</span>
          {faltam.has('checklist') && <span className="text-[11px] text-[#9a7400] dark:text-[#e0b93a]">necessário para avançar</span>}
        </h3>
        <div className="divide-y divide-[var(--color-border)]/60 rounded-xl border border-[var(--color-border)]">
          {ini.checklist.map((i) => (
            <ItemDoCard key={i.item} item={i} opcoes={config.opcoes.situacao_checklist} pode={pode}
              responder={(s, j) => agir(() => transformacaoService.responderChecklist(ini.id, i.item, s, j))} />
          ))}
        </div>
      </section>

      <Pendencias agir={agir} />
    </div>
  );
}

function ItemDoCard({ item, opcoes, pode, responder }: {
  item: Iniciativa['checklist'][number]; opcoes: { value: string; label: string }[]; pode: boolean;
  responder: (situacao: string, justificativa?: string) => Promise<boolean>;
}) {
  // Desconsiderar pede a justificativa ANTES de gravar: o servidor recusa sem ela (RF-50).
  const [justificando, setJustificando] = useState<string | null>(null);
  return (
    <div className="space-y-[8px] px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-[200px] flex-1 text-sm">{item.texto}</span>
        <div role="group" aria-label={`Situação: ${item.texto}`} className="flex flex-wrap rounded-md border border-[var(--color-border)] p-0.5">
          {opcoes.map((o) => (
            <button key={o.value} type="button" disabled={!pode} aria-pressed={item.situacao === o.value}
              onClick={() => (o.value === 'desconsiderado' ? setJustificando(item.justificativa) : void responder(o.value))}
              className={cn('rounded px-2 py-1 text-xs disabled:cursor-not-allowed',
                item.situacao === o.value && ({
                  nao: 'bg-red-100 font-semibold text-red-800', parcial: 'bg-amber-100 font-semibold text-amber-800',
                  feito: 'bg-emerald-100 font-semibold text-emerald-800',
                }[o.value] ?? 'bg-[var(--color-muted)] font-semibold'))}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {justificando !== null ? (
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await responder('desconsiderado', justificando.trim())) setJustificando(null);
        }}>
          <Input autoFocus value={justificando} onChange={(e) => setJustificando(e.target.value)}
            aria-label="Justificativa" placeholder="Por que este item não cabe nesta iniciativa?" />
          <Button type="submit" size="sm" className="h-10" disabled={!justificando.trim()}>Desconsiderar</Button>
          <Button type="button" size="sm" variant="ghost" className="h-10" onClick={() => setJustificando(null)}>Cancelar</Button>
        </form>
      ) : item.justificativa && (
        <p className="text-xs text-[var(--color-muted-foreground)]"><b>Justificativa:</b> {item.justificativa}</p>
      )}
    </div>
  );
}

function Pendencias({ agir }: { agir: AcaoNoCard }) {
  const { ini, pode, faltam } = useEdicao();
  const VAZIA = { descricao: '', de_quem: '', aberta_em: hojeIso(), bloqueia: false };
  const [nova, setNova] = useState(VAZIA);
  return (
    <section data-campo="pendencias" className="space-y-[8px] rounded-[8px]">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        Pendências
        {faltam.has('pendencias') && <span className="text-[11px] text-[#9a7400] dark:text-[#e0b93a]">resolva as que bloqueiam para avançar</span>}
      </h3>
      {ini.pendencias.length === 0 && <p className="text-sm text-[var(--color-muted-foreground)]">Nenhuma pendência registrada.</p>}
      {ini.pendencias.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm">
          <b className="tabular-nums">{p.codigo}</b>
          <div className={cn('min-w-0 flex-1', p.resolvida && 'text-[var(--color-muted-foreground)] line-through')}>{p.descricao}</div>
          <span className="text-xs text-[var(--color-muted-foreground)]">
            {p.de_quem} · {p.resolvida ? `resolvida em ${dias(p.dias)}` : `aberta em ${dataBr(p.aberta_em)}`}
          </span>
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={p.bloqueia} disabled={!pode || p.resolvida} aria-label={`${p.codigo} bloqueia a passagem`}
              onCheckedChange={(v) => void agir(() => transformacaoService.alterarPendencia(ini.id, p.id, { bloqueia: v }))} />
            Bloqueia
          </label>
          {pode && (
            <Button size="sm" variant="outline"
              onClick={() => void agir(() => transformacaoService.alterarPendencia(ini.id, p.id, { resolvida: !p.resolvida }))}>
              {p.resolvida ? 'Reabrir' : 'Resolver'}
            </Button>
          )}
        </div>
      ))}
      {pode && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await agir(() => transformacaoService.abrirPendencia(ini.id, nova))) setNova(VAZIA);
        }}>
          <Input className="min-w-[200px] flex-[2]" placeholder="Nova pendência" aria-label="Descrição da pendência"
            value={nova.descricao} onChange={(e) => setNova({ ...nova, descricao: e.target.value })} />
          <Input className="min-w-[140px] flex-1" placeholder="De quem depende" aria-label="De quem depende"
            value={nova.de_quem} onChange={(e) => setNova({ ...nova, de_quem: e.target.value })} />
          <Input type="date" className="w-40" aria-label="Aberta em" max={hojeIso()}
            value={nova.aberta_em} onChange={(e) => setNova({ ...nova, aberta_em: e.target.value })} />
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={nova.bloqueia} onCheckedChange={(v) => setNova({ ...nova, bloqueia: v })} aria-label="Bloqueia a passagem" />Bloqueia
          </label>
          <Button type="submit" variant="outline" disabled={!nova.descricao.trim() || !nova.de_quem.trim() || !nova.aberta_em}>Incluir</Button>
        </form>
      )}
    </section>
  );
}

function Entrega({ agir }: { agir: AcaoNoCard }) {
  const { ini, config, pode, salvar } = useEdicao();
  const o = config.opcoes;
  const projetos = ini.projeto_destino && !o.projeto_destino.some((p) => p.value === String(ini.projeto_destino))
    ? [{ value: String(ini.projeto_destino), label: ini.projeto_destino_nome }, ...o.projeto_destino] : o.projeto_destino;
  return (
    <div className="space-y-[24px]">
      <div className={GRADE}>
        <CampoOpcao campo="area" rotulo="Área" opcoes={o.area} />
        <CampoOpcao campo="tipo" rotulo="Tipo" opcoes={o.tipo} />
        <CampoOpcao campo="projeto_destino" rotulo="Projeto sugerido" opcoes={projetos} numerico />
        <CampoTexto campo="prazo_solicitante" rotulo="Prazo para o solicitante" tipo="date" />
        <CampoTexto campo="data_implantacao" rotulo="Data de implantação" tipo="date" />
        <Campo campo="aceite_dono" rotulo="Aceite do dono do processo">
          <label className="flex h-10 items-center gap-2 text-sm">
            <Checkbox checked={ini.aceite_dono} disabled={!pode} aria-label="Aceite do dono do processo registrado"
              onCheckedChange={(v) => salvar({ aceite_dono: v })} />
            {ini.dono_processo ? `${ini.dono_processo} aceitou a entrega` : 'Aceite registrado'}
          </label>
        </Campo>
      </div>
      <Vinculos agir={agir} />
      <Links />
      <div>
        <p className="mb-1 text-xs text-[var(--color-muted-foreground)]">Não anexe dados de clientes: DDO, PRD e amostras ficam fora do sistema, ligados por link.</p>
        <CardAnexosSection cardId={ini.id} disabled={!pode} />
      </div>
    </div>
  );
}

/** Os links do card, os mesmos do card dos devs: seguem com a demanda na passagem. */
function Links() {
  const { ini, pode, salvar, erros } = useEdicao();
  const [novo, setNovo] = useState({ label: '', url: '' });
  const [gravando, setGravando] = useState(false);
  const gravar = async (links: Iniciativa['links']) => {
    setGravando(true);
    const ok = await salvar({ links });
    setGravando(false);
    return ok;
  };
  if (!pode && ini.links.length === 0) return null;
  return (
    <section className="space-y-[8px]" id="td-links">
      <h3 className="text-sm font-semibold">Links do card</h3>
      {ini.links.length === 0 && <p className="text-sm text-[var(--color-muted-foreground)]">Nenhum link adicionado.</p>}
      {ini.links.map((l, n) => (
        <div key={`${n}-${l.url}`} className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm">
          <span className="min-w-0 flex-1 truncate" title={l.url}>{l.label || l.url}</span>
          <LinkDoCampo url={l.url} />
          {pode && (
            <Button size="icon" variant="ghost" aria-label={`Remover link ${l.label || l.url}`} disabled={gravando}
              onClick={() => void gravar(ini.links.filter((_, i) => i !== n))}><X className="h-4 w-4" /></Button>
          )}
        </div>
      ))}
      {pode && (
        <form className="flex flex-wrap items-center gap-2" noValidate onSubmit={async (e) => {
          e.preventDefault();
          if (await gravar([...ini.links, { url: novo.url.trim(), label: novo.label.trim() }])) setNovo({ label: '', url: '' });
        }}>
          <Input className="min-w-[140px] flex-1" maxLength={150} placeholder="Nome (opcional)" aria-label="Nome do link"
            value={novo.label} onChange={(e) => setNovo({ ...novo, label: e.target.value })} />
          <Input type="url" className="min-w-[200px] flex-[2]" maxLength={500} placeholder="https://" aria-label="Endereço do link"
            value={novo.url} onChange={(e) => setNovo({ ...novo, url: e.target.value })} />
          <Button type="submit" variant="outline" disabled={gravando || !novo.url.trim()}>Incluir</Button>
        </form>
      )}
      {erros.links && <p className="text-xs text-[var(--color-destructive)]">{erros.links}</p>}
    </section>
  );
}

function Vinculos({ agir }: { agir: AcaoNoCard }) {
  const { ini, pode, faltam } = useEdicao();
  const navigate = useNavigate();
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<{ id: number | string; nome: string; projeto_nome: string }[]>([]);

  useEffect(() => {
    const texto = busca.trim();
    if (texto.length < 2) return;
    let ativo = true;
    const t = window.setTimeout(() => {
      // Número busca pelo card; texto, pelo nome.
      const params: Record<string, string> = /^#?\d+$/.test(texto) ? { id: texto.replace('#', '') } : { busca: texto };
      cardService.tabela({ ...params, page_size: 8 })
        .then((r) => ativo && setAchados(r.results.filter((c) => !c.td && !ini.vinculos.some((v) => v.card === Number(c.id)))))
        .catch(() => ativo && setAchados([]));
    }, 300);
    return () => { ativo = false; window.clearTimeout(t); };
  }, [busca, ini.vinculos]);

  return (
    <section data-campo="vinculos" className="space-y-[8px] rounded-[8px]">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        Cards dos devs
        {faltam.has('vinculos') && <span className="text-[11px] text-[#9a7400] dark:text-[#e0b93a]">necessário para avançar</span>}
      </h3>
      {ini.vinculos.length === 0 && <p className="text-sm text-[var(--color-muted-foreground)]">Nenhum card dos devs vinculado.</p>}
      {ini.vinculos.map((v) => (
        <div key={v.card} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm">
          <button type="button" className="min-w-0 flex-1 text-left hover:underline" disabled={!v.sprint}
            onClick={() => v.sprint && navigate(ROUTES.sprintCard(String(v.sprint), String(v.card)))}>
            #{v.card} {v.nome}
          </button>
          <span className="text-xs text-[var(--color-muted-foreground)]">{[v.projeto_nome, v.responsavel_nome].filter(Boolean).join(' · ')}</span>
          <span className="rounded-md bg-[var(--color-muted)] px-2 py-0.5 text-xs font-medium">{v.status_nome}</span>
          {pode && (
            <Button size="icon" variant="ghost" aria-label={`Desvincular card ${v.card}`}
              onClick={() => void agir(() => transformacaoService.desvincular(ini.id, v.card))}><X className="h-4 w-4" /></Button>
          )}
        </div>
      ))}
      {pode && (
        <div className="space-y-[4px]">
          <Label htmlFor="td-vincular" className="text-xs">Vincular card</Label>
          <Input id="td-vincular" value={busca} placeholder="Nome ou número do card dos devs" onChange={(e) => setBusca(e.target.value)} />
          {busca.trim().length >= 2 && achados.map((c) => (
            <button key={c.id} type="button"
              className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--color-accent)]"
              onClick={async () => { if (await agir(() => transformacaoService.vincular(ini.id, Number(c.id)))) setBusca(''); }}>
              <span className="truncate">#{c.id} {c.nome}</span>
              <span className="shrink-0 text-xs text-[var(--color-muted-foreground)]">{c.projeto_nome}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
