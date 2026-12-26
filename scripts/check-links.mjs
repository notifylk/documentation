// @ts-check
/**
 * Checks every internal link in the built site: each `href` and `src` on a built page that
 * points at this site (a root-relative path, or https://developer.notify.lk/...) must resolve
 * to a built file, and a `#fragment` must name an element `id` on the target page. Links in
 * llms.txt are checked the same way. External links are not fetched.
 *
 * Paths that public/_redirects redirects count as resolved.
 *
 * Usage: pnpm build && pnpm check:links
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const SITE = 'https://developer.notify.lk';

/** @param {string} file */
const exists = async (file) => {
	try {
		return (await stat(file)).isFile();
	} catch {
		return false;
	}
};

/**
 * The built file a URL path is served from, or null.
 *
 * @param {string} pathname
 */
async function resolve(pathname) {
	const file = path.join(DIST, decodeURIComponent(pathname));
	if (!file.startsWith(DIST)) {
		return null;
	}
	for (const candidate of pathname.endsWith('/') ? [path.join(file, 'index.html')] : [file, path.join(file, 'index.html')]) {
		if (await exists(candidate)) {
			return candidate;
		}
	}
	return null;
}

/** The source paths of dist/_redirects (`/from  /to  301`). */
const redirects = (await readFile(path.join(DIST, '_redirects'), 'utf8'))
	.split('\n')
	.map((line) => line.trim())
	.filter((line) => line !== '' && !line.startsWith('#'))
	.map((line) => line.split(/\s+/)[0]);

/** @param {string} pathname */
const isRedirected = (pathname) =>
	redirects.some((from) => (from.endsWith('*') ? pathname.startsWith(from.slice(0, -1)) : pathname === from));

/** @type {Map<string, Set<string>>} */
const idsByFile = new Map();
/** @param {string} file */
async function ids(file) {
	let found = idsByFile.get(file);
	if (!found) {
		const html = await readFile(file, 'utf8');
		found = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
		idsByFile.set(file, found);
	}
	return found;
}

const entries = (await readdir(DIST, { recursive: true })).map((entry) => entry.split(path.sep).join('/'));
const pages = entries.filter((entry) => entry.endsWith('.html'));

/** @type {{ from: string, link: string }[]} */
const links = [];
for (const page of pages) {
	// A page's canonical URL names the page itself, which for 404.html is the unbuilt /404/.
	const html = (await readFile(path.join(DIST, page), 'utf8')).replace(/<link rel="canonical"[^>]*>/g, '');
	for (const [, , value] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
		links.push({ from: `/${page}`, link: value.replaceAll('&amp;', '&') });
	}
}
for (const file of ['llms.txt']) {
	const text = await readFile(path.join(DIST, file), 'utf8');
	for (const [, value] of text.matchAll(/\]\((https:\/\/developer\.notify\.lk[^)\s]*)\)/g)) {
		links.push({ from: `/${file}`, link: value });
	}
}

/** @type {string[]} */
const problems = [];
let checked = 0;
for (const { from, link } of links) {
	let url;
	try {
		url = new URL(link, `${SITE}${from}`);
	} catch {
		problems.push(`${from}: unparseable link ${link}`);
		continue;
	}
	if (url.origin !== SITE) {
		continue;
	}
	checked++;
	const target = url.pathname === from && link.startsWith('#') ? path.join(DIST, from) : await resolve(url.pathname);
	if (!target) {
		if (!isRedirected(url.pathname)) {
			problems.push(`${from}: ${link} does not exist`);
		}
		continue;
	}
	const fragment = decodeURIComponent(url.hash.slice(1));
	if (fragment && fragment !== '_top' && target.endsWith('.html') && !(await ids(target)).has(fragment)) {
		problems.push(`${from}: ${link} has no element with id "${fragment}"`);
	}
}

if (problems.length > 0) {
	const unique = [...new Set(problems)];
	console.error(`${unique.length} broken internal link(s):\n${unique.map((problem) => `- ${problem}`).join('\n')}`);
	process.exit(1);
}
console.log(`All ${checked} internal links on ${pages.length} pages and in llms.txt resolve.`);
