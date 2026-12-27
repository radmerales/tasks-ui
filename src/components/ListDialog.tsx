import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LIMITS } from '../lib/constants';

interface ListDialogProps {
  mode: 'create' | 'edit';
  initialName?: string;
  /** Returns an error message, or null when saved successfully. */
  onSubmit: (name: string) => string | null;
  onClose: () => void;
}

export function ListDialog({ mode, initialName = '', onSubmit, onClose }: ListDialogProps) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const title = mode === 'create' ? 'Add list' : 'Rename list';
  const submitLabel = mode === 'create' ? 'Add list' : 'Save name';

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const message = onSubmit(name);
    if (message) setError(message);
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content p-6" aria-describedby="list-dialog-description">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn -mt-1 -mr-1" aria-label="Close dialog">
                <X size={17} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description id="list-dialog-description" className="mt-1 text-[13px] text-muted">
            {mode === 'create'
              ? 'Group related tasks into a list.'
              : 'Choose a short, recognizable name.'}
          </Dialog.Description>
          <form onSubmit={handleSubmit} className="mt-4" noValidate>
            <label htmlFor="list-name" className="field-label">
              List name
            </label>
            <input
              id="list-name"
              autoFocus
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              maxLength={LIMITS.listName}
              placeholder="e.g. Work, Side project, Errands"
              className="text-field"
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? 'list-name-error' : undefined}
              autoComplete="off"
            />
            {error && (
              <p id="list-name-error" role="alert" className="mt-1.5 text-xs text-danger">
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {submitLabel}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
