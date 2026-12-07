import { useEffect, useMemo, useState } from 'react';
import { MapMaker } from './mapmaker/MapMaker';
import { CharacterMaker } from './charmaker/CharacterMaker';
import { Launcher } from './components/Launcher';
import { Toasts } from './components/ui';
import { PlayerApp } from './live/PlayerApp';
import { Shell } from './shell/Shell';
import { SkinRoot, StyleHost } from './shell/StyleHost';
import { isDirty, useApp } from './state/app';

/** /join/<convite> e /play são a mesa dos jogadores; tudo o resto é a área do mestre. */
export const isPlayerPath = (pathname: string) => pathname === '/play' || pathname.startsWith('/join/');

export default function App() {
  if (typeof window !== 'undefined' && isPlayerPath(window.location.pathname)) {
    return (
      <>
        <StyleHost />
        <PlayerApp />
        <Toasts />
      </>
    );
  }
  return <MasterApp />;
}

function MasterApp() {
  const current = useApp((s) => s.current);
  const rawPending = useApp((s) => s.rawPending);
  const [maps, setMaps] = useState(typeof window !== 'undefined' && window.location.hash === '#mapas');
  const [sheets, setSheets] = useState(typeof window !== 'undefined' && window.location.hash === '#fichas');
  useEffect(() => {
    const on = () => { setMaps(window.location.hash === '#mapas'); setSheets(window.location.hash === '#fichas'); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const dirty = useMemo(() => isDirty(current), [current?.doc, current?.savedText]);

  // O programa pergunta antes de fechar se houver alterações por guardar.
  useEffect(() => {
    if (!dirty && !rawPending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, rawPending]);

  return (
    <>
      <StyleHost />
      {current ? <Shell /> : sheets ? <SkinRoot page="charmaker"><CharacterMaker onExit={() => { window.location.hash = ''; }} /></SkinRoot> : maps ? <SkinRoot page="mapmaker"><MapMaker onExit={() => { window.location.hash = ''; }} /></SkinRoot> : <Launcher />}
      <Toasts />
    </>
  );
}
