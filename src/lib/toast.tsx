import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: string;
  action?: ToastAction;
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
  closing?: boolean;
}

/** Matches the toast-out animation duration so the fade finishes before unmounting. */
const TOAST_EXIT_MS = 170;

interface ToastContextValue {
  toast(options: ToastOptions): void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => {
      if (!current.some((item) => item.id === id && !item.closing)) return current;
      return current.map((item) => (item.id === id ? { ...item, closing: true } : item));
    });
    const exitTimer = window.setTimeout(() => {
      timers.current.delete(id);
      setToasts((current) => current.filter((item) => item.id !== id));
    }, TOAST_EXIT_MS);
    timers.current.set(id, exitTimer);
  }, []);

  const toast = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current;
      nextId.current += 1;

      setToasts((current) => {
        const next = [...current, { ...options, id }];
        return next.slice(-3);
      });

      const timer = window.setTimeout(() => dismiss(id), options.duration ?? 5000);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      for (const timer of activeTimers.values()) window.clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[100] flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`flex max-w-[min(100%,460px)] items-center gap-3 rounded-xl bg-[#292827] px-4 py-2.5 text-[13px] text-white shadow-pop ${
              item.closing ? 'pointer-events-none animate-toast-out' : 'pointer-events-auto animate-toast-in'
            }`}
          >
            <span className="min-w-0">{item.message}</span>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  item.action?.onClick();
                  dismiss(item.id);
                }}
                className="shrink-0 rounded px-1 font-semibold text-[#ffb3aa] transition-colors hover:text-white focus-visible:outline-white"
              >
                {item.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}
