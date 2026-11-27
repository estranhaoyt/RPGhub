import { describe, expect, it } from 'vitest';
import { compareVersions, isGithubUrl, parseRepo, summarizeRelease } from './updater.mjs';

describe('atualizações', () => {
  it('compara versões', () => {
    expect(compareVersions('v0.2.0', '0.1.9')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1', '0.1.1')).toBe(-1);
    expect(compareVersions('1.0.0-beta', '0.9.9')).toBe(1);
  });
  it('só aceita repositórios válidos e configurados', () => {
    expect(parseRepo('ana/rpg-gestor')).toBe('ana/rpg-gestor');
    expect(parseRepo('O-TEU-UTILIZADOR/rpg-gestor')).toBeNull();
    expect(parseRepo('../x')).toBeNull();
    expect(parseRepo(undefined)).toBeNull();
  });
  it('só descarrega do GitHub', () => {
    expect(isGithubUrl('https://github.com/a/b/releases/download/v1/x.exe')).toBe(true);
    expect(isGithubUrl('http://github.com/x')).toBe(false);
    expect(isGithubUrl('https://evil.com/github.com/x.exe')).toBe(false);
    expect(isGithubUrl('https://github.com.evil.com/x')).toBe(false);
  });
  it('resume uma release', () => {
    const r = summarizeRelease({ tag_name: 'v0.2.0', body: 'novo', assets: [{ name: 'a.zip', browser_download_url: 'https://github.com/a.zip' }, { name: 'RPG.Gestor.0.2.0.exe', size: 5, browser_download_url: 'https://github.com/a/b/releases/download/v0.2.0/RPG.Gestor.0.2.0.exe' }] }, '0.1.0');
    expect(r.available).toBe(true);
    expect(r.asset?.name).toBe('RPG.Gestor.0.2.0.exe');
    expect(summarizeRelease({ tag_name: 'v0.1.0', assets: [] }, '0.1.0').available).toBe(false);
    expect(summarizeRelease({}, '0.1.0').error).toBeTruthy();
  });
});
