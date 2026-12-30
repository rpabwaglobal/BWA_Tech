import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SeletorDeContato } from '@/components/CamposNovosCard';
import { hojeIso } from '@/lib/transformacao';
import type { User } from '@/services/userService';
import type { AbaDoCard, Avaliacao, ConfiguracaoTD, DadoDaTD, Iniciativa } from '@/services/transformacaoService';
import { SeletorDeSolicitante } from './campos';
import { DadosDaTD } from './DadosDaTD';
import { ListaDeFaltas } from './IniciativaDialog';

/** O servidor não deixou passar: o que falta, com atalho para cada campo (RF-02). */
export function RecusaDialog({ ini, avaliacao, irPara, fechar }: {
  ini: Iniciativa; avaliacao: Avaliacao; irPara: (aba: AbaDoCard, campo: string) => void; fechar: () => void;
}) {
  const faltam = avaliacao.exigencias.filter((e) => !e.ok);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()} containerClassName="max-w-xl">
      <DialogContent onClose={fechar} className="space-y-[16px]">
        <DialogHeader><DialogTitle>Não dá para ir para "{avaliacao.destino_nome}"</DialogTitle></DialogHeader>
        <p className="text-sm text-[var(--color-muted-foreground)]">
          {avaliacao.motivo || `"${ini.nome}" continua em ${ini.etapa_nome}. Falta:`}
        </p>
        {!avaliacao.motivo && <ListaDeFaltas exigencias={faltam} irPara={(aba, campo) => irPara(aba || 'resumo', campo)} />}
        <div className="flex justify-end"><Button variant="outline" onClick={fechar}>Fechar</Button></div>
      </DialogContent>
    </Dialog>
  );
}

