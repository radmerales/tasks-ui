import { Check } from 'lucide-react';
import { cn } from '../lib/cn';

interface LogoProps {
  className?: string;
  showWordmark?: boolean;
}

export function Logo({ className, showWordmark = true }: LogoProps) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-brand text-white shadow-[inset_0_-1px_0_rgb(0_0_0/0.12)]"
      >
        <Check size={17} strokeWidth={3.2} />
      </span>
      {showWordmark && (
        <span className="text-[21px] leading-none font-bold tracking-[-0.035em] text-ink">
          Tasks
        </span>
      )}
    </div>
  );
}
