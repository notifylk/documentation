// @ts-check
/**
 * Refreshes spec/openapi.snapshot.json, the API v2 spec that CI and PR builds use
 * (SPEC_URL=spec/openapi.snapshot.json). Production builds never use it: they read the live
 * spec from https://api.notify.lk/v2/openapi.json.
 *
 * Usage: pnpm spec:snapshot                      (from the live spec)
 *        SPEC_URL=<url or JSON file> pnpm spec:snapshot
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadOpenApiSpec } from '../src/integrations/openapi-spec.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { spec, source, operations } = await loadOpenApiSpec({ root, source: process.env.SPEC_URL });
await writeFile(new URL('../spec/openapi.snapshot.json', import.meta.url), `${JSON.stringify(spec, null, 2)}\n`);
console.log(`Wrote spec/openapi.snapshot.json: ${operations} operations from ${source}.`);
