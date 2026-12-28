import { Baby } from 'lucide-react';
import { cn } from '../lib/cn';

interface SubtaskIconProps {
  size?: number;
  className?: string;
}

/** Small badge marking a task row/card that represents a subtask. */
export function SubtaskIcon({ size = 12, className }: SubtaskIconProps) {
  return (
    <span
      role="img"
      aria-label="Subtask"
      title="Subtask"
      data-testid="subtask-icon"
      className={cn('inline-flex shrink-0 items-center text-faint', className)}
    >
      <Baby size={size} aria-hidden="true" />
    </span>
  );
}
