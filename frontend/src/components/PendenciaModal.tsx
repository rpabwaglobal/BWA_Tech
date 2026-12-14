import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';

interface PendenciaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (motivo: string) => Promise<void>;
  cardName: string;
  /**
   * Textos do pedido de motivo. O padrão é o de "Parado por Pendências"; a ida para
   * Inviabilizado reaproveita o mesmo diálogo (RF1) trocando só os textos, em vez
   * de manter uma cópia dele.
   */
  textos?: {
    titulo: string;
    descricao: (cardName: string) => string;
    placeholder: string;
    obrigatorio: string;
    erroAoSalvar: string;
  };
}

const TEXTOS_PENDENCIA = {
  titulo: 'Motivo da Pendência',
  descricao: (cardName: string) =>
    `Descreva o motivo pelo qual o card "${cardName}" está sendo movido para "Parado por Pendências".`,
  placeholder: 'Descreva o motivo da pendência...',
  obrigatorio: 'O motivo da pendência é obrigatório.',
  erroAoSalvar: 'Erro ao salvar pendência. Tente novamente.',
};

export function PendenciaModal({
  isOpen,
  onClose,
  onConfirm,
  cardName,
  textos = TEXTOS_PENDENCIA,
}: PendenciaModalProps) {
  const [motivo, setMotivo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!motivo.trim()) {
      setError(textos.obrigatorio);
      return;
    }

    setLoading(true);
    try {
      await onConfirm(motivo.trim());
      setMotivo('');
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.detail || textos.erroAoSalvar);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setMotivo('');
      setError('');
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent onClose={handleClose} className="max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{textos.titulo}</DialogTitle>
          <DialogDescription>{textos.descricao(cardName)}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-[16px] mt-[16px]">
          <div className="space-y-[8px]">
            <Label htmlFor="motivo-pendencia">Motivo *</Label>
            <Textarea
              id="motivo-pendencia"
              placeholder={textos.placeholder}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={5}
              required
              disabled={loading}
              className="resize-none"
            />
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Este motivo será registrado no log do card.
            </p>
          </div>

          {error && (
            <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={loading || !motivo.trim()}>
              {loading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Salvando...
                </>
              ) : (
                'Confirmar'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