/** A conferência antes de entregar aos devs (RF-30). Os dados vêm prontos do servidor. */
export function PassagemDialog({ ini, conferencia, direto, ocupado, confirmar, fechar }: {
  ini: Iniciativa; conferencia: DadoDaTD[]; direto: boolean; ocupado: boolean;
  confirmar: () => void; fechar: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && !ocupado && fechar()} containerClassName="max-w-2xl">
      <DialogContent onClose={fechar} className="space-y-[16px]">
        <DialogHeader><DialogTitle>Passar "{ini.nome}" para os devs</DialogTitle></DialogHeader>
        <p className="text-sm text-[var(--color-muted-foreground)]">
          {direto
            ? 'A demanda vai para Aprovações sem passar pela descoberta. Confira o que a Tecnologia vai receber.'
            : 'A demanda vai para Aprovações. Confirme que o dono do processo e o Supervisor de Tecnologia aprovaram a passagem e confira o que a Tecnologia vai receber.'}
        </p>
        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-[var(--color-border)] p-4"><DadosDaTD dados={conferencia} /></div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={fechar} disabled={ocupado}>Cancelar</Button>
          <Button onClick={confirmar} disabled={ocupado}>{ocupado ? 'Criando…' : 'Criar demanda'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Correção na homologação (RF-38): um Bug para os devs, já vinculado. */
export function CorrecaoDialog({ ini, usuarios, abrir, fechar }: {
  ini: Iniciativa; usuarios: User[]; fechar: () => void;
  abrir: (corpo: { nome: string; descricao: string; projeto: number; responsavel: number | null }) => Promise<boolean>;
}) {
  const projetos = [...new Map(ini.vinculos.map((v) => [v.projeto, v.projeto_nome]))];
  // Os devs dos cards vinculados entram mesmo fora da lista: senão o campo diria
  // "Sem responsável" e enviaria a pessoa sugerida.
  const pessoas = new Map(usuarios.map((u) => [String(u.id), `${u.first_name} ${u.last_name}`.trim() || u.username]));
  for (const x of ini.vinculos) {
    if (x.responsavel && !pessoas.has(String(x.responsavel))) pessoas.set(String(x.responsavel), x.responsavel_nome);
  }
  const [v, setV] = useState({
    nome: '', descricao: '', projeto: String(projetos[0]?.[0] ?? ''), responsavel: String(ini.vinculos[0]?.responsavel ?? ''),
  });
  const [enviando, setEnviando] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && fechar()}>
      <DialogContent onClose={fechar}>
        <form className="space-y-[16px]" onSubmit={async (e) => {
          e.preventDefault();
          setEnviando(true);
          const ok = await abrir({
            nome: v.nome.trim(), descricao: v.descricao.trim(), projeto: Number(v.projeto),
            responsavel: v.responsavel ? Number(v.responsavel) : null,
          });
          setEnviando(false);
          if (ok) fechar();
        }}>
          <DialogHeader><DialogTitle>Abrir correção</DialogTitle></DialogHeader>
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Cria um card do tipo Bug para os devs, sem passar por Aprovações. "{ini.nome}" continua em Homologação.
          </p>
          <div className="space-y-1.5"><Label htmlFor="td-cor-nome">Nome *</Label>
            <Input id="td-cor-nome" maxLength={200} value={v.nome} onChange={(e) => setV({ ...v, nome: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="td-cor-desc">O que corrigir *</Label>
            <Textarea id="td-cor-desc" rows={4} value={v.descricao} onChange={(e) => setV({ ...v, descricao: e.target.value })} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Projeto *</Label>
              <FilterSelect clearable={false} value={v.projeto} onChange={(x) => setV({ ...v, projeto: x })}
                options={projetos.map(([id, nome]) => ({ value: String(id), label: nome }))} /></div>
            <div className="space-y-1.5"><Label>Responsável</Label>
              <FilterSelect value={v.responsavel} onChange={(x) => setV({ ...v, responsavel: x })} placeholder="Sem responsável"
                options={[...pessoas].map(([value, label]) => ({ value, label }))} /></div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
            <Button type="submit" disabled={enviando || !v.nome.trim() || !v.descricao.trim() || !v.projeto}>
              {enviando ? 'Abrindo…' : 'Abrir correção'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InviabilizarDialog({ ini, config, confirmar, fechar }: {
  ini: Iniciativa; config: ConfiguracaoTD; confirmar: (motivo: string, observacao: string) => void; fechar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [observacao, setObservacao] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent onClose={fechar}>
        <form className="space-y-[16px]" onSubmit={(e) => { e.preventDefault(); confirmar(motivo, observacao); }}>
          <DialogHeader><DialogTitle>Inviabilizar "{ini.nome}"</DialogTitle></DialogHeader>
          <p className="text-sm text-[var(--color-muted-foreground)]">O card sai do funil, continua consultável e pode ser reaberto na Entrada.</p>
          {/* À vista, e não numa lista suspensa: são poucos, e a lista abria cortada pela altura deste diálogo. */}
          <fieldset className="space-y-[4px]">
            <legend className="mb-1.5 text-sm font-medium">Motivo *</legend>
            {config.opcoes.motivo_inviabilizacao.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-muted)] has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-muted)]">
                <input type="radio" name="td-motivo" value={o.value} checked={motivo === o.value} onChange={() => setMotivo(o.value)} />
                {o.label}
              </label>
            ))}
          </fieldset>
          <div className="space-y-1.5"><Label htmlFor="td-obs">Observação</Label>
            <Textarea id="td-obs" value={observacao} onChange={(e) => setObservacao(e.target.value)} /></div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" variant="destructive" disabled={!motivo}>Inviabilizar</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BloquearDialog({ ini, confirmar, fechar }: {
  ini: Iniciativa; fechar: () => void;
  confirmar: (corpo: { motivo: string; de_quem: string; desde: string }) => void;
}) {
  const [corpo, setCorpo] = useState({ motivo: '', de_quem: '', desde: hojeIso() });
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent onClose={fechar}>
        <form className="space-y-[16px]" onSubmit={(e) => { e.preventDefault(); confirmar(corpo); }}>
          <DialogHeader><DialogTitle>Bloquear "{ini.nome}"</DialogTitle></DialogHeader>
          <p className="text-sm text-[var(--color-muted-foreground)]">O card fica em {ini.etapa_nome} e não avança até ser desbloqueado.</p>
          <div className="space-y-1.5"><Label htmlFor="td-motivo">Motivo *</Label>
            <Textarea id="td-motivo" value={corpo.motivo} onChange={(e) => setCorpo({ ...corpo, motivo: e.target.value })} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="td-dequem">De quem depende *</Label>
              <Input id="td-dequem" maxLength={150} value={corpo.de_quem} onChange={(e) => setCorpo({ ...corpo, de_quem: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="td-desde">Desde</Label>
              <Input id="td-desde" type="date" max={hojeIso()} value={corpo.desde} onChange={(e) => setCorpo({ ...corpo, desde: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={!corpo.motivo.trim() || !corpo.de_quem.trim() || !corpo.desde}>Bloquear</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const VAZIA = {
  nome: '', descricao: '', solicitante_id: '', unidade: '', como_e_hoje: '', dono_processo: '', volume: '',
  horas_mes: '', prazo_solicitante: '', tipos_retorno: [] as string[],
};

/** Nova demanda (RF-21): preenchida pela TD com o que o setor pediu. */
export function NovaDemandaDialog({ config, criar, fechar }: {
  config: ConfiguracaoTD; fechar: () => void;
  /** Devolve os erros por campo; vazio = criou. */
  criar: (corpo: Record<string, unknown>) => Promise<Record<string, string>>;
}) {
  const [v, setV] = useState(VAZIA);
  const [contato, setContato] = useState({ contato_id: '', contato_nome: '', contato_setor: '' });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const mudar = (p: Partial<typeof VAZIA>) => setV((a) => ({ ...a, ...p }));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    // Opcional vazio não vai: '' não é número nem data.
    const corpo = Object.fromEntries(Object.entries({ ...v, contato_id: contato.contato_id })
      .filter(([k, x]) => x !== '' || ['nome', 'descricao', 'solicitante_id', 'contato_id'].includes(k)));
    const novos = await criar(corpo);
    setErros(novos);
    setEnviando(false);
  };
  const erro = (c: string) => erros[c] && <p className="text-xs text-[var(--color-destructive)]">{erros[c]}</p>;

  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && fechar()} containerClassName="max-w-2xl">
      <DialogContent onClose={fechar}>
        <form className="space-y-[16px]" onSubmit={enviar} noValidate>
          <DialogHeader><DialogTitle>Nova demanda</DialogTitle></DialogHeader>
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Entra em Entrada e o Líder TD é avisado. Depois passa pela triagem, espera a vez na fila e começa a descoberta.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Solicitante *</Label>
              <SeletorDeSolicitante valor={v.solicitante_id} onChange={(x) => mudar({ solicitante_id: x })} />{erro('solicitante_id')}</div>
            <div className="space-y-1.5"><Label>Contato *</Label>
              <SeletorDeContato valor={contato} limpavel
                onEscolher={(c) => setContato({ contato_id: c?.id ?? '', contato_nome: c?.nome ?? '', contato_setor: c?.setor ?? '' })} />{erro('contato_id')}</div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="nd-nome">Nome *</Label>
              <Input id="nd-nome" maxLength={200} value={v.nome} onChange={(e) => mudar({ nome: e.target.value })} />{erro('nome')}</div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="nd-desc">Descrição *</Label>
              <Textarea id="nd-desc" rows={4} value={v.descricao} onChange={(e) => mudar({ descricao: e.target.value })} />{erro('descricao')}</div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="nd-hoje">Como é feito hoje</Label>
              <Textarea id="nd-hoje" rows={2} value={v.como_e_hoje} onChange={(e) => mudar({ como_e_hoje: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Tipo de retorno *</Label>
              <FilterSelect multiple options={config.opcoes.tipos_retorno} values={v.tipos_retorno} placeholder="Selecionar"
                onValuesChange={(x) => mudar({ tipos_retorno: x })} />{erro('tipos_retorno')}</div>
            <div className="space-y-1.5"><Label>Unidade</Label>
              <FilterSelect options={config.opcoes.unidade} value={v.unidade} placeholder="Selecionar" onChange={(x) => mudar({ unidade: x })} />{erro('unidade')}</div>
            <div className="space-y-1.5"><Label htmlFor="nd-dono">Dono do processo</Label>
              <Input id="nd-dono" maxLength={150} value={v.dono_processo} onChange={(e) => mudar({ dono_processo: e.target.value })} />{erro('dono_processo')}</div>
            <div className="space-y-1.5"><Label htmlFor="nd-vol">Volume</Label>
              <Input id="nd-vol" maxLength={200} placeholder="Ex.: 300 empresas por mês" value={v.volume} onChange={(e) => mudar({ volume: e.target.value })} />{erro('volume')}</div>
            <div className="space-y-1.5"><Label htmlFor="nd-horas">Horas gastas por mês</Label>
              <Input id="nd-horas" type="number" min={0} step="any" value={v.horas_mes} onChange={(e) => mudar({ horas_mes: e.target.value })} />{erro('horas_mes')}</div>
            <div className="space-y-1.5"><Label htmlFor="nd-prazo">Prazo para o solicitante</Label>
              <Input id="nd-prazo" type="date" value={v.prazo_solicitante} onChange={(e) => mudar({ prazo_solicitante: e.target.value })} />{erro('prazo_solicitante')}</div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
            <Button type="submit" disabled={enviando}>{enviando ? 'Criando…' : 'Criar demanda'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
