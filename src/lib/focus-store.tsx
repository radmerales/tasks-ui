import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  FOCUS_STORAGE_KEY,
  loadFocusData,
  sanitizeFocusData,
  saveFocusData,
  type FocusData,
  type FocusLogEntry,
  type FocusSettings,
} from './focus';

export interface FocusContextValue {
  focusData: FocusData;
  saveSettings(settings: FocusSettings): void;
  logFocusBlock(entry: FocusLogEntry): void;
}

const FocusContext = createContext<FocusContextValue | null>(null);

export function FocusProvider({ children }: { children: ReactNode }) {
  const [focusData, setFocusData] = useState<FocusData>(() => loadFocusData());

  useEffect(() => {
    saveFocusData(focusData);
  }, [focusData]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== FOCUS_STORAGE_KEY || !event.newValue) return;
      try {
        setFocusData(sanitizeFocusData(JSON.parse(event.newValue)));
      } catch {
        // Ignore malformed writes from other tabs.
      }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const saveSettings = useCallback((settings: FocusSettings) => {
    setFocusData((previous) => ({ ...previous, settings: { ...settings } }));
  }, []);

  const logFocusBlock = useCallback((entry: FocusLogEntry) => {
    setFocusData((previous) => ({ ...previous, log: [...previous.log, entry] }));
  }, []);

  const value = useMemo<FocusContextValue>(
    () => ({ focusData, saveSettings, logFocusBlock }),
    [focusData, logFocusBlock, saveSettings],
  );

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus(): FocusContextValue {
  const context = useContext(FocusContext);
  if (!context) {
    throw new Error('useFocus must be used within a FocusProvider');
  }
  return context;
}
