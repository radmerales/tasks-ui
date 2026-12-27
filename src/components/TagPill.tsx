import { X } from 'lucide-react';
import { cn } from '../lib/cn';
import { tagColorIndex } from '../lib/tags';

interface TagPillProps {
  tag: string;
  onClick?: () => void;
  onRemove?: () => void;
  className?: string;
  title?: string;
}

export function TagPill({ tag, onClick, onRemove, className, title }: TagPillProps) {
  const toneClass = `tag-tone-${tagColorIndex(tag)}`;
  const base = cn(
    'inline-flex h-[21px] max-w-full items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-medium whitespace-nowrap',
    toneClass,
    className,
  );

  if (onRemove) {
    return (
      <span className={base}>
        <span className="truncate">#{tag}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove tag #${tag}`}
          className="-mr-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-current transition-colors hover:bg-black/10"
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      </span>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
        title={title ?? `Filter by #${tag}`}
        className={cn(base, 'transition-[filter] hover:brightness-[0.96]')}
      >
        <span className="truncate">#{tag}</span>
      </button>
    );
  }

  return (
    <span className={base} title={title}>
      <span className="truncate">#{tag}</span>
    </span>
  );
}
