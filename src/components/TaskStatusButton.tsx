import { Check } from 'lucide-react';
import { cn } from '../lib/cn';
import { statusActionLabel, statusLabel, statusPreviousActionLabel } from '../lib/task-status';
import type { TaskStatus } from '../types';

interface TaskStatusButtonProps {
  status: TaskStatus;
  taskTitle: string;
  onToggle: (reverse?: boolean) => void;
  disabled?: boolean;
  small?: boolean;
  testId?: string;
  className?: string;
}

/**
 * Three-state task control shared by root tasks and nested subtask elements:
 * todo = empty circle, doing = half-filled circle, done = filled circle with check.
 */
export function TaskStatusButton({
  status,
  taskTitle,
  onToggle,
  disabled = false,
  small = false,
  testId = 'task-status',
  className,
}: TaskStatusButtonProps) {
  const isDone = status === 'done';
  const isDoing = status === 'doing';
  const nextLabel = statusActionLabel(status);
  const previousLabel = statusPreviousActionLabel(status);

  return (
    <button
      type="button"
      aria-label={`Mark "${taskTitle}" as ${nextLabel}`}
      title={`${statusLabel(status)} — click to mark as ${nextLabel}; Ctrl-click to mark as ${previousLabel}`}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(event.ctrlKey || event.metaKey);
      }}
      data-testid={testId}
      data-status={status}
      className={cn(
        'group/status flex shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all disabled:cursor-not-allowed disabled:opacity-60',
        small ? 'h-[17px] w-[17px]' : 'h-[19px] w-[19px]',
        isDone
          ? 'border-accent bg-accent text-white'
          : isDoing
            ? 'border-accent bg-canvas text-accent enabled:hover:bg-accent-soft'
            : 'border-[#bbb6b2] bg-canvas text-accent enabled:hover:border-accent enabled:hover:bg-accent-soft',
        className,
      )}
    >
      {isDone ? (
        <Check
          size={small ? 10 : 12}
          strokeWidth={3}
          aria-hidden="true"
        />
      ) : isDoing ? (
        <span
          aria-hidden="true"
          data-testid="status-doing-fill"
          className={cn(
            'status-doing-fill block rounded-full',
            small ? 'h-[9px] w-[9px]' : 'h-[11px] w-[11px]',
          )}
        />
      ) : (
        <Check
          size={small ? 10 : 12}
          strokeWidth={3}
          aria-hidden="true"
          className="opacity-0 transition-opacity group-hover/status:opacity-100 group-focus-visible/status:opacity-100"
        />
      )}
    </button>
  );
}
