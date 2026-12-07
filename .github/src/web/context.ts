import { createContext, useContext } from 'react';
import type { JsonObject } from '../core/lib/path';
import type { SystemFile } from '../core/model/system';
import type { FileKind } from '../core/model/common';
import type { Issue } from '../core/validation/issues';
import type { IndexedEntry } from '../core/validation/references';

export interface EditorContextValue {
  kind: FileKind;
  doc: JsonObject;
  /** Sistema de referência (campanhas). Fornece as opções dos campos de referência. */
  system: SystemFile | null;
  index: Map<string, IndexedEntry>;
  issues: readonly Issue[];
  readOnly: boolean;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditorContext(): EditorContextValue {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useEditorContext fora do EditorContext.Provider');
  return value;
}
