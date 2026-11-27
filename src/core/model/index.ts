import type { SystemFile } from './system';
import type { CampaignFile } from './campaign';
import { SystemSchema } from './system';
import { CampaignSchema } from './campaign';

export * from './common';
export * from './system';
export * from './campaign';

export type AnyFile = SystemFile | CampaignFile;

export const SCHEMAS = { system: SystemSchema, campaign: CampaignSchema } as const;
