import { useEffect, useState } from 'react';
import { ExternalLink, Workflow } from 'lucide-react';
import { ROUTES } from '@/routes';
import { transformacaoService, type DadoDaTD, type OrigemTD } from '@/services/transformacaoService';

/** O que a TD manda para os devs, só leitura: conferência, Aprovações e card do dev. */
export function DadosDaTD({ dados }: { dados: DadoDaTD[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[180px_1fr]">
      {dados.map((d, n) => (
        <div key={`${d.rotulo}-${n}`} className="contents">
          <dt className="text-[var(--color-muted-foreground)]">{d.rotulo}</dt>
          <dd className="mb-1 min-w-0 whitespace-pre-wrap break-words sm:mb-0">
            {/^https?:\/\//i.test(d.url)
              ? <a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">{d.valor}<ExternalLink className="h-3 w-3" /></a>
              : d.valor}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** "Card da TD" (RF-34): de onde veio o card, com os dados de negócio a um clique. */
export function OrigemNaTD({ origem }: { origem: OrigemTD }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-muted)]/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Workflow className="h-4 w-4 shrink-0" />
        <span className="text-[var(--color-muted-foreground)]">Card da TD</span>
        {/* Nova aba: quem está com um card aberto pode ter edição por salvar. */}
        <a href={ROUTES.transformacaoCard(String(origem.id))} target="_blank" rel="noopener noreferrer"
          className="min-w-0 break-words font-medium underline underline-offset-4">#{origem.id} {origem.nome}</a>
        <span className="text-xs text-[var(--color-muted-foreground)]">{origem.etapa_nome}</span>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-[var(--color-muted-foreground)]">Dados de negócio</summary>
        <div className="mt-2"><DadosDaTD dados={origem.dados} /></div>
      </details>
    </div>
  );
}

/** No card do dev. Não mostra nada quando o card não veio da TD (ou enquanto carrega). */
export function CardDaTD({ cardId }: { cardId: string | number }) {
  const [achado, setAchado] = useState<{ card: string; origens: OrigemTD[] } | null>(null);
  useEffect(() => {
    let ativo = true;
    transformacaoService.origem([cardId])
      .then((r) => ativo && setAchado({ card: String(cardId), origens: r[String(cardId)] ?? [] }))
      .catch(() => undefined);
    return () => { ativo = false; };
  }, [cardId]);
  if (achado?.card !== String(cardId) || achado.origens.length === 0) return null;
  return <div className="space-y-[8px]">{achado.origens.map((o) => <OrigemNaTD key={o.id} origem={o} />)}</div>;
}
