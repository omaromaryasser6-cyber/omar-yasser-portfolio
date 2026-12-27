import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const PlayerContext = createContext(null);

export function PlayerProvider({ children }) {
  const [active, setActive] = useState(null);

  const openVideo = useCallback((item) => {
    if (item) setActive(item);
  }, []);

  const closeVideo = useCallback(() => setActive(null), []);

  const value = useMemo(() => ({ active, openVideo, closeVideo }), [active, openVideo, closeVideo]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (!context) throw new Error('usePlayer must be used inside a PlayerProvider');
  return context;
}
