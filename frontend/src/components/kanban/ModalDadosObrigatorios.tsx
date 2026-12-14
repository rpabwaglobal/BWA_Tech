import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** As três coisas que uma etapa de trabalho exige antes de receber um card. */
export type CampoObrigatorio =
  | 'responsavel' | 'data_inicio' | 'data_fim'
  // RF1: campos novos, exigidos de cards que não são de projeto de sistema.
  | 'prioridade' | 'area' | 'tipo' | 'solicitante' | 'contato'
  // Suporte: um chamado só é concluído com a descrição da resolução preenchida.
  | 'resolucao';

/**
 * OS RÓTULOS SÃO OS DO FORMULÁRIO, letra por letra.
 *
 * A mensagem anterior dizia "desenvolvedor atribuído" e o campo no formulário se
 * chama "Responsável" — quem lia o aviso procurava um campo com outro nome. O
 * aviso existe para mandar a pessoa a um lugar; ele tem de usar a placa que está
 * pendurada lá.
 */
const CAMPOS: Record<CampoObrigatorio, { rotulo: string; ajuda: string }> = {
  responsavel: {
    rotulo: 'Responsável',
    ajuda: 'quem vai tocar o card',
  },
  data_inicio: {
    rotulo: 'Data e Hora de Início',
    ajuda: 'preenchida sozinha ao entrar em desenvolvimento',
  },
  data_fim: {
    rotulo: 'Prazo de Entrega',
    ajuda: 'o prazo combinado para a entrega',
  },
  prioridade: { rotulo: 'Prioridade', ajuda: 'escolha uma das opções atuais' },
  area: { rotulo: 'Área', ajuda: 'escolha uma das opções atuais' },
  tipo: { rotulo: 'Tipo', ajuda: 'escolha uma das opções atuais' },
  solicitante: { rotulo: 'Solicitante', ajuda: 'quem pediu o trabalho' },
  contato: { rotulo: 'Contato', ajuda: 'com quem o time fala sobre o card' },
  resolucao: { rotulo: 'Descrição da resolução', ajuda: 'o que foi feito para resolver o chamado' },
};

/**
 * O AVISO DE QUE FALTAM DADOS PARA MOVER O CARD.
 *
 * Antes isto era o diálogo genérico de "Atenção" — o mesmo usado por outras
 * quinze mensagens da tela —, com a lista dos campos escrita dentro de um
 * parágrafo, e ele abria AO MESMO TEMPO que o formulário do card. Dois problemas:
 *
 * 1. OS DOIS EM CIMA UM DO OUTRO. O aviso aparecia sobre o card já aberto, então
 *    o primeiro contato com a tela era um empilhamento. Agora o card só abre
 *    quando este diálogo sai — uma coisa de cada vez, na ordem em que se pensa
 *    nelas: primeiro o que falta, depois onde preencher.
 * 2. A LISTA ERA TEXTO CORRIDO ("1. Data de entrega"), numerada dentro de uma
 *    frase. O que a pessoa precisa levar daqui é UM campo, e ele tem de sair da
 *    tela com destaque — não diluído num parágrafo que também explica a regra.
 *
 * QUEM DESTACA O CAMPO VAZIO É O FORMULÁRIO. Esta janela só diz o que falta, em
 * cores neutras (roxo da marca); o anel vermelho piscando e o asterisco dourado
 * ficam para o formulário, que é onde a pessoa vai preencher.
 */
export function ModalDadosObrigatorios({
  aberto,
  etapa,
  campos,
  onPreencher,
  onCancelar,
  nota,
}: {
  aberto: boolean;
  /** Troca a frase explicativa de baixo, quando "o formulário destaca o campo" não vale
   *  (o chamado do Suporte abre num diálogo próprio, sem esse destaque). */
  nota?: string;
  /** O nome da etapa de destino, como aparece na coluna. */
  etapa: string;
  campos: CampoObrigatorio[];
  /** O botão "Preencher agora": fecha o aviso E abre o formulário do card. */
  onPreencher: () => void;
  /** X, Esc e clique fora: só fecha o aviso e DESISTE do movimento. O card nunca saiu
   *  da coluna de origem (o aviso abre antes de qualquer alteração), então cancelar
   *  é apenas esquecer o movimento pendente. Antes, estes três caminhos abriam o
   *  formulário como o botão, e a pessoa não tinha como simplesmente desistir. */
  onCancelar: () => void;
}) {
  // O CONTEÚDO DURANTE A ANIMAÇÃO DE SAÍDA. Ao fechar, quem chama apaga a etapa e a
  // lista de campos na mesma hora, mas o diálogo ainda leva alguns instantes para
  // sumir. Redesenhar nesse intervalo com a lista vazia mostrava, por um instante,
  // uma janela com o título genérico "Faltam dados..." e nenhum campo. Por isso a
  // janela guarda o último conteúdo REAL e o mantém até desaparecer.
  const [exibido, setExibido] = useState({ etapa, campos });
  if (aberto && (exibido.etapa !== etapa || exibido.campos !== campos)) {
    setExibido({ etapa, campos });
  }
  const etapaExibida = aberto ? etapa : exibido.etapa;
  const camposExibidos = aberto ? campos : exibido.campos;
  const umCampoSo = camposExibidos.length === 1;

  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v) onCancelar(); }}>
      <DialogContent className="max-w-[520px]" onClose={onCancelar}>
        <DialogHeader>
          <DialogTitle>
            {umCampoSo ? 'Falta um dado para mover o card' : 'Faltam dados para mover o card'}
          </DialogTitle>
          <DialogDescription>
            {/* O NOME DA ETAPA ENTRA NA FRASE. "Esta etapa exige" obriga a pessoa
                a lembrar para onde arrastou; dizer o nome fecha a questão. */}
            A etapa <span className="font-semibold text-[var(--color-foreground)]">{etapaExibida}</span>{' '}
            só recebe cards com {umCampoSo ? 'este campo preenchido' : 'estes campos preenchidos'}:
          </DialogDescription>
        </DialogHeader>

        <ul className="mt-[4px] flex flex-col gap-[8px]">
          {camposExibidos.map((chave) => (
            <li
              key={chave}
              // Neutro com o roxo da marca: fundo do tema e uma barra lateral na cor
              // primária. A janela só AVISA o que falta; vermelho ou dourado a
              // fariam parecer um erro, e quem bloqueia de fato é o formulário.
              // As cores vêm das variáveis do tema, então acompanham claro/escuro.
              className="flex items-start gap-[10px] rounded-[8px] border border-[var(--color-border)] border-l-[3px] border-l-[var(--color-primary)] bg-[var(--color-muted)]/50 px-[14px] py-[11px]"
            >
              <span
                aria-hidden
                className="mt-[1px] text-[1.2em] font-bold leading-none text-[var(--color-primary)]"
              >
                *
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-[var(--color-foreground)]">
                  {CAMPOS[chave].rotulo}
                </span>
                <span className="mt-[1px] block text-sm text-[var(--color-muted-foreground)]">
                  {CAMPOS[chave].ajuda}
                </span>
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-[10px] text-sm text-[var(--color-muted-foreground)]">
          {/* Diz o que vai acontecer, e não o que o botão é. A pessoa precisa
              saber que o card NÃO ficou parado no meio do caminho. */}
          {nota ?? (
            <>
              O card continua em sua etapa atual até você preencher e salvar. No
              formulário, {umCampoSo ? 'o campo aparece destacado' : 'os campos aparecem destacados'}.
            </>
          )}
        </p>

        <DialogFooter>
          <Button type="button" onClick={onPreencher}>
            Preencher agora
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
