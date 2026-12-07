import { checkLooseCampaign, downloadBytes, exportCampaignPackage, importCampaignPackage } from './packages';
import { create } from 'zustand';
import { createSystem, createCampaign, forkForSaveAs, touchForSave } from '../../core/doc/factories';
import { openFromText } from '../../core/doc/open';
import { toFilename } from '../../core/format/filenames';
import { migrate } from '../../core/format/migrations';
import { parseJson, serialize, type ParseFailure } from '../../core/format/serialize';
import type { WorkspaceListing } from '../../core/format/summary';
import { isObject, type JsonObject } from '../../core/lib/path';
import type { SystemFile } from '../../core/model/system';
import type { FileKind } from '../../core/model/common';
import { hasErrors } from '../../core/validation/issues';
import { validateDocument } from '../../core/validation/validate';
import { api, ApiError } from '../api/client';

export interface OpenFile {
  kind: FileKind;
  filename: string;
  etag: string;
  /** null quando o ficheiro em disco não é JSON válido (a UI abre os dados brutos). */
  doc: JsonObject | null;
  /** Texto canónico do que está em disco: a base do indicador "alterações não guardadas". */
  savedText: string;
  parseError: ParseFailure | null;
  readOnly: boolean;
  migratedFrom?: number;
}

export interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}

export type Mode = 'form' | 'raw';

interface AppState {
  workspace: WorkspaceListing | null;
  workspaceError: string | null;
  current: OpenFile | null;
  /** Sistema de referência da campanha aberta (null se não houver ou não for encontrada). */
  system: SystemFile | null;
  navId: string;
  /** Campanha de onde se saltou para editar o sistema (o botão «Voltar» regressa a ela). */
  returnTo: string | null;
  focus: { navId: string; index: number; nonce: number } | null;
  mode: Mode;
  rawPending: boolean;
  issuesOpen: boolean;
  busy: boolean;
  toasts: Toast[];

  refresh(): Promise<void>;
  openFile(kind: FileKind, filename: string): Promise<void>;
  closeFile(): void;
  /** Abre o sistema da campanha atual para edição; «backToCampaign» volta à campanha. */
  editSystem(): Promise<void>;
  backToCampaign(): Promise<void>;
  updateDoc(fn: (doc: JsonObject) => JsonObject): void;
  applyRaw(text: string): { ok: true; canonical: string } | { ok: false; error: ParseFailure };
  save(): Promise<boolean>;
  saveAs(name: string): Promise<boolean>;
  exportCurrent(): void;
  createFile(kind: FileKind, input: { name: string; systemFilename?: string }): Promise<void>;
  importFiles(files: File[]): Promise<void>;
  exportPackage(filename: string): Promise<void>;
  loadBackup(id: string): Promise<void>;
  deleteFile(kind: FileKind, filename: string): Promise<boolean>;
  goTo(navId: string, index?: number): void;
  setMode(mode: Mode): boolean;
  setRawPending(pending: boolean): void;
  setIssuesOpen(open: boolean): void;
  toast(tone: Toast['tone'], text: string): void;
  dismissToast(id: number): void;
}

export const isDirty = (file: OpenFile | null): boolean => !!file && file.doc !== null && serialize(file.doc) !== file.savedText;

const refId = (doc: JsonObject | null): unknown => (doc && isObject(doc.systemRef) ? doc.systemRef.id : undefined);

