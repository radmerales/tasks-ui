import * as Dialog from '@radix-ui/react-dialog';
import type { KeyboardEvent, ReactNode } from 'react';

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  open: boolean;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  description,
  open,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  /** Enter confirms the dialog's affirmative action from anywhere except explicit action buttons. */
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('button, a')) return;
    event.preventDefault();
    onConfirm();
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content p-6"
          aria-describedby="confirm-description"
          onKeyDown={handleKeyDown}
        >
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
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={onConfirm}
              autoFocus
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
