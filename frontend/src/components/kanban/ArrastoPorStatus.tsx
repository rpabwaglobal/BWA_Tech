import type { ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { cn } from '@/lib/utils';

/**
 * As duas peças do arrasto na visão "Por status" da sprint.
 *
 * Aqui é `useDraggable`, e não o `useSortable` do quadro do projeto: a coluna é
 * uma lista ordenada pela tela (filtros e ordenação escolhidos), então não há
 * "posição dentro da coluna" para o card ganhar — só a coluna de destino.
 *
 * O nó de origem NÃO recebe `transform`: quem anda com o card é o `DragOverlay`.
 * É de propósito, pela armadilha conhecida de animação CSS sobre nó posicionado
 * por transform — o de origem só fica esmaecido enquanto o clone viaja.
 */

export function CartaoArrastavel({
  cardId,
  desabilitado,
  children,
}: {
  cardId: string;
  desabilitado: boolean;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: cardId,
    disabled: desabilitado,
  });

  return (
    <div
      ref={setNodeRef}
      // Mesmo contrato do quadro do projeto: é por este atributo que
      // `assentarCard` encontra o nó depois que a lista se reorganiza.
      data-card-id={cardId}
      {...(desabilitado ? {} : attributes)}
      {...(desabilitado ? {} : listeners)}
      className={cn(
        // `touch-none`: sem `touch-action: none` o gesto vira rolagem da coluna
        // em tela de toque e o arrasto nunca começa.
        !desabilitado && 'touch-none cursor-grab',
        isDragging && 'opacity-40',
      )}
    >
      {children}
    </div>
  );
}

export function ColunaSoltavel({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={cn(className, isOver && 'coluna-recebendo')}>
      {children}
    </div>
  );
}
