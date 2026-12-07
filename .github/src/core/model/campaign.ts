import { z } from 'zod';
import { KIND_VALUE, looseData, required } from './common';

/** Par "referência ao sistema + valor": atributos, perícias, moedas, ... */
const RefValue = z.looseObject({
  ref: z.string().optional(),
  name: z.string().optional(),
  value: z.number().optional(),
  note: z.string().optional(),
});

const InventoryItem = z.looseObject({
  id: required('id'),
  itemRef: z.string().optional(),
  name: z.string().optional(),
  quantity: z.number().min(0).optional(),
  equipped: z.boolean().optional(),
  weight: z.number().optional(),
  notes: z.string().optional(),
  state: looseData.optional(),
});

const Character = z.looseObject({
  id: required('id'),
  name: required('nome'),
  player: z.string().optional(),
  level: z.number().optional(),
  species: z.string().optional(),
  class: z.string().optional(),
  attributes: z.array(RefValue).optional(),
  skills: z.array(RefValue).optional(),
  resources: z
    .array(z.looseObject({ name: required('nome do recurso'), current: z.number().optional(), max: z.number().optional() }))
    .optional(),
  conditions: z.array(RefValue).optional(),
  abilities: z.array(RefValue).optional(),
  inventory: z.array(InventoryItem).optional(),
  currency: z.array(RefValue).optional(),
  notes: z.string().optional(),
  data: looseData.optional(),
});

const Npc = z.looseObject({
  id: required('id'),
  name: required('nome'),
  ref: z.string().optional(),
  status: z.string().optional(),
  location: z.string().optional(),
  faction: z.string().optional(),
  stats: looseData.optional(),
  relations: z.array(z.looseObject({ target: z.string().optional(), kind: z.string().optional(), note: z.string().optional() })).optional(),
  notes: z.string().optional(),
});

const Location = z.looseObject({
  id: required('id'),
  name: required('nome'),
  ref: z.string().optional(),
  visited: z.boolean().optional(),
  description: z.string().optional(),
  pointsOfInterest: z.array(z.string()).optional(),
  mapRef: z.string().optional(),
  notes: z.string().optional(),
});

const Encounter = z.looseObject({
  id: required('id'),
  name: required('nome'),
  kind: z.string().optional(),
  status: z.string().optional(),
  summary: z.string().optional(),
  participants: z
    .array(z.looseObject({ ref: z.string().optional(), name: z.string().optional(), count: z.number().min(0).optional(), note: z.string().optional() }))
    .optional(),
  tests: z
    .array(z.looseObject({ description: required('descrição do teste'), difficulty: z.string().optional(), result: z.string().optional() }))
    .optional(),
  outcome: z.string().optional(),
});

const Quest = z.looseObject({
  id: required('id'),
  title: required('título'),
  status: z.string().optional(),
  description: z.string().optional(),
  giver: z.string().optional(),
  objectives: z.array(z.looseObject({ text: required('texto do objetivo'), done: z.boolean().optional() })).optional(),
  reward: z.string().optional(),
});

const JournalEntry = z.looseObject({
  id: required('id'),
  kind: z.string().optional(),
  title: z.string().optional(),
  when: z.string().optional(),
  text: required('texto'),
});

const GmNote = z.looseObject({
  id: required('id'),
  title: z.string().optional(),
  kind: z.string().optional(),
  text: required('texto'),
  revealed: z.boolean().optional(),
});

const WorldChange = z.looseObject({
  id: required('id'),
  title: required('título'),
  ref: z.string().optional(),
  text: z.string().optional(),
  cause: z.string().optional(),
});

const HistoryEntry = z.looseObject({
  id: required('id'),
  title: required('título'),
  number: z.number().optional(),
  date: z.string().optional(),
  summary: z.string().optional(),
});

export const CampaignSchema = z.looseObject({
  kind: z.literal(KIND_VALUE.campaign, { error: `kind deve ser "${KIND_VALUE.campaign}"` }),
  formatVersion: z.number({ error: 'formatVersion: campo obrigatório (número)' }).int().min(1),
  id: required('id'),
  revision: z.number({ error: 'revision: campo obrigatório (número)' }).int().min(0),
  /** Sistema de referência (por id estável). Opcional: uma campanha pode existir antes de ter sistema. */
  systemRef: z
    .looseObject({
      id: required('id do sistema'),
      name: z.string().optional(),
      file: z.string().optional(),
      /** Revisão do sistema na última vez que o utilizador confirmou a compatibilidade. */
      revisionSeen: z.number().optional(),
    })
    .optional(),
  meta: z.looseObject({
    name: required('nome da campanha'),
    number: z.number().optional(),
    date: z.string().optional(),
    summary: z.string().optional(),
    objectives: z.array(z.string()).optional(),
    prepStatus: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  }),
  characters: z.array(Character).optional(),
  sharedInventory: z.array(InventoryItem).optional(),
  sharedCurrency: z.array(RefValue).optional(),
  npcs: z.array(Npc).optional(),
  locations: z.array(Location).optional(),
  encounters: z.array(Encounter).optional(),
  quests: z.array(Quest).optional(),
  journal: z.array(JournalEntry).optional(),
  gmNotes: z.array(GmNote).optional(),
  worldState: z.array(WorldChange).optional(),
  history: z.array(HistoryEntry).optional(),
});

export type CampaignFile = z.infer<typeof CampaignSchema>;
