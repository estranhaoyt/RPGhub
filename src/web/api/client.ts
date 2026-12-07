import type { BackupInfo, WorkspaceListing } from '../../core/format/summary';
import type { FileKind } from '../../core/model/common';
import { parseMapProject, serializeMapProject, type MapProject, type MapSummary } from '../../core/mapmaker/model';
import type { CharacterFile } from '../../core/characterfile';
import type { Issue } from '../../core/validation/issues';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Não foi possível contactar a aplicação local. O terminal onde a iniciaste ainda está aberto?');
  }
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* resposta que não é JSON: usa a mensagem genérica abaixo */
  }
  if (!response.ok) {
    throw new ApiError(response.status, String(data.error ?? 'error'), String(data.message ?? `Erro ${response.status} ao falar com a aplicação local.`), data);
  }
  return data as T;
}

const file = (kind: FileKind, filename: string) => `/api/files/${kind}/${encodeURIComponent(filename)}`;

export interface ImpactResult {
  campaigns: Array<{ filename: string; campaignName: string; count: number; places: string[] }>;
}

export interface InviteInfo {
  id: string;
  name: string;
  token: string;
  code?: string;
  createdAt: string;
}
export interface NetworkInfo {
  port: number;
  lan: string[];
  publicUrl: string | null;
}
export interface GmLiveInfo {
  open: boolean;
  campaignId: string | null;
  campaignName: string;
  sharing: boolean;
  saveError: string | null;
  presence: Array<{ id: string; name: string; online: boolean }>;
  invites: InviteInfo[];
  network: NetworkInfo;
}

export const mapApi = {
  list: () => call<{ maps: MapSummary[] }>('GET', '/api/mapmaker'),
  get: async (id: string): Promise<MapProject | null> => parseMapProject((await call<{ map: unknown }>('GET', `/api/mapmaker/${encodeURIComponent(id)}`)).map),
  put: async (p: MapProject): Promise<MapProject | null> =>
    parseMapProject((await call<{ map: unknown }>('PUT', `/api/mapmaker/${encodeURIComponent(p.id)}`, { map: JSON.parse(serializeMapProject(p)) })).map),
  remove: (id: string) => call<{ ok: boolean }>('DELETE', `/api/mapmaker/${encodeURIComponent(id)}`),
};

export const charApi = {
  list: () => call<{ characters: CharacterFile[] }>('GET', '/api/charfiles'),
  get: async (id: string) => (await call<{ character: CharacterFile }>('GET', `/api/charfiles/${encodeURIComponent(id)}`)).character,
  put: async (file: CharacterFile) => (await call<{ character: CharacterFile }>('PUT', `/api/charfiles/${encodeURIComponent(file.id)}`, { character: file })).character,
  remove: (id: string) => call<{ ok: boolean }>('DELETE', `/api/charfiles/${encodeURIComponent(id)}`),
};

export const gmApi = {
  info: () => call<GmLiveInfo>('GET', '/api/live'),
  open: (campaignId: string, campaignName: string) => call<GmLiveInfo>('POST', '/api/live/open', { campaignId, campaignName }),
  close: () => call<GmLiveInfo>('POST', '/api/live/close', {}),
  sharing: (enabled: boolean) => call<GmLiveInfo>('POST', '/api/live/sharing', { enabled }),
  addInvite: (name: string) => call<{ invite: InviteInfo; invites: InviteInfo[] }>('POST', '/api/invites', { name }),
  revokeInvite: (id: string) => call<{ invites: InviteInfo[] }>('DELETE', `/api/invites/${encodeURIComponent(id)}`),
  publicUrl: (publicUrl: string | null) => call<GmLiveInfo>('POST', '/api/network', { publicUrl }),
  uploadMap: (dataBase64: string) => call<{ asset: string; bytes: number }>('POST', '/api/maps', { dataBase64 }),
};

export const playerApi = {
  join: (token: string) => call<{ player: { id: string; name: string }; tableOpen: boolean; campaignName: string }>('POST', '/live/join', { token }),
  me: () => call<{ player: { id: string; name: string }; sharing: boolean; tableOpen: boolean; campaignName: string }>('GET', '/live/me'),
};

export const api = {
  workspace: () => call<WorkspaceListing>('GET', '/api/workspace'),
  read: (kind: FileKind, filename: string) => call<{ filename: string; text: string; etag: string; size: number; modifiedAt: string }>('GET', file(kind, filename)),
  save: (kind: FileKind, filename: string, doc: unknown, baseEtag: string) => call<{ etag: string; issues: Issue[] }>('PUT', file(kind, filename), { doc, baseEtag }),
  create: (kind: FileKind, doc: unknown) => call<{ filename: string; etag: string; issues: Issue[] }>('POST', `/api/files/${kind}`, { doc }),
  importText: (text: string, filename: string) => call<{ kind: FileKind; filename: string; etag: string; issues: Issue[] }>('POST', '/api/import', { text, filename }),
  remove: (kind: FileKind, filename: string) => call<{ trashedAs: string; tableTrashed: boolean }>('DELETE', file(kind, filename)),
  backups: (kind: FileKind, filename: string) => call<{ backups: BackupInfo[] }>('GET', `${file(kind, filename)}/backups`),
  backup: (kind: FileKind, filename: string, id: string) => call<{ text: string }>('GET', `${file(kind, filename)}/backups/${encodeURIComponent(id)}`),
  impact: (systemId: string, entryId: string) =>
    call<ImpactResult>('GET', `/api/references?systemId=${encodeURIComponent(systemId)}&entryId=${encodeURIComponent(entryId)}`),
};
