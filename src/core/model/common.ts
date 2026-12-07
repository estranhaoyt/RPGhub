import { z } from 'zod';

// Mensagens de validação em português.
z.config(z.locales.pt());

/** Versão do formato dos ficheiros. Sobe apenas com alterações incompatíveis. */
export const FORMAT_VERSION = 2;

export type FileKind = 'system' | 'campaign';

/** Valor do campo "kind" dentro de cada ficheiro (distingue o tipo pelo conteúdo, não só pelo nome). */
export const KIND_VALUE = { system: 'rpg-system', campaign: 'rpg-campaign' } as const;

export const FILE_KINDS: readonly FileKind[] = ['system', 'campaign'];

/** Rótulos com género: "o sistema" é masculino e "a campanha" é feminino (o texto da interface concorda com isso). */
export const KIND_LABEL: Record<FileKind, { singular: string; plural: string; indefinite: string; of: string; new: string }> = {
  system: { singular: 'sistema', plural: 'sistemas', indefinite: 'um sistema', of: 'do sistema', new: 'Novo sistema' },
  campaign: { singular: 'campanha', plural: 'campanhas', indefinite: 'uma campanha', of: 'da campanha', new: 'Nova campanha' },
};

/**
 * Tipo de ficheiro pelo conteúdo. Atenção ao formato 1 (versão anterior): nele "rpg-campaign" eram as REGRAS
 * (hoje "sistema") e "rpg-session" era o estado do jogo (hoje "campanha"). Daí o parâmetro formatVersion.
 */
export function kindFromValue(value: unknown, formatVersion?: unknown): FileKind | null {
  if (formatVersion === 1) {
    if (value === 'rpg-campaign') return 'system';
    if (value === 'rpg-session') return 'campaign';
    return null;
  }
  if (value === KIND_VALUE.system) return 'system';
  if (value === KIND_VALUE.campaign) return 'campaign';
  return null;
}

/** String obrigatória e não vazia, com mensagens claras para "em falta" e "tipo errado". */
export const required = (label: string) =>
  z
    .string({ error: (issue) => (issue.input === undefined ? `${label}: campo obrigatório` : `${label}: deve ser texto`) })
    .refine((value) => value.trim().length > 0, { error: `${label}: campo obrigatório` });

/** Todos os objetos aceitam campos extra (looseObject): nunca se perde informação desconhecida. */
export const looseData = z.record(z.string(), z.unknown());

/** Entrada genérica de uma coleção do sistema (item, criatura, atributo, tabela, ...). */
export const EntrySchema = z.looseObject({
  id: required('id'),
  name: required('nome'),
  summary: z.string().optional(),
  tags: z.array(z.string()).optional(),
  /** Dados específicos do sistema de RPG: livres, o formato não os impõe. */
  data: looseData.optional(),
});
