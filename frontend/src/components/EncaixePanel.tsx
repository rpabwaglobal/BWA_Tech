import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { UserSelect } from '@/components/ui/user-select';
import { CamposNovosCard } from '@/components/CamposNovosCard';
import { CAMPOS_NOVOS_VAZIOS, type ValoresCamposNovos } from '@/lib/camposNovos';
import {
  MODOS_DE_ENCAIXE, ROTULO_DO_CAMPO, camposFaltando, corpoDoEncaixe, errosEmLista, pedidoDeSimulacao, textoDaCarga,
} from '@/lib/encaixe';
import { diaCurto } from '@/lib/capacidade';
import {
  CARD_AREAS_ATUAIS, CARD_PRIORITIES_ATUAIS, CARD_TYPES_ATUAIS,
} from '@/services/cardService';
import { encaixeService, type Sugestao, type SimulacaoDeEncaixe } from '@/services/capacidadeService';
import type { Project } from '@/services/projectService';
import type { User as UserType } from '@/services/userService';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/context/AuthContext';

/** Onde o card foi solto no calendário: o dev da linha e a zona (o modo). `n` muda a cada soltura, para soltar duas vezes no mesmo lugar valer. */
export type Soltar = { dev: number; modo: string; dia: string; duracao: number; n: number };

/** Início e duração fixos de um encaixe manual (só o servidor ainda os aceita; a tela não os gera mais). */
type Arraste = { dev: number; inicio: string; duracao: number };

type Props = {
  projetos: Project[];
  usuarios: UserType[];
  /** Quando a pessoa solta o card numa das zonas do calendário (Encaixar agora, Em paralelo, Final da fila). */
  soltar: Soltar | null;
  /** A simulação em vigor (ou null), para o calendário desenhar o card e os empurrados. */
  onSimulacao: (s: SimulacaoDeEncaixe | null) => void;
  /** Depois de gravar: o calendário e as abas se leem de novo. */
  onGravou: () => void;
  onFechar: () => void;
};

/** "Também:" os próximos da fila de uma sugestão, com a carga de cada um — o empate é comum. */
function Alternativas({ itens, detalhe }: { itens?: Sugestao[]; detalhe: (s: Sugestao) => string }) {
  if (!itens || itens.length === 0) return null;
  return (
    <div className="text-[var(--color-muted-foreground)]">
      Também: {itens.map((a) => `${a.nome} (${detalhe(a)}; ${textoDaCarga(a)})`).join(' · ')}
    </div>
  );
}

/**
 * Painel de encaixe (PRD RF5), abaixo do calendário. Nada é gravado até
 * "Confirmar encaixe": cada mudança de modo, dev ou data só pede uma SIMULAÇÃO
 * ao servidor, e o calendário desenha o resultado.
 *
 * Fica de fora, por enquanto, o que o Criar Card tem além disto: arquivos, links
 * adicionais e o formulário de feedback — o card encaixado recebe isso depois, ao
 * ser aberto no projeto.
 */
