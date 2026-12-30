import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import { SeletorDeContato } from '@/components/CamposNovosCard';
import { SeletorDeSolicitante } from '@/components/transformacao/campos';
import { demandasPendentes } from '@/services/aprovacoesService';
import {
  CARD_AREAS_ANTIGAS, CARD_AREAS_ATUAIS, CARD_PRIORITIES_ANTIGAS, CARD_PRIORITIES_ATUAIS,
  CARD_TYPES_ANTIGOS, CARD_TYPES_ATUAIS, cardService, opcoesDoCampo, type Card,
} from '@/services/cardService';
import { projectService } from '@/services/projectService';
import { transformacaoService } from '@/services/transformacaoService';
import {
  EVENTO_ABRIR_DEMANDAS,
  ehAutorDaDemanda,
  mensagemDeErro,
  type AbaDeDemanda,
} from '@/lib/demandas';

const SELECT =
  'flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm';

type Campos = {
  nome: string;
  descricao: string;
  script_url: string;
  area: string;
  tipo: string;
  prioridade: string;
  solicitante_id: string;
  contato_id: string;
  contato_nome: string;
  contato_setor: string;
};

const VAZIO: Campos = {
  nome: '', descricao: '', script_url: '', area: '', tipo: '', prioridade: '',
  solicitante_id: '', contato_id: '', contato_nome: '', contato_setor: '',
};

const camposDoCard = (c: Card): Campos => ({
  nome: c.nome, descricao: c.descricao || '', script_url: c.script_url || '',
  area: c.area, tipo: c.tipo, prioridade: c.prioridade,
  solicitante_id: c.solicitante_id || '', contato_id: c.contato_id || '',
  contato_nome: c.contato_nome || '', contato_setor: c.contato_setor || '',
});

/** O que vai para a API. Os nomes do contato são só da tela: o servidor os busca no Portal. */
const corpoDaDemanda = (v: Campos) => ({
  nome: v.nome, descricao: v.descricao || '', script_url: v.script_url || null,
  area: v.area, tipo: v.tipo, prioridade: v.prioridade,
  solicitante_id: v.solicitante_id, contato_id: v.contato_id,
});

