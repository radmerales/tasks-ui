import { Menu, Plus, Search } from 'lucide-react';
import { Logo } from './Logo';

interface MobileHeaderProps {
  onOpenNav: () => void;
  onOpenQuickAdd: () => void;
  onOpenCommands: () => void;
}

export function MobileHeader({ onOpenNav, onOpenQuickAdd, onOpenCommands }: MobileHeaderProps) {
  return (
    <header className="grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-line bg-canvas px-2 md:hidden">
      <button
        type="button"
        className="icon-btn h-9 w-9 justify-self-start"
        onClick={onOpenNav}
        aria-label="Open navigation"
      >
        <Menu size={20} />
      </button>
      <Logo className="justify-self-center" />
      <div className="flex items-center gap-0.5 justify-self-end">
        <button
          type="button"
          className="icon-btn h-9 w-9"
          onClick={onOpenCommands}
          aria-label="Open command panel"
        >
          <Search size={19} />
        </button>
        <button
          type="button"
          className="icon-btn h-9 w-9 text-accent hover:bg-accent-soft hover:text-accent"
          onClick={onOpenQuickAdd}
          aria-label="Add task"
        >
          <Plus size={21} strokeWidth={2.4} />
        </button>
      </div>
    </header>
  );
}
