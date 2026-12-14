import { useEffect, useRef, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

/**
 * Descrição / Instruções do card.
 *
 * A CAIXA É A DE SEMPRE: 4 linhas, e a pessoa estica pelo puxador do canto inferior
 * direito. A diferença é o TETO (`ALTURA_MAXIMA`): por mais que se arraste, a caixa
 * não passa dele, para que o "Link do Script" (logo abaixo) continue aparecendo
 * com a caixa no tamanho máximo. Passou do teto, a caixa rola por dentro.
 * Foram tentados crescimento automático e uma janela de "Expandir"; ambos foram
 * recusados no uso, então não voltam sem pedido.
 *
 * POR QUE O TEXTO MORA AQUI E NÃO NO ESTADO DA PÁGINA
 * O formulário de card vive em páginas gigantes (Projeto e Sprint). Quando cada
 * tecla atualizava o estado da página, a página inteira era renderizada de novo a
 * cada letra, e digitar ficava lento. Agora o que se digita fica no estado DESTE
 * componente (renderizá-lo é barato) e é repassado à página:
 *   - depois de uma pausa na digitação (`ATRASO_MS`);
 *   - ao sair do campo (blur).
 * O blur é o que garante o salvamento: para clicar em "Salvar" o foco sai do campo
 * antes, e o texto chega à página antes do clique ser tratado.
 */
// Teto da caixa, ajustado no uso: com a caixa no máximo e o modal sem rolar, a
// URL do "Link do Script" tem de aparecer INTEIRA na borda de baixo (com 60vh ela
// aparecia cortada ao meio, ~40 px a mais do que cabia). O que vem depois — links
// adicionais, feedback, arquivos — fica para rolar. Proporcional à janela (55vh) e
// limitado a 520 px em telas grandes.
const ALTURA_MAXIMA = 'min(520px, 55vh)';
const ATRASO_MS = 400;

export function DescricaoDoCard({
  id,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const temporizador = useRef<number | null>(null);
  const [texto, setTexto] = useState(value);
  // Há texto digitado que a página ainda não recebeu.
  const [pendente, setPendente] = useState(false);

  // Mudança vinda de fora (outro card aberto no mesmo formulário): só vale quando
  // não há nada sendo digitado, senão ela apagaria o que a pessoa está escrevendo.
  if (!pendente && value !== texto) setTexto(value);

  const enviar = (valor: string) => {
    if (temporizador.current !== null) {
      window.clearTimeout(temporizador.current);
      temporizador.current = null;
    }
    setPendente(false);
    onChange(valor);
  };

  const aoDigitar = (valor: string) => {
    setTexto(valor);
    setPendente(true);
    if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => enviar(valor), ATRASO_MS);
  };

  const aoSair = () => {
    if (pendente) enviar(texto);
  };

  // Sai da tela com texto ainda pendente (ex.: Esc logo após digitar): o envio é
  // descartado. Deixá-lo disparar depois escreveria o texto antigo no formulário
  // que a página já limpou, e ele apareceria no próximo "Novo Card".
  useEffect(
    () => () => {
      if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    },
    [],
  );

  return (
    <div className="space-y-[8px]">
      <Label htmlFor={id}>Descrição / Instruções</Label>
      <Textarea
        id={id}
        placeholder={placeholder}
        value={texto}
        onChange={(e) => aoDigitar(e.target.value)}
        onBlur={aoSair}
        disabled={disabled}
        rows={4}
        // O teto vai direto no elemento (e não só em classe) para valer sobre
        // qualquer altura que o arrasto do puxador produza.
        className="resize-y"
        style={{ maxHeight: ALTURA_MAXIMA }}
      />
    </div>
  );
}
