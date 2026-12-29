import { normalize, resolve, sep } from 'node:path';
import { normalizeBasePath } from './basePath.ts';

export function resolveStaticRequest(
  pathname: string,
  rawBasePath: string | undefined,
  distDir: string,
): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\\') || decoded.split('/').some((part) => part === '..' || part === '.')) {
    return null;
  }
  const basePath = normalizeBasePath(rawBasePath);
  const basePrefix = basePath === '/' ? '' : basePath.slice(0, -1);
  const inBase = basePath === '/' || decoded === basePrefix || decoded.startsWith(basePath);
  if (!inBase) return null;
  const relativeUrl = decoded.slice(basePrefix.length);
  const target = relativeUrl === '' || relativeUrl === '/' ? '/index.html' : relativeUrl;
  const root = resolve(distDir);
  const filePath = resolve(root, `.${normalize(target)}`);
  if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) return null;
  return filePath;
}