function download(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadSystemFor(campaign: JsonObject | null, workspace: WorkspaceListing | null): Promise<SystemFile | null> {
  const id = refId(campaign);
  if (typeof id !== 'string' || !id) return null;
  const entry = workspace?.systems.find((c) => c.docId === id);
  if (!entry) return null;
  try {
    const { text } = await api.read('system', entry.filename);
    return (openFromText('system', text).doc as SystemFile | null) ?? null;
  } catch {
    return null;
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const useApp = create<AppState>()((set, get) => {
  let openToken = 0;
  let toastSeq = 0;
  let focusSeq = 0;

  const discardOk = (): boolean => {
    const { current, rawPending } = get();
    if (!isDirty(current) && !rawPending) return true;
    return window.confirm('Tens alterações por guardar. Se continuares, perdem-se. Descartar as alterações?');
  };

  const reloadSystem = async () => {
    const { current, workspace } = get();
    if (!current || current.kind !== 'campaign') return set({ system: null });
    const token = openToken;
    const system = await loadSystemFor(current.doc, workspace);
    if (token === openToken) set({ system });
  };

  const adopt = (file: OpenFile) => {
    openToken++;
    set({ current: file, navId: file.kind === 'campaign' ? 'live' : 'meta', returnTo: null, focus: null, mode: file.doc ? 'form' : 'raw', rawPending: false, issuesOpen: false, system: null });
    void reloadSystem();
  };

  return {
    workspace: null,
    workspaceError: null,
    current: null,
    system: null,
    navId: 'meta',
    returnTo: null,
    focus: null,
    mode: 'form',
    rawPending: false,
    issuesOpen: false,
    busy: false,
    toasts: [],

    async refresh() {
      try {
        set({ workspace: await api.workspace(), workspaceError: null });
      } catch (error) {
        set({ workspaceError: message(error) });
      }
    },

    async openFile(kind, filename) {
      if (!discardOk()) return;
      try {
        await get().refresh();
        const read = await api.read(kind, filename);
        const opened = openFromText(kind, read.text);
        adopt({
          kind,
          filename,
          etag: read.etag,
          doc: opened.doc,
          savedText: opened.savedText,
          parseError: opened.parseError,
          readOnly: opened.readOnly,
          ...(opened.migratedFrom !== undefined ? { migratedFrom: opened.migratedFrom } : {}),
        });
        if (opened.parseError) get().toast('error', `"${filename}" não é JSON válido. Corrige-o nos dados brutos.`);
        else if (opened.migratedFrom !== undefined) get().toast('info', `Ficheiro atualizado do formato ${opened.migratedFrom} para o atual. Guarda para o escrever no disco (a versão antiga fica numa cópia de segurança).`);
      } catch (error) {
        get().toast('error', message(error));
      }
    },

    closeFile() {
      if (!discardOk()) return;
      openToken++;
      set({ current: null, system: null, rawPending: false, returnTo: null });
      void get().refresh();
    },

    async editSystem() {
      const { current, workspace } = get();
      if (!current?.doc || current.kind !== 'campaign') return;
      const id = refId(current.doc);
      const entry = typeof id === 'string' ? workspace?.systems.find((c) => c.docId === id) : undefined;
      if (!entry) return get().toast('error', 'O sistema desta campanha não foi encontrado na pasta de sistemas.');
      const back = current.filename;
      await get().openFile('system', entry.filename);
      if (get().current?.kind === 'system') set({ returnTo: back });
    },

    async backToCampaign() {
      const back = get().returnTo;
      if (!back) return get().closeFile();
      await get().openFile('campaign', back);
    },

    updateDoc(fn) {
      const current = get().current;
      if (!current?.doc || current.readOnly) return;
      const next = fn(current.doc);
      if (next === current.doc) return;
      set({ current: { ...current, doc: next } });
      if (current.kind === 'campaign' && refId(next) !== refId(current.doc)) void reloadSystem();
    },

    applyRaw(text) {
      const parsed = parseJson(text);
      if (!parsed.ok) return { ok: false, error: parsed };
      if (!isObject(parsed.value)) return { ok: false, error: { ok: false, message: 'A raiz do ficheiro tem de ser um objeto JSON ({ ... }).' } };
      const current = get().current;
      if (!current) return { ok: false, error: { ok: false, message: 'Nenhum ficheiro aberto.' } };
      const migration = migrate(parsed.value);
      set({
        current: { ...current, doc: migration.doc, parseError: null, readOnly: !migration.ok && migration.tooNew },
        rawPending: false,
      });
      if (current.kind === 'campaign') void reloadSystem();
      return { ok: true, canonical: serialize(migration.doc) };
    },

    async save() {
      const { current, system, busy } = get();
      if (!current?.doc || current.readOnly || busy) return false;
      const issues = validateDocument(current.doc, { expectedKind: current.kind, system });
      if (hasErrors(issues)) {
        const n = issues.filter((i) => i.severity === 'error').length;
        get().toast('error', `Não foi possível guardar: ${n} ${n === 1 ? 'erro por corrigir' : 'erros por corrigir'}. Vê a lista em baixo.`);
        set({ issuesOpen: true });
        return false;
      }
      const toSave = touchForSave(current.doc);
      set({ busy: true });
      try {
        let result;
        try {
          result = await api.save(current.kind, current.filename, toSave, current.etag);
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== 'conflict') throw error;
          const replace = window.confirm(
            `O ficheiro "${current.filename}" foi alterado fora da aplicação desde que o abriste.\n\nSubstituir pela tua versão? A versão que está agora em disco fica guardada nas cópias de segurança.\n\n(Cancelar mantém o ficheiro como está; podes usar «Guardar como» para ficares com as duas.)`,
          );
          if (!replace) {
            get().toast('info', 'Gravação cancelada. O ficheiro em disco não foi alterado.');
            return false;
          }
          result = await api.save(current.kind, current.filename, toSave, String(error.details.currentEtag));
        }
        const latest = get().current;
        if (latest && latest.filename === current.filename) {
          // Mantém edições feitas enquanto a gravação decorria: só a base (savedText/etag) avança.
          const keepEdits = latest.doc !== current.doc;
          set({ current: { ...latest, doc: keepEdits ? latest.doc : toSave, etag: result.etag, savedText: serialize(toSave) } });
        }
        get().toast('success', 'Guardado.');
        void get().refresh();
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'validation') get().toast('error', 'O servidor recusou o documento por ter erros de validação.');
        else get().toast('error', message(error));
        return false;
      } finally {
        set({ busy: false });
      }
    },

    async saveAs(name) {
      const { current, busy } = get();
      if (!current?.doc || busy) return false;
      const forked = forkForSaveAs(current.doc, name);
      const issues = validateDocument(forked, { expectedKind: current.kind });
      if (hasErrors(issues)) {
        get().toast('error', 'Corrige os erros antes de guardar uma cópia.');
        set({ issuesOpen: true });
        return false;
      }
      set({ busy: true });
      try {
        const created = await api.create(current.kind, forked);
        adopt({ kind: current.kind, filename: created.filename, etag: created.etag, doc: forked, savedText: serialize(forked), parseError: null, readOnly: false });
        get().toast('success', `Cópia guardada como "${created.filename}".`);
        void get().refresh();
        return true;
      } catch (error) {
        get().toast('error', message(error));
        return false;
      } finally {
        set({ busy: false });
      }
    },

    exportCurrent() {
      const { current, system } = get();
      if (!current?.doc) return get().toast('error', 'Não há dados válidos para exportar. Corrige o JSON primeiro.');
      if (hasErrors(validateDocument(current.doc, { expectedKind: current.kind, system }))) {
        set({ issuesOpen: true });
        return get().toast('error', 'Corrige os erros antes de exportar.');
      }
      const meta = isObject(current.doc.meta) ? current.doc.meta : {};
      download(current.filename || toFilename(String(meta.name ?? ''), current.kind), serialize(current.doc));
      get().toast('success', isDirty(current) ? 'Exportado, incluindo as alterações ainda não guardadas.' : 'Ficheiro exportado.');
    },

    async createFile(kind, input) {
      try {
        let doc: JsonObject;
        if (kind === 'system') doc = createSystem({ name: input.name }) as JsonObject;
        else {
          const entry = get().workspace?.systems.find((c) => c.filename === input.systemFilename && c.docId);
          doc = createCampaign({
            name: input.name,
            ...(entry ? { system: { id: entry.docId!, name: entry.name ?? entry.filename, revision: entry.revision ?? 0, file: entry.filename } } : {}),
          }) as JsonObject;
        }
        const created = await api.create(kind, doc);
        get().toast('success', `Criado "${created.filename}".`);
        await get().openFile(kind, created.filename);
      } catch (error) {
        get().toast('error', message(error));
      }
    },

    async importFiles(files) {
      let last: { kind: FileKind; filename: string } | null = null;
      let imported = 0;
      for (const file of files) {
        try {
          if (/\.zip$/i.test(file.name)) {
            const result = await importCampaignPackage(file);
            imported++;
            last = result;
            get().toast('success', `Pacote "${file.name}" importado como "${result.filename}".`);
            continue;
          }
          const text = await file.text();
          const incompatible = await checkLooseCampaign(text);
          if (incompatible.length) throw new Error(`não é compatível com o sistema:\n${incompatible.join('\n')}`);
          const result = await api.importText(text, file.name);
          imported++;
          last = result;
          const errors = result.issues.filter((i) => i.severity === 'error').length;
          get().toast(errors ? 'info' : 'success', errors ? `"${file.name}" importado como "${result.filename}", mas tem ${errors} ${errors === 1 ? 'erro' : 'erros'} por corrigir.` : `"${file.name}" importado como "${result.filename}".`);
        } catch (error) {
          get().toast('error', `"${file.name}": ${message(error)}`);
        }
      }
      await get().refresh();
      if (imported === 1 && last) await get().openFile(last.kind, last.filename);
    },

    async exportPackage(filename) {
      try {
        const out = await exportCampaignPackage(filename);
        downloadBytes(out.name, out.bytes);
        get().toast('success', `Pacote "${out.name}" exportado.`);
      } catch (error) {
        get().toast('error', message(error));
      }
    },

    async loadBackup(id) {
      const current = get().current;
      if (!current) return;
      try {
        const { text } = await api.backup(current.kind, current.filename, id);
        const opened = openFromText(current.kind, text);
        if (!opened.doc) return get().toast('error', 'Essa cópia de segurança não é JSON válido.');
        set({ current: { ...current, doc: opened.doc, parseError: null, readOnly: opened.readOnly }, rawPending: false });
        get().toast('info', 'Cópia carregada no editor como alteração não guardada. Guarda para a repor no ficheiro.');
      } catch (error) {
        get().toast('error', message(error));
      }
    },

    async deleteFile(kind, filename) {
      try {
        const result = await api.remove(kind, filename);
        get().toast('success', `"${filename}" foi para a reciclagem (pasta .trash${result.tableTrashed ? ', com a mesa ao vivo' : ''}).`);
        await get().refresh();
        return true;
      } catch (error) {
        get().toast('error', message(error));
        return false;
      }
    },

    goTo(navId, index) {
      set({ navId, mode: 'form', focus: index === undefined ? null : { navId, index, nonce: ++focusSeq } });
    },

    setMode(mode) {
      if (mode === 'form' && get().rawPending && !window.confirm('Há alterações nos dados brutos que ainda não aplicaste. Descartá-las?')) return false;
      if (mode === 'form' && !get().current?.doc) return false;
      set({ mode, rawPending: mode === 'form' ? false : get().rawPending });
      return true;
    },
    setRawPending: (rawPending) => set({ rawPending }),
    setIssuesOpen: (issuesOpen) => set({ issuesOpen }),

    toast(tone, text) {
      const id = ++toastSeq;
      set({ toasts: [...get().toasts, { id, tone, text }] });
      setTimeout(() => get().dismissToast(id), tone === 'error' ? 12000 : 5000);
    },
    dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  };
});
