import { useCallback, useEffect, useRef, useState } from 'react';
import { carregarPendencias, SEM_PENDENCIAS, type Pendencias } from '@/services/aprovacoesService';

/**
 * As filas do painel Aprovações, atualizadas sozinhas quando o servidor avisa
 * (`solicitacoesChanged`). `ativo` falso não pede nada.
 */
export function usePendencias(ativo: boolean) {
  const [pendencias, setPendencias] = useState<Pendencias>(SEM_PENDENCIAS);
  // Só até a primeira resposta: depois, a lista antiga fica enquanto a nova vem.
  const [carregando, setCarregando] = useState(true);
  const pedido = useRef(0);

  const recarregar = useCallback(() => {
    const este = ++pedido.current;
    return carregarPendencias().then((novas) => {
      // Só a resposta do pedido mais recente vale.
      if (este !== pedido.current) return;
      setPendencias(novas);
      setCarregando(false);
    });
  }, []);

  useEffect(() => {
    if (!ativo) return;
    void recarregar();
    let timer: number | undefined;
    // Uma rajada de avisos vira um pedido só.
    const agendar = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void recarregar(), 300);
    };
    window.addEventListener('solicitacoesChanged', agendar);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('solicitacoesChanged', agendar);
    };
  }, [ativo, recarregar]);

  return { pendencias, carregando, recarregar };
}
