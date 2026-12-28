import dayjs from 'dayjs';
import { useEffect, useState } from 'react';

/** The time, as fine as minutes, and right again at once when the phone is picked up. */
export const useNow = () => {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const tick = () => setNow(dayjs());
    const timer = setInterval(tick, 20_000);
    const onShow = () => !document.hidden && tick();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  return now;
};
