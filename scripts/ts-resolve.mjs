/**
 * Dev-only ESM resolver hook: lets `node --experimental-strip-types` run the
 * project's TypeScript directly, resolving Metro-style extensionless imports
 * and the `@/` path alias without a build step.
 *
 * Used by `yarn check:stats`.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve as resolvePath } from 'node:path';

const ROOT = resolvePath(fileURLToPath(import.meta.url), '..', '..');
const EXTS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

export async function resolve(specifier, context, nextResolve) {
  let spec = specifier;

  // `@/foo` -> <root>/foo
  if (spec.startsWith('@/')) spec = pathToFileURL(resolvePath(ROOT, spec.slice(2))).href;

  const isRelative = spec.startsWith('./') || spec.startsWith('../');
  const isFileUrl = spec.startsWith('file://');

  if (isRelative || isFileUrl) {
    const base = isFileUrl
      ? fileURLToPath(spec)
      : resolvePath(dirname(fileURLToPath(context.parentURL)), spec);

    if (!existsSync(base)) {
      for (const ext of EXTS) {
        if (existsSync(base + ext)) {
          // 'module-typescript' keeps node's --experimental-strip-types active.
          return {
            url: pathToFileURL(base + ext).href,
            shortCircuit: true,
            format: 'module-typescript',
          };
        }
      }
    }
    return nextResolve(pathToFileURL(base).href, context);
  }

  return nextResolve(specifier, context);
}
