import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Workflow } from 'lucide-react';
import { Bloqueios } from '@/components/transformacao/Bloqueios';
import {
  BloquearDialog, CorrecaoDialog, InviabilizarDialog, NovaDemandaDialog, PassagemDialog, RecusaDialog,
} from '@/components/transformacao/dialogos';
import { EtapasRegras } from '@/components/transformacao/EtapasRegras';
import { IniciativaDialog, type FocoNoCard } from '@/components/transformacao/IniciativaDialog';
import { Iniciativas, type VistaTD } from '@/components/transformacao/Iniciativas';
import { Triagem } from '@/components/transformacao/Triagem';
import { VisaoGeral } from '@/components/transformacao/VisaoGeral';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { assentarCard } from '@/lib/arrastar';
import { cn } from '@/lib/utils';
import { mensagemDeErro } from '@/lib/demandas';
import { ENTRADA, INVIABILIZADO, PASSAGEM, SEM_FILTRO, TRIAGEM, estaAtivo, itensAbertos, type ItemAberto } from '@/lib/transformacao';
import type { Destino } from '@/lib/visaoGeral';
import {
  transformacaoService, type AbaDoCard, type Avaliacao, type ConfiguracaoTD, type DadoDaTD, type Iniciativa,
} from '@/services/transformacaoService';
import { userService, type User } from '@/services/userService';

const ABAS = [['visao', 'Visão geral'], ['iniciativas', 'Iniciativas'], ['triagem', 'Triagem'],
  ['bloqueios', 'Bloqueios'], ['regras', 'Etapas e regras']] as const;

/** Erros de campo da API (`{campo: ['texto']}`) como `{campo: texto}`. */
function errosPorCampo(e: unknown): Record<string, string> {
  const dados = (e as { response?: { status?: number; data?: unknown } })?.response;
  if (dados?.status !== 400 || !dados.data || typeof dados.data !== 'object') return {};
  return Object.fromEntries(Object.entries(dados.data as Record<string, unknown>)
    .filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, String((v as unknown[])[0])]));
}

/**
 * Transformação Digital (PRD da TD). O card aberto e a aba moram no
 * endereço (`?aba=triagem&card=123`), para o link de uma notificação abrir direto.
 */
