import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Kbd } from './Kbd';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['t'], label: 'Open quick add' },
  { keys: ['/'], label: 'Open the command panel' },
  { keys: ['f'], label: 'Open the focus timer' },
  {
    keys: ['Ctrl/⌘', 'Enter'],
    label: 'In quick add: add the task and start adding subtasks inline',
  },
  {
    keys: ['Ctrl/⌘', 'Enter'],
    label: 'While adding subtasks inline: add another subtask to the main task',
  },
  { keys: ['Ctrl/⌘', 'Click'], label: 'Click a task status circle to step backward (Done → Doing → To do)' },
  { keys: ['Enter'], label: 'Add the task or subtask, or run the highlighted command' },
  { keys: ['Enter'], label: 'In a popup: confirm the primary action (save, delete, replace)' },
  { keys: ['Shift', 'Enter'], label: 'In a description field: insert a new line' },
  { keys: ['@'], label: 'In quick add: open date suggestions (Today, Tomorrow, Next week…)' },
  { keys: ['Esc'], label: 'Close quick add, a dialog, or the command panel' },
  { keys: ['↑', '↓'], label: 'Move through command panel results' },
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content p-6" aria-describedby="shortcuts-description">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
                Keyboard shortcuts
              </Dialog.Title>
              <Dialog.Description id="shortcuts-description" className="mt-1 text-[13px] leading-5 text-muted">
                Global shortcuts work outside fields. Quick-add and subtask shortcuts work in
                their own inputs.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn -mt-1 -mr-1" aria-label="Close dialog">
                <X size={17} />
              </button>
            </Dialog.Close>
          </div>
          <dl className="mt-5 divide-y divide-line">
            {SHORTCUTS.map((shortcut) => (
              <div key={shortcut.label} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[13px] text-ink">{shortcut.label}</dt>
                <dd className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 rounded-lg bg-sidebar px-3 py-2.5 text-xs leading-5 text-muted">
            On a phone or tablet, use the <span className="font-medium text-ink">+</span> button
            for quick add and the search button for the command panel.
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
