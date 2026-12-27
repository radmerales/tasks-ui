import { useEffect, useState } from 'react';
import { millisecondsUntilNextLocalMidnight, todayString } from './dates';

/** Today's local calendar date, refreshed at midnight and when the tab becomes visible. */
export function useToday(): string {
  const [today, setToday] = useState(() => todayString());

  useEffect(() => {
    let timer: number | undefined;

    const refresh = () => {
      setToday(todayString());
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, millisecondsUntilNextLocalMidnight());
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    timer = window.setTimeout(refresh, millisecondsUntilNextLocalMidnight());
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, []);

  return today;
}