export default function TransformacaoDigital() {
  const [params, setParams] = useSearchParams();
  const aba = ABAS.some(([id]) => id === params.get('aba')) ? params.get('aba')! : 'visao';
  const cardId = Number(params.get('card')) || null;

  const [config, setConfig] = useState<ConfiguracaoTD | null>(null);
  const [lista, setLista] = useState<Iniciativa[]>([]);
  const [usuarios, setUsuarios] = useState<User[]>([]);
  const [falhou, setFalhou] = useState(false);
  const [aviso, setAviso] = useState('');
  const [foco, setFoco] = useState<FocoNoCard>(null);
  const [abaDoCard, setAbaDoCard] = useState<AbaDoCard>('resumo');
  const [versao, setVersao] = useState(0);
  const [nova, setNova] = useState(false);
  const [vista, setVista] = useState<VistaTD>({ filtros: SEM_FILTRO, fase: 'Descoberta', modo: 'quadro' });
  const [emTransito, setEmTransito] = useState<{ id: number; destino: string } | null>(null);
  const [recusa, setRecusa] = useState<{ ini: Iniciativa; avaliacao: Avaliacao } | null>(null);
  const [confirmacao, setConfirmacao] = useState<{
    ini: Iniciativa; destino: string; direto: boolean; conferencia: DadoDaTD[];
  } | null>(null);
  const [inviabilizando, setInviabilizando] = useState<Iniciativa | null>(null);
  const [bloqueando, setBloqueando] = useState<Iniciativa | null>(null);
  const [corrigindo, setCorrigindo] = useState<Iniciativa | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const recarregar = useCallback(async () => setLista(await transformacaoService.listar()), []);

  useEffect(() => {
    Promise.all([transformacaoService.configuracao(), transformacaoService.listar()])
      .then(([c, l]) => { setConfig(c); setLista(l); })
      .catch(() => setFalhou(true));
    userService.getAll().then(setUsuarios).catch(() => setUsuarios([]));
  }, []);

  const mudarEndereco = useCallback((mudancas: Record<string, string | null>) => {
    setParams((atual) => {
      const p = new URLSearchParams(atual);
      for (const [k, v] of Object.entries(mudancas)) { if (v) p.set(k, v); else p.delete(k); }
      return p;
    }, { replace: true });
  }, [setParams]);
  const abrir = useCallback((id: number, onde: FocoNoCard = null) => {
    setFoco(onde);
    setAbaDoCard(onde?.aba ?? 'resumo');
    mudarEndereco({ card: String(id) });
  }, [mudarEndereco]);
  const fechar = useCallback(() => mudarEndereco({ card: null }), [mudarEndereco]);

  // UMA gravação por vez, na ordem em que foram pedidas: cada resposta traz o card
  // inteiro, e duas em paralelo poderiam chegar trocadas, com a antiga por cima.
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const emFila = useCallback(<T,>(acao: () => Promise<T>): Promise<T> => {
    const vez = fila.current.then(acao, acao);
    fila.current = vez.catch(() => undefined);
    return vez;
  }, []);

  const trocar = useCallback((nova: Iniciativa) => {
    setLista((l) => (l.some((i) => i.id === nova.id) ? l.map((i) => (i.id === nova.id ? nova : i)) : [...l, nova]));
    setVersao((v) => v + 1);
  }, []);

  const salvar = useCallback(async (id: number, parcial: Record<string, unknown>) => {
    try {
      trocar(await emFila(() => transformacaoService.salvar(id, parcial)));
      setAviso('');
      return {};
    } catch (e) {
      const erros = errosPorCampo(e);
      if (Object.keys(erros).length > 0) return erros;
      setAviso(mensagemDeErro(e, 'Não foi possível salvar. Tente de novo.'));
      return null;
    }
  }, [emFila, trocar]);

  const agir = useCallback(async (acao: () => Promise<Iniciativa>) => {
    try {
      trocar(await emFila(acao));
      setAviso('');
      return true;
    } catch (e) {
      setAviso(mensagemDeErro(e, 'Não foi possível concluir. Tente de novo.'));
      return false;
    }
  }, [emFila, trocar]);

  const mover = useCallback(async (
    ini: Iniciativa, destino: string,
    extra: { motivo?: string; observacao?: string; confirmado?: boolean; direto?: boolean } = {},
  ) => {
    if (destino === INVIABILIZADO && !extra.motivo) return setInviabilizando(ini);
    setOcupado(true);
    setEmTransito({ id: ini.id, destino: extra.direto ? PASSAGEM : destino });
    try {
      const r = await emFila(() => transformacaoService.mover(ini.id, destino, extra));
      setConfirmacao(null);
      setInviabilizando(null);
      setAviso('');
      if (r.tipo === 'recusou') return setRecusa({ ini, avaliacao: r.avaliacao });
      if (r.tipo === 'confirmar') return setConfirmacao({ ini, destino, direto: !!extra.direto, conferencia: r.conferencia });
      trocar(r.iniciativa);
      assentarCard(ini.id);
      // A vaga que abriu ou fechou na descoberta muda a "Próxima etapa" dos OUTROS cards.
      await recarregar();
    } catch (e) {
      setAviso(mensagemDeErro(e, 'Não foi possível mover o card. Tente de novo.'));
    } finally {
      setEmTransito(null);
      setOcupado(false);
    }
  }, [emFila, recarregar, trocar]);

  const mudarVista = useCallback((p: Partial<VistaTD>) => setVista((v) => ({ ...v, ...p })), []);
  /** Leva um indicador da Visão geral ao card, à aba, à fase ou à lista de onde ele saiu. */
  const ir = useCallback((d: Destino) => {
    if ('card' in d) return abrir(d.card, d.aba ? { aba: d.aba, campo: '' } : null);
    if ('tela' in d) return mudarEndereco({ aba: d.tela });
    // Recomeça sem filtro: um filtro esquecido faria o número não bater com o que se clicou.
    mudarVista('fase' in d ? { fase: d.fase, modo: 'quadro', filtros: SEM_FILTRO }
      : { modo: 'lista', filtros: { ...SEM_FILTRO, ...d.filtros } });
    mudarEndereco({ aba: 'iniciativas' });
  }, [abrir, mudarEndereco, mudarVista]);

  const gravarConfig = useCallback(async (acao: () => Promise<ConfiguracaoTD>) => {
    try {
      setConfig(await emFila(acao));
      setAviso('');
      await recarregar();
      return true;
    } catch (e) {
      setAviso(mensagemDeErro(e, 'Não foi possível salvar a configuração.'));
      return false;
    }
  }, [emFila, recarregar]);

  const contagens = useMemo(() => ({
    iniciativas: lista.filter(estaAtivo).length,
    triagem: lista.filter((i) => i.etapa === ENTRADA || i.etapa === TRIAGEM).length,
    bloqueios: itensAbertos(lista).length,
  }), [lista]);

  if (falhou) return <p className="p-6 text-sm text-[var(--color-destructive)]">Não foi possível carregar a Transformação Digital. Atualize a página para tentar de novo.</p>;
  if (!config) return <p className="p-6 text-sm text-[var(--color-muted-foreground)]">Carregando…</p>;

  const aberto = lista.find((i) => i.id === cardId);
  const contagem: Record<string, number | undefined> = contagens;
  const erro = aviso && (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-100">
      {aviso}<button type="button" className="font-medium underline" onClick={() => setAviso('')}>Fechar</button>
    </div>
  );

  // O quadro ocupa a janela e rola por dentro; as outras abas rolam com a página.
  // O desconto é o cabeçalho mais o respiro do conteúdo, como nos outros quadros. O
  // mínimo é para janela baixa: ali é melhor rolar a página do que espremer a coluna.
  const quadro = aba === 'iniciativas';
  return (
    <div className={cn('flex flex-col gap-5', quadro && 'h-[calc(100vh-64px-64px)] min-h-[680px]')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-[var(--color-foreground)]">
            <Workflow className="h-7 w-7" />Transformação Digital
          </h1>
          <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">Funil contínuo de iniciativas, da demanda ao ganho medido.</p>
        </div>
        {config.pode_editar && <Button className="gap-2" onClick={() => setNova(true)}><Plus className="h-4 w-4" />Nova demanda</Button>}
      </div>

      {erro}
      {!config.preparada && (
        <p className="rounded-xl border border-dashed border-[var(--color-border)] p-6 text-sm">
          O projeto da Transformação Digital ainda não foi migrado neste ambiente. Os cards aparecem aqui depois da migração.
        </p>
      )}
      {cardId && !aberto && (
        <p className="text-sm text-[var(--color-muted-foreground)]">O card #{cardId} não está na Transformação Digital ou você não tem acesso a ele.</p>
      )}

      {/* Mesmo visual das abas de Métricas. */}
      <div role="tablist" aria-label="Transformação Digital"
        className="flex shrink-0 items-center gap-[8px] overflow-x-auto overflow-y-hidden border-b border-[var(--color-border)]">
        {ABAS.map(([id, nome]) => (
          <Button key={id} role="tab" aria-selected={aba === id} variant="ghost" onClick={() => mudarEndereco({ aba: id })}
            className={cn('h-auto shrink-0 gap-2 rounded-none border-b-2 border-transparent px-[16px] py-[8px]', aba === id
              ? 'border-[var(--color-primary)] font-semibold text-[var(--color-primary)]'
              : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]')}>
            {nome}
            {!!contagem[id] && <Badge variant="secondary" className="px-2 text-xs tabular-nums">{contagem[id]}</Badge>}
          </Button>
        ))}
      </div>
      <div role="tabpanel" className={cn(quadro && 'min-h-0 flex-1')}>
        {aba === 'visao' && <VisaoGeral lista={lista} config={config} ir={ir} />}
        {aba === 'iniciativas' && (
          <Iniciativas lista={lista} config={config} vista={vista} mudarVista={mudarVista}
            emTransito={emTransito} abrir={abrir} mover={mover} />
        )}
        {aba === 'triagem' && <Triagem lista={lista} config={config} usuarios={usuarios} salvar={salvar} abrir={abrir} mover={mover} />}
        {aba === 'bloqueios' && (
          <Bloqueios lista={lista} pode={config.pode_editar} abrir={abrir}
            resolver={(i: ItemAberto) => void agir(() => (i.pendencia
              ? transformacaoService.alterarPendencia(i.iniciativa.id, i.pendencia.id, { resolvida: true })
              : transformacaoService.desbloquear(i.iniciativa.id)))} />
        )}
        {aba === 'regras' && <EtapasRegras config={config} gravar={gravarConfig} />}
      </div>

      {aberto && (
        <IniciativaDialog key={aberto.id} ini={aberto} config={config} usuarios={usuarios} foco={foco} aviso={erro}
          aba={abaDoCard} setAba={setAbaDoCard} versao={versao}
          salvar={salvar} agir={agir} mover={mover} bloquear={setBloqueando} corrigir={setCorrigindo} fechar={fechar} />
      )}
      {recusa && (
        <RecusaDialog ini={recusa.ini} avaliacao={recusa.avaliacao} fechar={() => setRecusa(null)}
          irPara={(a, campo) => { setRecusa(null); abrir(recusa.ini.id, { aba: a, campo }); }} />
      )}
      {confirmacao && (
        <PassagemDialog ini={confirmacao.ini} conferencia={confirmacao.conferencia} direto={confirmacao.direto}
          ocupado={ocupado} fechar={() => setConfirmacao(null)}
          confirmar={() => void mover(confirmacao.ini, confirmacao.destino, { confirmado: true, direto: confirmacao.direto })} />
      )}
      {corrigindo && (
        <CorrecaoDialog ini={corrigindo} usuarios={usuarios} fechar={() => setCorrigindo(null)}
          abrir={(corpo) => agir(() => transformacaoService.abrirCorrecao(corrigindo.id, corpo))} />
      )}
      {inviabilizando && (
        <InviabilizarDialog ini={inviabilizando} config={config} fechar={() => setInviabilizando(null)}
          confirmar={(motivo, observacao) => void mover(inviabilizando, INVIABILIZADO, { motivo, observacao })} />
      )}
      {bloqueando && (
        <BloquearDialog ini={bloqueando} fechar={() => setBloqueando(null)}
          confirmar={async (corpo) => { if (await agir(() => transformacaoService.bloquear(bloqueando.id, corpo))) setBloqueando(null); }} />
      )}
      {nova && (
        <NovaDemandaDialog config={config} fechar={() => setNova(false)} criar={async (corpo) => {
          try {
            trocar(await transformacaoService.criar(corpo));
            setNova(false);
            return {};
          } catch (e) {
            const erros = errosPorCampo(e);
            if (Object.keys(erros).length === 0) return { nome: mensagemDeErro(e, 'Não foi possível criar a demanda. Tente de novo.') };
            return erros;
          }
        }} />
      )}
    </div>
  );
}
