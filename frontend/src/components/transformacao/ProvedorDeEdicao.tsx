import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { camposQueFaltam } from '@/lib/transformacao';
import type { ConfiguracaoTD, Exigencia, Iniciativa } from '@/services/transformacaoService';
import type { User } from '@/services/userService';
import { EdicaoContext } from './contextoDeEdicao';

/** Grava e devolve os erros por campo (vazio = gravou; `null` = falhou sem
 *  ser culpa de um campo, e a página já avisou). */
export type SalvarTD = (id: number, parcial: Record<string, unknown>) => Promise<Record<string, string> | null>;

export function ProvedorDeEdicao({ ini, config, usuarios, salvar, exigencias, children }: {
  ini: Iniciativa; config: ConfiguracaoTD; usuarios: User[]; salvar: SalvarTD;
  exigencias?: Exigencia[]; children: ReactNode;
}) {
  const [erros, setErros] = useState<Record<string, string>>({});
  const gravar = useCallback((parcial: Record<string, unknown>) => {
    return salvar(ini.id, parcial).then((novos) => {
      setErros((e) => ({
        ...Object.fromEntries(Object.entries(e).filter(([k]) => !(k in parcial))), ...(novos ?? {}),
      }));
      return novos !== null && Object.keys(novos).length === 0;
    });
  }, [ini.id, salvar]);
  const valor = useMemo(() => ({
    ini, config, usuarios, erros, salvar: gravar,
    // Card inviabilizado é só consulta até ser reaberto (RF-28).
    pode: config.pode_editar && !ini.inviabilizacao,
    faltam: camposQueFaltam(exigencias),
  }), [ini, config, usuarios, erros, gravar, exigencias]);
  return <EdicaoContext.Provider value={valor}>{children}</EdicaoContext.Provider>;
}