function FormularioDaDemanda({
  valor, onChange, onEnviar, onCancelar, enviando, rotulo, erro, exigePessoas,
}: {
  valor: Campos;
  onChange: (v: Campos) => void;
  onEnviar: () => void;
  onCancelar?: () => void;
  enviando: boolean;
  rotulo: string;
  erro: string;
  /** Demanda nova: Solicitante e Contato obrigatórios (RF-49). A antiga não os tem. */
  exigePessoas: boolean;
}) {
  const set = (parcial: Partial<Campos>) => onChange({ ...valor, ...parcial });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar();
      }}
      className="space-y-4"
    >
      <div className="space-y-2">
        <Label htmlFor="demanda-nome">Nome *</Label>
        <Input
          id="demanda-nome"
          placeholder="Ex: Certidões PE"
          value={valor.nome}
          onChange={(e) => set({ nome: e.target.value })}
          required
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Solicitante{exigePessoas && ' *'}</Label>
          <SeletorDeSolicitante valor={valor.solicitante_id} onChange={(v) => set({ solicitante_id: v })} />
        </div>
        <div className="space-y-2">
          <Label>Contato{exigePessoas && ' *'}</Label>
          <SeletorDeContato valor={valor} limpavel={!exigePessoas}
            onEscolher={(c) => set({
              contato_id: c?.id ?? '', contato_nome: c?.nome ?? '', contato_setor: c?.setor ?? '',
            })} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="demanda-descricao">Descrição / Instruções</Label>
        <Textarea
          id="demanda-descricao"
          placeholder="Descreva o que precisa, requisitos, objetivos..."
          value={valor.descricao}
          onChange={(e) => set({ descricao: e.target.value })}
          rows={4}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="demanda-script">Link do Script</Label>
        <Input
          id="demanda-script"
          type="url"
          placeholder="https://exemplo.com/script..."
          value={valor.script_url}
          onChange={(e) => set({ script_url: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="demanda-area">Área *</Label>
          <select id="demanda-area" className={SELECT} value={valor.area}
            onChange={(e) => set({ area: e.target.value })} required>
            <option value="" disabled>Selecionar</option>
            {opcoesDoCampo(CARD_AREAS_ATUAIS, CARD_AREAS_ANTIGAS, valor.area).map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="demanda-tipo">Tipo *</Label>
          <select id="demanda-tipo" className={SELECT} value={valor.tipo}
            onChange={(e) => set({ tipo: e.target.value })} required>
            <option value="" disabled>Selecionar</option>
            {opcoesDoCampo(CARD_TYPES_ATUAIS, CARD_TYPES_ANTIGOS, valor.tipo).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="demanda-prioridade">Prioridade *</Label>
        <select id="demanda-prioridade" className={SELECT} value={valor.prioridade}
          onChange={(e) => set({ prioridade: e.target.value })} required>
          <option value="" disabled>Selecionar</option>
          {opcoesDoCampo(CARD_PRIORITIES_ATUAIS, CARD_PRIORITIES_ANTIGAS, valor.prioridade).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </div>
      {erro && (
        <div className="p-2 text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
          {erro}
        </div>
      )}
      <div className="flex justify-end gap-2">
        {onCancelar && (
          <Button type="button" variant="outline" onClick={onCancelar}>Cancelar</Button>
        )}
        <Button type="submit" disabled={enviando}>{enviando ? 'Enviando...' : rotulo}</Button>
      </div>
    </form>
  );
}

/**
 * Demandas recebidas (PRD RF9): é o "+ Card" com status Demandas recebidas, no
 * lugar do antigo "Criar Demanda" da tela de Projetos. Tem duas abas: criar a
 * demanda e "Minhas demandas", onde o autor edita ou retira a que ainda não foi
 * avaliada. Quem AVALIA usa o painel Aprovações.
 */
export function DemandasDialog() {
  const { user } = useAuth();
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<AbaDeDemanda>('nova');
  const [novo, setNovo] = useState<Campos>(VAZIO);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [minhas, setMinhas] = useState<Card[] | null>(null);
  const [daTD, setDaTD] = useState<Set<string>>(new Set());
  const [editando, setEditando] = useState<Card | null>(null);
  const [edicao, setEdicao] = useState<Campos>(VAZIO);
  const [retirando, setRetirando] = useState<string | null>(null);
  // Sobe a cada mudança, para a lista de "Minhas demandas" ser lida de novo.
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const abrir = (e: Event) => {
      const alvo = (e as CustomEvent<{ aba?: AbaDeDemanda }>).detail?.aba ?? 'nova';
      setAba(alvo);
      setErro('');
      setAviso('');
      setEditando(null);
      setRetirando(null);
      setAberto(true);
    };
    window.addEventListener(EVENTO_ABRIR_DEMANDAS, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_DEMANDAS, abrir);
  }, []);

  useEffect(() => {
    if (!aberto || aba !== 'minhas') return;
    let ativo = true;
    demandasPendentes()
      .then(async (todas) => {
        const suas = todas.filter((c) => ehAutorDaDemanda(c, user?.id));
        // A que veio da TD não se edita aqui: quem a recolhe é o card de lá.
        const origens = suas.length ? await transformacaoService.origem(suas.map((c) => c.id)).catch(() => ({})) : {};
        if (!ativo) return;
        setDaTD(new Set(Object.keys(origens)));
        setMinhas(suas);
      })
      .catch(() => {
        if (ativo) setMinhas([]);
      });
    return () => {
      ativo = false;
    };
  }, [aberto, aba, user?.id, versao]);

  const criar = async () => {
    // Os dois não são campos nativos: o `required` do navegador não os alcança.
    if (!novo.solicitante_id || !novo.contato_id) {
      setErro('Escolha o Solicitante e o Contato.');
      return;
    }
    setErro('');
    setEnviando(true);
    try {
      const projetos = await projectService.getAll();
      const sugestoes = projetos.find((p) => p.nome === 'Sugestões');
      if (!sugestoes) {
        setErro('O projeto Sugestões não existe. Peça a um administrador para criá-lo.');
        return;
      }
      await cardService.create({
        ...corpoDaDemanda(novo),
        projeto: sugestoes.id,
        status: 'a_desenvolver',
      });
      setNovo(VAZIO);
      setAviso('Demanda enviada. Quem avalia vai aceitar ou recusar.');
      window.dispatchEvent(new CustomEvent('solicitacoesChanged'));
      setMinhas(null);
      setVersao((v) => v + 1);
      setAba('minhas');
    } catch (e) {
      setErro(mensagemDeErro(e, 'Erro ao criar a demanda.'));
    } finally {
      setEnviando(false);
    }
  };

  const salvarEdicao = async () => {
    if (!editando) return;
    setErro('');
    setEnviando(true);
    try {
      await cardService.update(editando.id, corpoDaDemanda(edicao));
      setEditando(null);
      setMinhas(null);
      setAviso('Demanda atualizada.');
      window.dispatchEvent(new CustomEvent('solicitacoesChanged'));
      setVersao((v) => v + 1);
    } catch (e) {
      setErro(mensagemDeErro(e, 'Erro ao atualizar a demanda.'));
    } finally {
      setEnviando(false);
    }
  };

  const retirar = async (card: Card) => {
    // Dois cliques: o primeiro pede confirmação, o segundo apaga.
    if (retirando !== card.id) {
      setRetirando(card.id);
      return;
    }
    setErro('');
    try {
      await cardService.delete(card.id);
      setMinhas((atual) => (atual ?? []).filter((c) => c.id !== card.id));
      setRetirando(null);
      setAviso('Demanda retirada.');
      window.dispatchEvent(new CustomEvent('solicitacoesChanged'));
    } catch (e) {
      setErro(mensagemDeErro(e, 'Erro ao retirar a demanda.'));
    }
  };

  const abaClasse = (a: AbaDeDemanda) =>
    `rounded-md px-3 py-1.5 text-sm ${aba === a ? 'bg-[var(--color-accent)] font-semibold' : 'text-[var(--color-muted-foreground)]'}`;

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogContent className="max-w-[600px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Demandas recebidas</DialogTitle>
          <DialogDescription>
            Um pedido de trabalho novo. Entra na fila de Aprovações, e quem avalia aceita —
            escolhendo sprint, projeto e responsável — ou recusa.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <button type="button" className={abaClasse('nova')} onClick={() => { setAba('nova'); setErro(''); }}>
            Nova demanda
          </button>
          <button type="button" className={abaClasse('minhas')} onClick={() => { setAba('minhas'); setErro(''); }}>
            Minhas demandas
          </button>
        </div>
        {aviso && <p className="text-sm text-[var(--color-muted-foreground)]">{aviso}</p>}

        {aba === 'nova' ? (
          <FormularioDaDemanda
            valor={novo} onChange={setNovo} onEnviar={criar} enviando={enviando}
            rotulo="Criar demanda" erro={erro} exigePessoas
          />
        ) : editando ? (
          <FormularioDaDemanda
            valor={edicao} onChange={setEdicao} onEnviar={salvarEdicao} enviando={enviando}
            rotulo="Salvar" erro={erro} exigePessoas={false} onCancelar={() => setEditando(null)}
          />
        ) : minhas === null ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">Carregando…</p>
        ) : minhas.length === 0 ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Você não tem demandas esperando avaliação. Depois de aceita ou recusada, a demanda
            sai desta lista.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]">
            {minhas.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{c.nome}</div>
                  <div className="text-xs text-[var(--color-muted-foreground)]">
                    {c.area_display} · {c.tipo_display} · {c.prioridade_display}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  {daTD.has(String(c.id)) ? (
                    <span className="text-xs text-[var(--color-muted-foreground)]">Recolha pela Transformação Digital</span>
                  ) : (<>
                  <Button size="sm" variant="outline"
                    onClick={() => { setEdicao(camposDoCard(c)); setEditando(c); setErro(''); setAviso(''); }}>
                    Editar
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => retirar(c)}>
                    {retirando === c.id ? 'Confirmar retirada' : 'Retirar'}
                  </Button>
                  </>)}
                </div>
              </li>
            ))}
            {erro && <li className="py-2 text-sm text-[var(--color-destructive)]">{erro}</li>}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
