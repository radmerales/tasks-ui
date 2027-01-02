import { Check } from 'lucide-react';
import { cn } from '../lib/cn';
import { statusActionLabel, statusLabel, statusPreviousActionLabel } from '../lib/task-status';
import type { TaskStatus } from '../types';

interface TaskStatusButtonProps {
  status: TaskStatus;
  taskTitle: string;
  onToggle: (reverse?: boolean, origin?: { x: number; y: number }) => void;
  disabled?: boolean;
  small?: boolean;
  /** Habits label their middle state "Partial" and paint the bottom half of the circle. */
  isHabit?: boolean;
  ariaLabel?: string;
  title?: string;
  testId?: string;
  className?: string;
}

/**
 * Three-state task control shared by root tasks and nested subtask elements:
 * todo = empty circle, doing/partial = bottom half-filled circle, done = filled circle with check.
 */
export function TaskStatusButton({
  status,
  taskTitle,
  onToggle,
  disabled = false,
  small = false,
  isHabit = false,
  ariaLabel,
  title,
  testId = 'task-status',
  className,
}: TaskStatusButtonProps) {
  const isDone = status === 'done';
  const isDoing = status === 'doing';
  const nextLabel = statusActionLabel(status, isHabit);
  const previousLabel = statusPreviousActionLabel(status, isHabit);

  return (
    <button
      type="button"
      aria-label={ariaLabel ?? `Mark "${taskTitle}" as ${nextLabel}`}
      title={
        title ??
        `${statusLabel(status, isHabit)} — click to mark as ${nextLabel}; Ctrl-click to mark as ${previousLabel}`
      }
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onToggle(event.ctrlKey || event.metaKey, {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }}
      data-testid={testId}
      data-status={status}
      data-habit={isHabit ? 'true' : undefined}
      className={cn(
        'group/status relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border-[1.5px] transition-all disabled:cursor-not-allowed disabled:opacity-60',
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
          className="status-doing-fill"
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
