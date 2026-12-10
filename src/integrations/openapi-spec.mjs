// @ts-check
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The public API v2 spec, served by the API itself. Production builds always read it from
 * here, so the reference matches what is deployed.
 */
export const PUBLIC_SPEC_URL = 'https://api.notify.lk/v2/openapi.json';

/** How long to wait for the spec before failing the build. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * Loads the OpenAPI spec the v2 reference and guides are generated from, and checks it.
 *
 * `source` is the `SPEC_URL` environment variable: an `http(s)://` URL, or a path to a JSON
 * file (relative to the project root), such as the CI snapshot `spec/openapi.snapshot.json`.
 * Unset, it is the public spec URL.
 *
 * Throws, and so fails the build, when the spec cannot be loaded, is empty or is not an
 * OpenAPI document with operations: a build must never publish an empty reference.
 *
 * @param {{ root: string, source?: string }} options
 * @returns {Promise<{ source: string, spec: any, operations: number }>}
 */
export async function loadOpenApiSpec({ root, source }) {
	const from = source?.trim() || PUBLIC_SPEC_URL;
	const fail = (/** @type {string} */ reason) =>
		new Error(`Cannot build the API v2 reference from SPEC_URL=${from}: ${reason}`);

	/** @type {string} */
	let text;
	if (/^https?:\/\//i.test(from)) {
		/** @type {Response} */
		let response;
		try {
			response = await fetch(from, {
				headers: { Accept: 'application/json' },
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			});
		} catch (error) {
			throw fail(`the request failed (${error instanceof Error ? error.message : String(error)}).`);
		}
		if (!response.ok) {
			throw fail(`the server answered ${response.status} ${response.statusText}.`);
		}
		text = await response.text();
	} else {
		try {
			text = await readFile(path.resolve(root, from), 'utf8');
		} catch (error) {
			throw fail(`the file cannot be read (${error instanceof Error ? error.message : String(error)}).`);
		}
	}

	if (text.trim() === '') {
		throw fail('the spec is empty.');
	}

	/** @type {any} */
	let spec;
	try {
		spec = JSON.parse(text);
	} catch {
		throw fail('the spec is not valid JSON. Convert a YAML spec to JSON first.');
	}

	if (typeof spec?.openapi !== 'string' || !spec.openapi.startsWith('3.')) {
		throw fail('it is not an OpenAPI 3 document (no `openapi: 3.x`).');
	}
	const operations = Object.values(spec.paths ?? {}).flatMap((pathItem) =>
		Object.keys(pathItem ?? {}).filter((key) => ['get', 'put', 'post', 'delete', 'patch'].includes(key)),
	).length;
	if (operations === 0) {
		throw fail('it has no operations under `paths`.');
	}

	return { source: from, spec, operations };
}
