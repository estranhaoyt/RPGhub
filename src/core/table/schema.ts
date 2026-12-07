import { z } from 'zod';

const looseToken = z.looseObject({ id: z.string().min(1), name: z.string(), x: z.number(), y: z.number(), size: z.number(), color: z.string(), hidden: z.boolean(), owners: z.array(z.string()) });
const looseScene = z.looseObject({
  id: z.string().min(1),
  name: z.string(),
  image: z.looseObject({ asset: z.string(), width: z.number(), height: z.number() }).optional(),
  width: z.number(),
  height: z.number(),
  grid: z.looseObject({ size: z.number(), show: z.boolean() }),
  tokens: z.array(looseToken),
});
const looseMessage = z.looseObject({
  id: z.string(),
  at: z.string(),
  kind: z.enum(['say', 'roll', 'notice']),
  from: z.looseObject({ id: z.string(), name: z.string(), role: z.enum(['gm', 'player', 'server']) }),
  to: z.enum(['all', 'gm']),
  text: z.string(),
});

/** Valida uma mesa lida do disco (pode ter sido editada à mão). */
export const TableStateSchema = z.looseObject({
  version: z.literal(1),
  campaignId: z.string().min(1),
  scenes: z.array(looseScene),
  activeSceneId: z.string().nullable(),
  chat: z.array(looseMessage),
  sheets: z.array(z.looseObject({ characterId: z.string(), playerId: z.string(), status: z.string().optional(), character: z.record(z.string(), z.unknown()) })).optional(),
  sheetDice: z.string().optional(),
  chance: z.array(z.looseObject({ id: z.string(), name: z.string(), dice: z.string(), entries: z.array(z.looseObject({ from: z.number(), to: z.number(), text: z.string() })) })).optional(),
  sheetLimits: z.record(z.string(), z.unknown()).optional(),
  saves: z.record(z.string(), z.array(z.looseObject({ id: z.string(), at: z.string(), label: z.string(), kind: z.enum(['manual', 'auto']), character: z.record(z.string(), z.unknown()) }))).optional(),
  sheetSystem: z.array(z.looseObject({ key: z.string(), label: z.string(), role: z.string(), entries: z.array(z.looseObject({ id: z.string(), name: z.string() })) })).optional(),
});
