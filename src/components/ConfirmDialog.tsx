import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content p-6" aria-describedby="confirm-description">
          <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
            {title}
          </Dialog.Title>
          <Dialog.Description
            id="confirm-description"
            className="mt-2 text-[13px] leading-5 text-muted"
          >
            {description}
          </Dialog.Description>
          <div className="mt-6 flex items-center justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose} autoFocus>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
