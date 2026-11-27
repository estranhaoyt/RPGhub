export const DISCOVERY_PORT: number;
export function announce(getPort: () => number): () => void;
export function discover(waitMs?: number): Promise<Array<{ host: string; port: number; name: string }>>;
