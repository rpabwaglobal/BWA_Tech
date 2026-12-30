import { createContext, useContext } from 'react';
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import type { User } from '@/services/userService';

/**
 * Campos do card da TD. Cada um grava sozinho ao mudar (o texto, ao sair do campo),
 * porque a caixa "Próxima etapa", a pontuação e a prioridade sugerida vêm do servidor
 * e precisam reagir a cada preenchimento, sem um "Salvar" no meio.
 */
export type Edicao = {
  ini: Iniciativa;
  config: ConfiguracaoTD;
  usuarios: User[];
  pode: boolean;
  faltam: Set<string>;
  erros: Record<string, string>;
  /** `true` = gravou. */
  salvar: (parcial: Record<string, unknown>) => Promise<boolean>;
};

export const EdicaoContext = createContext<Edicao | null>(null);
export function useEdicao(): Edicao {
  const e = useContext(EdicaoContext);
  if (!e) throw new Error('Campo da TD fora do EdicaoContext');
  return e;
}
