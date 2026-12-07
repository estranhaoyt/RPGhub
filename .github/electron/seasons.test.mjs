import { describe, expect, it } from 'vitest';
import { easterSunday, iconName, seasonFor } from './seasons.mjs';

const at = (y, m, d) => new Date(y, m - 1, d, 12);

describe('ícones por época', () => {
  it('calcula a Páscoa', () => {
    expect(easterSunday(2026).getMonth()).toBe(3);
    expect(easterSunday(2026).getDate()).toBe(5);
    expect(easterSunday(2027).getDate()).toBe(28);
    expect(easterSunday(2027).getMonth()).toBe(2);
  });
  it('escolhe o ícone pela data', () => {
    expect(seasonFor(at(2026, 12, 6))).toBe('natal');
    expect(seasonFor(at(2026, 12, 25))).toBe('natal');
    expect(seasonFor(at(2026, 12, 31))).toBe('ano-novo');
    expect(seasonFor(at(2027, 1, 6))).toBe('ano-novo');
    expect(seasonFor(at(2027, 1, 7))).toBe('padrao');
    expect(seasonFor(at(2027, 2, 14))).toBe('namorados');
    expect(seasonFor(at(2026, 3, 29))).toBe('pascoa'); // domingo de Ramos
    expect(seasonFor(at(2026, 4, 5))).toBe('pascoa');
    expect(seasonFor(at(2026, 4, 6))).toBe('pascoa');
    expect(seasonFor(at(2026, 4, 7))).toBe('padrao');
    expect(seasonFor(at(2026, 6, 23))).toBe('sao-joao');
    expect(seasonFor(at(2026, 10, 31))).toBe('halloween');
    expect(seasonFor(at(2026, 11, 2))).toBe('padrao');
    expect(seasonFor(at(2026, 8, 15))).toBe('padrao');
  });
  it('respeita a escolha manual', () => {
    expect(iconName('padrao', at(2026, 12, 25))).toBe('padrao');
    expect(iconName('halloween', at(2026, 12, 25))).toBe('halloween');
    expect(iconName('auto', at(2026, 12, 25))).toBe('natal');
    expect(iconName(undefined, at(2026, 6, 24))).toBe('sao-joao');
    expect(iconName('../x', at(2026, 8, 1))).toBe('padrao');
  });
});
