// @ts-check
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The token in public/_headers that is replaced with the script hashes. */
const PLACEHOLDER = "'inline-script-hashes'";

/** Cloudflare Pages ignores `_headers` lines longer than this. */
const MAX_LINE_LENGTH = 2000;

/**
 * Starlight and Astro put a few small inline <script> elements on every page (theme
 * selection, sidebar state, search shortcut). Rather than allowing every inline script
 * with 'unsafe-inline', this integration hashes the inline scripts of the built pages and
 * writes those hashes into the Content-Security-Policy in dist/_headers, so the policy
 * follows Starlight upgrades and new pages by itself.
 *
 * @returns {import('astro').AstroIntegration}
 */
export default function cspScriptHashes() {
	return {
		name: 'notify:csp-script-hashes',
		hooks: {
			'astro:build:done': async ({ dir, logger }) => {
				const outDir = fileURLToPath(dir);
				const entries = await readdir(outDir, { recursive: true });
				const htmlFiles = entries.filter((entry) => entry.endsWith('.html'));

				/** @type {Set<string>} */
				const hashes = new Set();
				for (const file of htmlFiles) {
					const html = await readFile(path.join(outDir, file), 'utf8');
					for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
						const isExternal = /\bsrc\s*=/i.test(attributes);
						const isData = /\btype\s*=\s*["']?application\/(ld\+)?json/i.test(attributes);
						if (isExternal || isData || body.length === 0) {
							continue;
						}
						hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
					}
				}

				const headersFile = path.join(outDir, '_headers');
				const headers = await readFile(headersFile, 'utf8');
				if (!headers.includes(PLACEHOLDER)) {
					throw new Error(`${headersFile} has no ${PLACEHOLDER} placeholder for the CSP script hashes.`);
				}

				const result = headers.replaceAll(PLACEHOLDER, [...hashes].sort().join(' '));
				const longLine = result.split('\n').find((line) => line.length > MAX_LINE_LENGTH);
				if (longLine) {
					throw new Error(`A line in ${headersFile} is longer than ${MAX_LINE_LENGTH} characters, so Cloudflare Pages would ignore it.`);
				}

				await writeFile(headersFile, result);
				logger.info(`Added ${hashes.size} inline script hashes from ${htmlFiles.length} pages to the CSP in _headers.`);
			},
		},
	};
}
