import type { SVGProps } from 'react';

/** Ícones simples (traço 24×24), sem dependências nem recursos externos. */
const PATHS = {
  chevron: 'M6 9l6 6 6-6',
  palette: 'M12 3a9 9 0 100 18h1.2a2.3 2.3 0 001.8-3.7 1.7 1.7 0 011.3-2.8H18a3 3 0 003-3A8.5 8.5 0 0012 3zM7.5 10h.01M10 6.8h.01M15 7.1h.01M17 10.5h.01',
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4M12 8a4 4 0 100 8 4 4 0 000-8z',
  moon: 'M20.5 14.5A8.5 8.5 0 019.5 3.5a8.7 8.7 0 1011 11z',
  zap: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  lock: 'M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z',
  users: 'M16 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM21 20v-1a4 4 0 00-3-3.9M16 4.1a3.5 3.5 0 010 6.8',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  token: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 15a3 3 0 100-6 3 3 0 000 6z',
  book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5zM6 19h13v2H6',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.5-4.5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  eyeHalf: 'M2 12s4-7 10-7 10 7 10 7M2 12h20M8 15.5h8M12 10a2 2 0 100 0',
  eyeOff: 'M3 3l18 18M10.6 6.1A9.7 9.7 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.8M6.5 7.6A17 17 0 002 12s4 6 10 6a9.6 9.6 0 003.3-.6M9.9 9.9a3 3 0 004.2 4.2',
  ruler: 'M3 17L17 3l4 4L7 21l-4-4zM7 13l2 2M10 10l2 2M13 7l2 2',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
  hand: 'M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V4a1.5 1.5 0 0 1 3 0v7M14 10.5V6a1.5 1.5 0 0 1 3 0v8M8 13l-1.6-2.2a1.5 1.5 0 0 0-2.4 1.8L7 18a6 6 0 0 0 5 3h2a5 5 0 0 0 5-5v-3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  grid: 'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
  save: 'M5 3h12l4 4v14H5zM8 3v6h8V3M8 21v-7h8v7',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5',
  backpack: 'M9 4a3 3 0 016 0M5 9a3 3 0 013-3h8a3 3 0 013 3v10a2 2 0 01-2 2H7a2 2 0 01-2-2V9zM8 14h8v4H8z',
  folder: 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z',
  play: 'M7 4l13 8-13 8V4z',
  x: 'M6 6l12 12M18 6L6 18',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  copy: 'M9 9h11v12H9zM5 15H4V3h12v1',
  sword: 'M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2',
  scroll: 'M8 21h11a2 2 0 002-2v-2H10v2a2 2 0 01-2 2zm0 0a2 2 0 01-2-2V5a2 2 0 00-2-2 2 2 0 00-2 2v2h3M19 17V5a2 2 0 00-2-2H6',
  chat: 'M21 12a8 8 0 01-11.5 7.2L3 21l1.8-6.2A8 8 0 1121 12z',
  power: 'M12 3v9M6.4 6.4a8 8 0 1011.2 0',
  expand: 'M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  dice: 'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM8 8h.01M16 8h.01M8 16h.01M16 16h.01M12 12h.01',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}
