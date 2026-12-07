// Acesso imutável a estruturas JSON por caminho. Preserva a ordem das chaves
// existentes (e, portanto, o aspeto do ficheiro) e partilha estrutura inalterada.

export type Path = ReadonlyArray<string | number>;
export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getAt(root: unknown, path: Path): unknown {
  let current: any = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = current[key as any];
  }
  return current;
}

export function setAt<T>(root: T, path: Path, value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path as [string | number, ...(string | number)[]];
  const base: any = root ?? (typeof head === 'number' ? [] : {});
  const clone: any = Array.isArray(base) ? [...base] : { ...base };
  clone[head] = setAt(base[head], rest, value);
  return clone;
}

export function removeAt<T>(root: T, path: Path): T {
  if (path.length === 0) return root;
  const [head, ...rest] = path as [string | number, ...(string | number)[]];
  const base: any = root;
  if (base === null || typeof base !== 'object') return root;
  if (rest.length === 0) {
    if (Array.isArray(base)) return base.filter((_, i) => i !== head) as any;
    const { [head as string]: _removed, ...others } = base;
    return others as T;
  }
  const clone: any = Array.isArray(base) ? [...base] : { ...base };
  clone[head] = removeAt(base[head], rest);
  return clone;
}
