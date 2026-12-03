import { z } from 'zod';
import { EntrySchema, FORMAT_VERSION, KIND_VALUE, looseData, required } from './common';

export const RuleSectionSchema = z.looseObject({
  id: required('id'),
  title: required('título'),
  /** Tema livre: testes, combate, iniciativa, descanso, cura, ... */
  topic: z.string().optional(),
  text: z.string().optional(),
  data: looseData.optional(),
});

export const CollectionSchema = z.looseObject({
  label: required('rótulo'),
  /** Função da categoria (attributes, skills, items, ...): escolhe as entradas mostradas em cada seletor. */
  role: z.string().optional(),
  entries: z.array(EntrySchema),
});

export const SystemSchema = z.looseObject({
  kind: z.literal(KIND_VALUE.system, { error: `kind deve ser "${KIND_VALUE.system}"` }),
  formatVersion: z.number({ error: 'formatVersion: campo obrigatório (número)' }).int().min(1),
  id: required('id'),
  /** Sobe a cada gravação; as campanhas usam-no para detetar que o sistema mudou. */
  revision: z.number({ error: 'revision: campo obrigatório (número)' }).int().min(0),
  meta: z.looseObject({
    name: required('nome do sistema'),
    description: z.string().optional(),
    setting: z.string().optional(),
    ambience: z.string().optional(),
    notes: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  }),
  ruleset: z
    .looseObject({
      name: z.string().optional(),
      rulesVersion: z.string().optional(),
      config: looseData.optional(),
    })
    .optional(),
  rules: z.array(RuleSectionSchema).optional(),
  houseRules: z.array(RuleSectionSchema).optional(),
  chanceTables: z.array(z.looseObject({ id: z.string().min(1, 'id: campo obrigatório'), name: z.string().min(1, 'nome: campo obrigatório'), dice: z.string().optional(), trigger: z.string().optional(), entries: z.array(z.looseObject({ from: z.number().optional(), to: z.number().optional(), text: z.string().min(1, 'resultado: campo obrigatório'), ref: z.string().optional(), note: z.string().optional() })).optional() })).optional(),
  /** Categorias editáveis: cada sistema define as suas (atributos, classes, tabelas, ...). */
  collections: z.record(z.string().min(1), CollectionSchema).optional(),
  gmNotes: z.string().optional(),
});

export type SystemFile = z.infer<typeof SystemSchema>;
export type Entry = z.infer<typeof EntrySchema>;
export type Collection = z.infer<typeof CollectionSchema>;

export { FORMAT_VERSION };
