import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { SeletorDeContato } from '@/components/CamposNovosCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { emLista } from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import { transformacaoService, type ConfiguracaoTD, type ItemDoChecklist } from '@/services/transformacaoService';

/** O que cada etapa exige e quem aprova, mais o que o Líder TD configura (RF-09 e RF-12). */
export function EtapasRegras({ config, gravar }: {
  config: ConfiguracaoTD;
  /** Executa, troca a configuração da página e recarrega os cards. `false` = falhou. */
  gravar: (acao: () => Promise<ConfiguracaoTD>) => Promise<boolean>;
}) {
  const [limite, setLimite] = useState(String(config.limite_descoberta));
  const [sistemas, setSistemas] = useState(config.sistemas.join(', '));
  const [novo, setNovo] = useState('');
  const pode = config.pode_editar;
  const caixa = 'rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-5';

  return (
    <div className="space-y-[24px]">
      {config.fases.map((f) => (
        <section key={f.id} className="space-y-[8px]">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: f.cor }} />{f.id}
          </h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {config.etapas.filter((e) => e.fase === f.id).map((e) => (
              <article key={e.key} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4">
                <h3 className="font-semibold">{e.nome}</h3>
                <p className="mt-0.5 text-xs text-[var(--color-muted-foreground)]">{e.descricao}</p>
                {e.exige.length > 0 && (
                  <>
                    <p className="mt-3 text-xs font-medium">{f.id === 'Saída' ? 'Para entrar, exige' : 'Para sair, exige'}</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm">{e.exige.map((x) => <li key={x}>{x}</li>)}</ul>
                  </>
                )}
                <p className="mt-3 text-xs text-[var(--color-muted-foreground)]">Aprova: <b className="text-[var(--color-foreground)]">{e.aprova}</b></p>
                {e.automatica && (
                  <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
                    Avança sozinho, seguindo os cards dos devs.
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={cn(caixa, 'space-y-[12px]')}>
          <h2 className="font-semibold">Checklist de prontidão</h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Vale para todos os cards. Desligar um item tira a exigência e guarda o que já foi respondido.
          </p>
          <ol className="divide-y divide-[var(--color-border)]/60">
            {config.checklist.map((i) => <Item key={i.id} item={i} pode={pode} gravar={gravar} />)}
          </ol>
          {pode && (
            <form className="flex gap-2" onSubmit={async (e) => {
              e.preventDefault();
              if (novo.trim() && await gravar(() => transformacaoService.criarItem(novo.trim()))) setNovo('');
            }}>
              <Input value={novo} maxLength={250} onChange={(e) => setNovo(e.target.value)} placeholder="Novo item do checklist" />
              <Button type="submit" variant="outline" disabled={!novo.trim()} className="gap-1.5"><Plus className="h-4 w-4" />Incluir</Button>
            </form>
          )}
        </section>

        <div className="space-y-[16px]">
          <section className={cn(caixa, 'space-y-[8px] text-sm')}>
            <h2 className="font-semibold">Em qualquer etapa</h2>
            <p>Card bloqueado não avança, mas pode voltar ou ser inviabilizado. O bloqueio guarda o motivo, de quem se espera e desde quando.</p>
            <p>Inviabilizar exige o motivo. O card sai do funil, continua consultável e só reabre na Entrada.</p>
          </section>
          <section className={cn(caixa, 'space-y-[12px]')}>
            <h2 className="font-semibold">Contato da TD</h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Vai como Contato em todo card que passa para os devs, e recebe o formulário de feedback. Sem ele, nenhum card passa.
            </p>
            <SeletorDeContato valor={{ contato_id: config.contato_id, contato_nome: config.contato_nome, contato_setor: '' }}
              limpavel={false} desabilitado={!pode}
              onEscolher={(c) => c && void gravar(() => transformacaoService.salvarConfiguracao({ contato_id: c.id }))} />
          </section>
          <section className={cn(caixa, 'space-y-[12px]')}>
            <h2 className="font-semibold">Limite da descoberta</h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">Com o limite atingido, nenhum card sai da Fila priorizada.</p>
            <form className="flex items-center gap-2" onSubmit={(e) => {
              e.preventDefault();
              void gravar(() => transformacaoService.salvarConfiguracao({ limite_descoberta: Number(limite) }));
            }}>
              <Input type="number" min={1} max={50} className="w-24" value={limite} disabled={!pode}
                aria-label="Limite de cards em descoberta" onChange={(e) => setLimite(e.target.value)} />
              <span className="text-sm">cards</span>
              {pode && <Button type="submit" variant="outline" disabled={!limite || Number(limite) === config.limite_descoberta}>Salvar</Button>}
            </form>
          </section>
          <section className={cn(caixa, 'space-y-[12px]')}>
            <h2 className="font-semibold">Sistemas</h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">Opções de "Sistema que recebe" e "Sistemas envolvidos", separadas por vírgula.</p>
            <form className="flex gap-2" onSubmit={(e) => {
              e.preventDefault();
              void gravar(() => transformacaoService.salvarConfiguracao({ sistemas: emLista(sistemas) }));
            }}>
              <Input value={sistemas} disabled={!pode} aria-label="Lista de sistemas" onChange={(e) => setSistemas(e.target.value)} />
              {pode && <Button type="submit" variant="outline" disabled={sistemas === config.sistemas.join(', ')}>Salvar</Button>}
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}

function Item({ item, pode, gravar }: {
  item: ItemDoChecklist; pode: boolean; gravar: (a: () => Promise<ConfiguracaoTD>) => Promise<boolean>;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  if (texto !== null) {
    return (
      <li className="py-2">
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await gravar(() => transformacaoService.editarItem(item.id, { texto }))) setTexto(null);
        }}>
          <Input autoFocus value={texto} maxLength={250} aria-label="Texto do item" onChange={(e) => setTexto(e.target.value)} />
          <Button type="submit" size="sm" disabled={!texto.trim()}>Salvar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setTexto(null)}>Cancelar</Button>
        </form>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <span className={cn('flex-1', !item.ativo && 'text-[var(--color-muted-foreground)] line-through')}>{item.texto}</span>
      {pode && (
        <>
          <Button size="icon" variant="ghost" aria-label={`Editar "${item.texto}"`} onClick={() => setTexto(item.texto)}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Switch checked={item.ativo} aria-label={`Exigir "${item.texto}"`}
            onCheckedChange={(ativo: boolean) => void gravar(() => transformacaoService.editarItem(item.id, { ativo }))} />
        </>
      )}
    </li>
  );
}