export function EncaixePanel({ projetos, usuarios, soltar, onSimulacao, onGravou, onFechar }: Props) {
  const { user } = useAuth();
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [script, setScript] = useState('');
  const [projeto, setProjeto] = useState('');
  const [area, setArea] = useState('');
  const [tipo, setTipo] = useState('');
  const [prioridade, setPrioridade] = useState('');
  const [novos, setNovos] = useState<ValoresCamposNovos>(CAMPOS_NOVOS_VAZIOS);
  const [dev, setDev] = useState('');
  const [modo, setModo] = useState('agora');
  const [dataFim, setDataFim] = useState('');
  const [sim, setSim] = useState<SimulacaoDeEncaixe | null>(null);
  const [aviso, setAviso] = useState('');
  const [erros, setErros] = useState<Record<string, string>>({});
  const [gravando, setGravando] = useState(false);
  // Depois da primeira tentativa de confirmar, os campos vazios ficam marcados.
  const [tentou, setTentou] = useState(false);
  const avisoRef = useRef<HTMLDivElement>(null);
  const raiz = useRef<HTMLElement>(null);

  // O painel abre abaixo do calendário, que pode ser alto: traz o painel para a vista.
  useEffect(() => {
    raiz.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  // Arrastar fixa início e duração; mexer no modo ou na data de fim volta ao cálculo normal.
  const [manual, setManual] = useState<Arraste | null>(null);

  useEffect(() => {
    if (!soltar) return;
    setDev(String(soltar.dev));
    setModo(soltar.modo);
    // `dia` vazio é o encaixe comum (hoje, ou "final da fila", que não tem dia). Com dia, o card
    // começa onde caiu e mantém a duração.
    setManual(soltar.dia ? { dev: soltar.dev, inicio: soltar.dia, duracao: soltar.duracao } : null);
  }, [soltar]);

  const pedido = useMemo(
    () => pedidoDeSimulacao({ modo, dev, dataFim, manual }),
    [modo, dev, dataFim, manual],
  );

  useEffect(() => {
    if (!pedido) {
      setSim(null);
      onSimulacao(null);
      return;
    }
    let ativo = true;
    const t = setTimeout(() => {
      encaixeService
        .simular(pedido)
        .then((s) => { if (ativo) { setSim(s); setAviso(''); onSimulacao(s); } })
        .catch(() => { if (ativo) { setSim(null); onSimulacao(null); setAviso('Não foi possível simular com esses dados.'); } });
    }, 250);
    return () => { ativo = false; clearTimeout(t); };
    // `onSimulacao` é estável na página; incluí-lo só reiniciaria a consulta à toa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  // Sai do painel sem deixar o desenho do encaixe no calendário.
  useEffect(() => () => onSimulacao(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const nomeDoDev = (id: number) => {
    const u = usuarios.find((x) => x.id === id);
    return u ? (`${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.username) : `#${id}`;
  };

  const faltando = camposFaltando({
    nome, projeto, area, tipo, prioridade, solicitante_id: novos.solicitante_id,
    contato_id: novos.contato_id, dev, dataFim, arrastado: !!manual,
  });
  // Campo vazio (e já tentado) ou recusado pelo servidor: fica com o anel vermelho.
  const ruim = (campo: string) => (tentou && faltando.includes(campo)) || !!erros[campo];
  const anel = (campo: string) => (ruim(campo) ? 'rounded-md ring-2 ring-red-500' : '');

  const confirmar = async () => {
    setTentou(true);
    if (faltando.length > 0) {
      setAviso('');
      return;
    }
    if (!sim || !pedido) return;
    setGravando(true);
    setErros({});
    try {
      const r = await encaixeService.encaixar(corpoDoEncaixe({
        nome, descricao, script, projeto, area, tipo, prioridade, novos, pedido,
      }));
      setAviso(`Card encaixado${r.empurrados ? ` e ${r.empurrados} card(s) empurrado(s)` : ''}.`);
      setNome(''); setDescricao(''); setScript(''); setNovos(CAMPOS_NOVOS_VAZIOS);
      setManual(null); setDataFim('');
      // O formulário volta limpo: sem isto, os campos esvaziados ficariam marcados como
      // "obrigatórios" logo depois de um encaixe que DEU certo, e pareceria erro.
      setTentou(false);
      onGravou();
      requestAnimationFrame(() => avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (e: unknown) {
      const dados = (e as { response?: { data?: Record<string, unknown> } })?.response?.data ?? {};
      const texto: Record<string, string> = {};
      for (const [k, v] of Object.entries(dados)) texto[k] = Array.isArray(v) ? String(v[0]) : String(v);
      setErros(texto);
      setAviso('');
    } finally {
      setGravando(false);
    }
  };

  const opcoes = (l: { value: string; label: string }[]) => l;
  const listaDeErros = errosEmLista(erros);

  return (
    <section ref={raiz} className="space-y-4 rounded-md border border-[var(--color-border)] p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Encaixar card</h2>
        <Button variant="ghost" onClick={onFechar}>Fechar</Button>
      </div>
      <p className="text-xs text-[var(--color-muted-foreground)]">
        Nada é gravado até confirmar. Você também pode arrastar o card no calendário para outro dia ou outro dev.
        Campos com <span className="text-red-500">*</span> são obrigatórios.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Nome <span className="text-red-500">*</span></Label>
            <div className={anel('nome')}><Input value={nome} onChange={(e) => setNome(e.target.value)} /></div>
            {erros.nome && <p className="text-xs text-red-600">{erros.nome}</p>}
          </div>
          <div className="space-y-1">
            <Label>Descrição / Instruções</Label>
            <Textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} />
          </div>
          <div className="space-y-1">
            <Label>Link do script</Label>
            <div className={anel('script_url')}><Input value={script} onChange={(e) => setScript(e.target.value)} /></div>
            {erros.script_url && <p className="text-xs text-red-600">{erros.script_url}</p>}
          </div>
          <div className="space-y-1">
            <Label>Projeto <span className="text-red-500">*</span></Label>
            <div className={anel('projeto')}><FilterSelect
              options={projetos.filter((p) => !p.arquivado).map((p) => ({ value: String(p.id), label: p.nome }))}
              value={projeto} onChange={setProjeto} placeholder="Projeto" /></div>
            {erros.projeto && <p className="text-xs text-red-600">{erros.projeto}</p>}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label>Área <span className="text-red-500">*</span></Label>
              <div className={anel('area')}><FilterSelect options={opcoes(CARD_AREAS_ATUAIS)} value={area} onChange={setArea} placeholder="Área" /></div>
              {erros.area && <p className="text-xs text-red-600">{erros.area}</p>}
            </div>
            <div className="space-y-1">
              <Label>Tipo <span className="text-red-500">*</span></Label>
              <div className={anel('tipo')}><FilterSelect options={opcoes(CARD_TYPES_ATUAIS)} value={tipo} onChange={setTipo} placeholder="Tipo" /></div>
              {erros.tipo && <p className="text-xs text-red-600">{erros.tipo}</p>}
            </div>
            <div className="space-y-1">
              <Label>Prioridade <span className="text-red-500">*</span></Label>
              <div className={anel('prioridade')}><FilterSelect options={opcoes(CARD_PRIORITIES_ATUAIS)} value={prioridade}
                onChange={setPrioridade} placeholder="Prioridade" /></div>
              {erros.prioridade && <p className="text-xs text-red-600">{erros.prioridade}</p>}
            </div>
          </div>
          <CamposNovosCard
            valores={novos}
            onChange={(p) => setNovos((v) => ({ ...v, ...p }))}
            exige
            podeEditarPrazo={hasPermission(user, 'edit_prazo_solicitante')}
            prazoJaGravado={false}
            piscarFaltantes={false}
            semDatasPrevistas
            erros={{ solicitante_id: erros.solicitante_id, contato_id: erros.contato_id,
              prazo_solicitante: erros.prazo_solicitante }}
          />
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Responsável (dev) <span className="text-red-500">*</span></Label>
            <div className={anel('responsavel')}><UserSelect users={usuarios} value={dev}
              onChange={(v) => { setDev(v); setManual(null); if (modo === 'manual') setModo('agora'); }}
              placeholder="Dev" /></div>
          </div>
          <div className="space-y-1">
            <Label>Modo</Label>
            <div className="space-y-1">
              {MODOS_DE_ENCAIXE.map((m) => (
                <label key={m.valor} className="flex cursor-pointer items-start gap-2 text-sm">
                  <input type="radio" name="modo-encaixe" className="mt-1" checked={modo === m.valor}
                    onChange={() => { setModo(m.valor); setManual(null); }} />
                  <span><span className="font-medium">{m.rotulo}</span>
                    <span className="block text-xs text-[var(--color-muted-foreground)]">{m.explica}</span></span>
                </label>
              ))}
              {manual && (
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  Início escolhido no calendário: {diaCurto(manual.inicio)} ({manual.duracao} dia(s) útil(eis)). Mudar o modo ou o dev volta ao início comum.
                </p>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label>Data de fim <span className="text-red-500">*</span></Label>
            <div className={anel('data_fim')}><Input type="date" value={dataFim} disabled={!!manual}
              onChange={(e) => { setDataFim(e.target.value); }} /></div>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              {modo === 'fila'
                ? 'Previstas: o card começa quando o dev ficar livre e dura o mesmo tanto de dias úteis.'
                : 'Datas reais: o início é o do modo, e a duração sai das datas.'}
            </p>
          </div>

          {sim && (
            <div className="space-y-2 rounded-md bg-[var(--color-muted)]/40 p-3 text-sm">
              <div>
                <strong>{nomeDoDev(sim.responsavel)}</strong>: de {diaCurto(sim.inicio)} a {diaCurto(sim.fim)}
                {' '}({sim.duracao} dia(s) útil(eis)). Livre em {diaCurto(sim.livre_em)}.
              </div>
              {sim.empurrados.length > 0 ? (
                <ul className="space-y-0.5 text-xs">
                  {sim.empurrados.map((e) => (
                    <li key={e.id}>↻ {e.nome}: {diaCurto(e.inicio_antes)}–{diaCurto(e.fim_antes)} →{' '}
                      {diaCurto(e.inicio_depois)}–{diaCurto(e.fim_depois)}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-[var(--color-muted-foreground)]">Nenhum card é empurrado.</div>
              )}
              <div className="space-y-1 border-t border-[var(--color-border)] pt-2 text-xs">
                {sim.sugestoes.fica_livre_mais_cedo && (
                  <div><strong>Fica livre mais cedo:</strong> {sim.sugestoes.fica_livre_mais_cedo.nome}
                    {' '}(entrega {diaCurto(sim.sugestoes.fica_livre_mais_cedo.entrega ?? '')}; {textoDaCarga(sim.sugestoes.fica_livre_mais_cedo)})
                    <Button variant="link" className="h-auto p-0 pl-2 text-xs"
                      onClick={() => { setDev(String(sim.sugestoes.fica_livre_mais_cedo!.dev)); setModo('fila'); setManual(null); }}>
                      Usar
                    </Button>
                    <Alternativas itens={sim.sugestoes.fica_livre_mais_cedo.alternativas}
                      detalhe={(a) => `entrega ${diaCurto(a.entrega ?? '')}`} />
                  </div>
                )}
                {sim.sugestoes.menor_impacto && (
                  <div><strong>Menor impacto:</strong> {sim.sugestoes.menor_impacto.nome}
                    {' '}({sim.sugestoes.menor_impacto.empurrados} empurrado(s),{' '}
                    {sim.sugestoes.menor_impacto.dias_de_atraso} dia(s) de atraso somados; {textoDaCarga(sim.sugestoes.menor_impacto)})
                    <Button variant="link" className="h-auto p-0 pl-2 text-xs"
                      onClick={() => { setDev(String(sim.sugestoes.menor_impacto!.dev)); setModo('agora'); setManual(null); }}>
                      Usar
                    </Button>
                    <Alternativas itens={sim.sugestoes.menor_impacto.alternativas}
                      detalhe={(a) => `${a.empurrados ?? 0} empurrado(s)`} />
                  </div>
                )}
              </div>
            </div>
          )}
          {tentou && faltando.length > 0 && (
            <div role="alert" className="rounded-md border border-red-500 bg-red-500/10 p-3 text-sm">
              <strong>Preencha os campos obrigatórios:</strong>
              <ul className="ml-4 list-disc">
                {faltando.map((c) => <li key={c}>{ROTULO_DO_CAMPO[c]}</li>)}
              </ul>
            </div>
          )}
          {listaDeErros.length > 0 && (
            <div role="alert" className="rounded-md border border-red-500 bg-red-500/10 p-3 text-sm">
              <strong>O servidor recusou o encaixe. Corrija:</strong>
              <ul className="ml-4 list-disc">
                {listaDeErros.map((l) => <li key={l}>{l}</li>)}
              </ul>
            </div>
          )}
          {aviso && (
            <div ref={avisoRef} role="status"
              className="flex items-center gap-2 rounded-md border border-emerald-500 bg-emerald-500/10 p-3 text-sm font-medium text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
              <span>{aviso} Pode encaixar outro ou fechar o painel.</span>
            </div>
          )}
          <Button disabled={gravando} onClick={confirmar}>
            {gravando ? 'Gravando…' : 'Confirmar encaixe'}
          </Button>
        </div>
      </div>
    </section>
  );
}
