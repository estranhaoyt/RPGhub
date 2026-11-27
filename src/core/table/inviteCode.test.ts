import { describe, expect, it } from 'vitest';
import { inviteCode, parseAddress, parseInviteCode, parseShortCode } from '../../../electron/code.mjs';

describe('código de convite', () => {
  it('lê endereço, porta e segredo', () => {
    const p = parseInviteCode('192.168.1.20:5177/aB3x-_9');
    expect(p).toMatchObject({ host: '192.168.1.20', port: 5177, token: 'aB3x-_9', origin: 'http://192.168.1.20:5177' });
    expect(p?.joinUrl).toBe('http://192.168.1.20:5177/join/aB3x-_9');
  });
  it('aceita o link completo e a porta por omissão', () => {
    expect(parseInviteCode('http://10.0.0.4:6000/join/abc%2Bd')?.token).toBe('abc+d');
    expect(parseInviteCode('amigo.exemplo.com/xyz')?.port).toBe(5177);
  });
  it('recusa lixo', () => {
    for (const bad of ['', 'sem-barra', '/token', 'host:99999/t', 'ho st:1/t', 'host:5177/', 'javascript:alert(1)//x']) expect(parseInviteCode(bad)).toBeNull();
  });
  it('ida e volta com caracteres especiais', () => {
    const code = inviteCode('10.0.0.4', 5177, 'a/b+c');
    expect(parseInviteCode(code)?.token).toBe('a/b+c');
  });
});

describe('código por túnel https', () => {
  it('mantém https e a porta 443 implícita', () => {
    const p = parseInviteCode('https://tunel.exemplo.com/abc');
    expect(p?.origin).toBe('https://tunel.exemplo.com');
    expect(p?.joinUrl).toBe('https://tunel.exemplo.com/join/abc');
  });
});

describe('endereço e código curto', () => {
  it('lê endereços', () => {
    expect(parseAddress('192.168.1.20')).toMatchObject({ host: '192.168.1.20', port: 5177, origin: 'http://192.168.1.20:5177' });
    expect(parseAddress('10.0.0.4:6000')?.port).toBe(6000);
    expect(parseAddress('https://tunel.exemplo.com')?.origin).toBe('https://tunel.exemplo.com');
    for (const bad of ['', 'a b', 'host:0', 'host/ficheiro']) expect(parseAddress(bad)).toBeNull();
  });
  it('normaliza o código curto', () => {
    expect(parseShortCode(' k7m-2qx ')).toBe('K7M2QX');
    expect(parseShortCode('ab')).toBeNull();
    expect(parseShortCode('x'.repeat(20))).toBeNull();
  });
});
