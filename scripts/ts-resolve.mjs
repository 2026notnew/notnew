// Lets `node --test` load the app's pure TypeScript modules, which import
// each other without a file extension the way Next and TypeScript expect.
// Usage: node --import ./scripts/ts-resolve.mjs --test scripts/sourcing.test.mjs
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[cm]?[jt]s$/.test(specifier) &&
      context.parentURL?.endsWith(".ts")
    ) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
