// Local test loader only: api/ code uses Vercel/NodeNext ".js"
// specifiers for TypeScript sources (api/_cloud.js -> api/_cloud.ts).
// Production Vercel compiles the .ts files to .js, so the specifier
// is correct there; plain Node needs this mapping to run tests.
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith(".js") && context.parentURL?.startsWith("file:")) {
    const candidate = new URL(specifier, context.parentURL);
    const tsPath = fileURLToPath(candidate).replace(/\.js$/, ".ts");
    if (existsSync(tsPath)) {
      return { url: pathToFileURL(tsPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
