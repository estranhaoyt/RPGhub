import type { FileKind } from '../model/common';

/** Resumo de um ficheiro do espaço de trabalho, para as listas do ecrã inicial. */
export interface FileSummary {
  filename: string;
  kind: FileKind;
  size: number;
  modifiedAt: string;
  status: 'ok' | 'has-errors' | 'invalid-json' | 'wrong-kind' | 'too-new' | 'too-large';
  /** Identificador estável dentro do ficheiro (não o nome do ficheiro). */
  docId?: string;
  name?: string;
  revision?: number;
  updatedAt?: string;
  rulesVersion?: string;
  /** Campanhas: sistema a que se referem. */
  systemId?: string;
  systemName?: string;
  errorCount: number;
  warningCount: number;
  message?: string;
}

export interface WorkspaceListing {
  root: string;
  systems: FileSummary[];
  campaigns: FileSummary[];
}

export interface BackupInfo {
  id: string;
  createdAt: string;
  size: number;
}
