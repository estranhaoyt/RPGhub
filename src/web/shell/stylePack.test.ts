import { describe, expect, it } from 'vitest';
import { buildStyleCss, cleanCss, EMPTY_PACK, parseStylePack, serializeStylePack } from './stylePack';

describe('estilos', () => {
  it('rejeita ficheiros que não são estilos', () => {
    expect(parseStylePack('x')).toBeNull();
    expect(parseStylePack('{"kind":"outra"}')).toBeNull();
  });
  it('limpa o CSS perigoso e valores inválidos', () => {
    expect(cleanCss('@import url(http://a/b.css); a{background:url(http://x/y.png)} </style><b>')).not.toMatch(/@import|http|<\/style/i);
    const p = parseStylePack(JSON.stringify({ kind: 'rpg-style', global: { vars: { '--d-bg': '#000', 'x': '1', '--d-ink': 'red;}body{' }, radius: 999, fontSize: 5 }, pages: { nope: { css: 'a{}' }, table: { css: 'b{}' } } }))!;
    expect(p.global.vars).toEqual({ '--d-bg': '#000' });
    expect(p.global.radius).toBe(32);
    expect(p.global.fontSize).toBe(70);
    expect(Object.keys(p.pages)).toEqual(['table']);
  });
  it('exporta e volta a importar o mesmo estilo e gera CSS por página', () => {
    const pack = { ...EMPTY_PACK, name: 'T', pages: { player: { vars: { '--d-accent': '#fff' }, css: '.x{}' } } };
    const back = parseStylePack(serializeStylePack(pack))!;
    expect(back.pages.player?.vars['--d-accent']).toBe('#fff');
    const css = buildStyleCss(back);
    expect(css).toContain('html[data-page="player"]');
    expect(css).toContain('--accent: #fff !important');
    expect(buildStyleCss(EMPTY_PACK)).toBe('');
  });
});
