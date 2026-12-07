import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { newRandomId } from '../core/lib/id';
import { atomicWriteFile, errno } from './atomic';

export interface Invite {
  id: string;
  name: string;
  token: string;
  /** Código curto (6 letras/números) que o jogador escreve para entrar. Equivale ao token. */
  code?: string;
  createdAt: string;
}

// Sem 0/O/1/I/L: o código é lido em voz alta e escrito à mão.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const normalizeCode = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
function randomCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export const MAX_INVITES = 30;

/** Convites dos jogadores. O link com o token É a credencial: quem o tiver entra como esse jogador; o mestre revoga-o a qualquer momento. */
export class InviteStore {
  private invites: Invite[] = [];
  private byToken = new Map<string, Invite>();
  private byCode = new Map<string, Invite>();
  publicUrl: string | null = null;

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8')) as { invites?: Invite[]; publicUrl?: string | null };
      this.invites = (data.invites ?? []).filter((i) => i && typeof i.id === 'string' && typeof i.token === 'string' && typeof i.name === 'string');
      this.publicUrl = typeof data.publicUrl === 'string' ? data.publicUrl : null;
    } catch (error) {
      if (errno(error) !== 'ENOENT') throw new Error(`Não consegui ler ${this.file}: ${(error as Error).message}`);
    }
    let backfilled = false;
    for (const invite of this.invites) {
      if (!invite.code) {
        invite.code = this.freshCode();
        backfilled = true;
      }
    }
    this.index();
    if (backfilled) await this.persist();
  }

  private freshCode(): string {
    for (;;) {
      const code = randomCode();
      if (!this.invites.some((i) => i.code === code)) return code;
    }
  }

  list(): Invite[] {
    return [...this.invites];
  }
  find(token: string | undefined): Invite | undefined {
    return token ? this.byToken.get(token) : undefined;
  }

  findByCode(code: string | undefined): Invite | undefined {
    return code ? this.byCode.get(normalizeCode(code)) : undefined;
  }

  async create(name: string): Promise<Invite> {
    const clean = name.trim().slice(0, 40);
    if (!clean) throw new Error('Indica o nome do jogador.');
    if (this.invites.length >= MAX_INVITES) throw new Error(`No máximo ${MAX_INVITES} convites.`);
    const invite: Invite = { id: newRandomId('pl'), name: clean, token: randomBytes(18).toString('base64url'), code: this.freshCode(), createdAt: new Date().toISOString() };
    this.invites.push(invite);
    this.index();
    await this.persist();
    return invite;
  }

  async revoke(id: string): Promise<boolean> {
    const before = this.invites.length;
    this.invites = this.invites.filter((i) => i.id !== id);
    this.index();
    if (this.invites.length === before) return false;
    await this.persist();
    return true;
  }

  async setPublicUrl(url: string | null): Promise<void> {
    this.publicUrl = url;
    await this.persist();
  }

  private index(): void {
    this.byToken = new Map(this.invites.map((i) => [i.token, i]));
    this.byCode = new Map(this.invites.flatMap((i) => (i.code ? [[i.code, i] as const] : [])));
  }
  private persist(): Promise<void> {
    // 0600: os tokens são credenciais. (No Windows o modo é ignorado; a pasta é do utilizador.)
    return atomicWriteFile(this.file, JSON.stringify({ invites: this.invites, publicUrl: this.publicUrl }, null, 2) + '\n', 0o600);
  }
}
