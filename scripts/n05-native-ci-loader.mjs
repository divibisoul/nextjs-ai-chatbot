// Test-only Node 24 resolver for the repository's extensionless relative
// TypeScript imports. Native application resolution is not modified.
// No package loading, network, alias, absolute path or parent traversal fallback.
import { registerHooks } from 'node:module';

const nativeScope = new URL('../lib/soul-mesh/', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        error?.code !== 'ERR_MODULE_NOT_FOUND' ||
        !context.parentURL?.startsWith(nativeScope) ||
        !/^\.\/[A-Za-z0-9_-]+$/.test(specifier)
      ) {
        throw error;
      }
      return nextResolve(specifier + '.ts', context);
    }
  },
});
