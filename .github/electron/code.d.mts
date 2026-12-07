export function parseInviteCode(input: unknown): { host: string; port: number; token: string; origin: string; joinUrl: string } | null;
export function inviteCode(host: string, port: number, token: string): string;
export function parseAddress(input: unknown): { host: string; port: number; origin: string } | null;
export function parseShortCode(input: unknown): string | null;
