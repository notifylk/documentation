// @ts-check
/**
 * Opens every built page in headless Chromium with the headers Cloudflare Pages would send
 * for `/*` (read from dist/_headers, including the Content-Security-Policy), and fails on any
 * CSP violation, console error or page error. Also runs one Pagefind search.
 *
 * Usage: pnpm build && pnpm check:pages
 */
import { createServer } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

const CONTENT_TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.json': 'application/json',
	'.txt': 'text/plain; charset=utf-8',
	'.xml': 'application/xml',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.wasm': 'application/wasm',
	'.pagefind': 'application/octet-stream',
};

/**
 * The headers of the `/*` rule in dist/_headers.
 *
 * @returns {Promise<Record<string, string>>}
 */
async function readSiteWideHeaders() {
	const lines = (await readFile(path.join(DIST, '_headers'), 'utf8')).split('\n');
	const start = lines.findIndex((line) => line.trim() === '/*');
	if (start === -1) {
		throw new Error('dist/_headers has no `/*` rule.');
	}

	/** @type {Record<string, string>} */
	const headers = {};
	for (const line of lines.slice(start + 1)) {
		if (!/^\s+\S/.test(line)) {
			break;
		}
		const separator = line.indexOf(':');
		headers[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
	}
	if (!headers['Content-Security-Policy']) {
		throw new Error('The `/*` rule in dist/_headers sets no Content-Security-Policy.');
	}
	if (headers['Content-Security-Policy'].includes("'inline-script-hashes'")) {
		throw new Error('The CSP in dist/_headers still has its script hash placeholder.');
	}
	return headers;
}

/**
 * Serves dist/ like Cloudflare Pages: `/dir/` is `/dir/index.html`, unknown paths get 404.html.
 *
 * @param {Record<string, string>} headers
 * @returns {Promise<{ origin: string, close: () => void }>}
 */
async function serve(headers) {
	const server = createServer(async (request, response) => {
		const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
		let file = path.join(DIST, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
		let status = 200;
		try {
			if (!file.startsWith(DIST) || !(await stat(file)).isFile()) {
				throw new Error('not a file');
			}
		} catch {
			file = path.join(DIST, '404.html');
			status = 404;
		}
		const type = CONTENT_TYPES[/** @type {keyof typeof CONTENT_TYPES} */ (path.extname(file))] ?? 'application/octet-stream';
		response.writeHead(status, { ...headers, 'Content-Type': type });
		response.end(await readFile(file));
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
	const address = server.address();
	if (!address || typeof address === 'string') {
		throw new Error('The server has no port.');
	}
	return { origin: `http://127.0.0.1:${address.port}`, close: () => server.close() };
}

/**
 * Every built page, as a URL path.
 *
 * @returns {Promise<string[]>}
 */
async function builtPages() {
	const entries = await readdir(DIST, { recursive: true });
	return entries
		.filter((entry) => entry.endsWith('.html'))
		.map((entry) => `/${entry.split(path.sep).join('/')}`.replace(/(^|\/)index\.html$/, '$1'))
		.sort();
}

const server = await serve(await readSiteWideHeaders());
const browser = await chromium.launch();
/** @type {string[]} */
const problems = [];

try {
	for (const theme of ['light', 'dark']) {
		const context = await browser.newContext();
		await context.addInitScript((value) => {
			localStorage.setItem('starlight-theme', value);
			document.addEventListener('securitypolicyviolation', (event) => {
				console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline'}`);
			});
		}, theme);
		const page = await context.newPage();
		/** @type {string} */
		let current = '';
		page.on('console', (message) => {
			if (message.type() === 'error') {
				problems.push(`${current} (${theme}): ${message.text()}`);
			}
		});
		page.on('pageerror', (error) => problems.push(`${current} (${theme}): ${error.message}`));

		for (const pathname of await builtPages()) {
			current = pathname;
			await page.goto(server.origin + pathname, { waitUntil: 'networkidle' });
			// Fonts load lazily, only when text needs them: wait for them, so a blocked font counts.
			await page.evaluate(() => document.fonts.ready);
		}

		if (theme === 'light') {
			current = '/ (search)';
			await page.goto(`${server.origin}/`, { waitUntil: 'networkidle' });
			await page.click('button[data-open-modal]');
			await page.fill('#starlight__search input', 'balance');
			const result = page.locator('#starlight__search .pagefind-ui__result').first();
			try {
				await result.waitFor({ timeout: 10_000 });
			} catch {
				problems.push('Search for "balance" found nothing.');
			}

			// The API v2 reference is generated by starlight-openapi: check Pagefind indexes it.
			// A fresh page, so the results of the search above cannot match.
			await page.goto(`${server.origin}/`, { waitUntil: 'networkidle' });
			await page.click('button[data-open-modal]');
			await page.fill('#starlight__search input', 'cancel scheduled campaign');
			const reference = page.locator('#starlight__search .pagefind-ui__result-link[href*="/v2/reference/operations/cancelcampaign/"]').first();
			try {
				await reference.waitFor({ timeout: 10_000 });
			} catch {
				problems.push('Search for "cancel scheduled campaign" found no API v2 reference page.');
			}
		}
		await context.close();
	}
} finally {
	await browser.close();
	server.close();
}

if (problems.length > 0) {
	const shorten = (/** @type {string} */ problem) => (problem.length > 240 ? `${problem.slice(0, 240)}...` : problem);
	console.error(`${problems.length} problem(s):\n${problems.map((problem) => `- ${shorten(problem)}`).join('\n')}`);
	process.exit(1);
}
console.log(`All ${(await builtPages()).length} pages load without CSP violations or console errors, in light and dark mode, and search finds the guides and the API v2 reference.`);
