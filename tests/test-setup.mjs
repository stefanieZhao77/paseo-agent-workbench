import { existsSync } from 'node:fs';
import { registerHooks, createRequire } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.{1,2}\//.test(specifier) && !/\.[a-z0-9]+$/i.test(specifier) && context.parentURL?.startsWith('file:')) {
      for (const ext of ['.ts', '.tsx']) {
        if (existsSync(new URL(specifier + ext, context.parentURL))) {
          return next(specifier + ext, context);
        }
      }
    }
    return next(specifier, context);
  }
});
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true });
process.env.CHECK_ESBUILD ??= createRequire(import.meta.url).resolve('esbuild');
