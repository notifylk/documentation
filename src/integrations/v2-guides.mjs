// @ts-check
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PUBLIC_SPEC_URL } from './openapi-spec.mjs';

/**
 * The API v2 guides are generated from the OpenAPI spec, so they always say what the spec
 * says: the spec, maintained and tested together with the API, stays the single source.
 *
 * The spec's `info.description` is a long Markdown document of `##` sections. starlight-openapi
 * renders it on one overview page whose sections are missing from "On this page", so each
 * guide below takes some of those sections and gets its own page, with its own table of
 * contents and search entries. The reference overview keeps the sections no guide takes
 * (such as "Beta") and links to the guides instead of repeating them.
 *
 * Only the `lead` and `description` of a guide are written here. Everything else on a
 * generated page is the spec's own text. Getting started is hand-written
 * (src/content/docs/v2/guides/getting-started.mdx).
 */

/**
 * Where the generated guides are written (gitignored). The build empties this folder, and only
 * this folder, on every run, so it never touches the hand-written pages next to it. Each page
 * sets its `slug`, so the URLs stay /v2/guides/<slug>/.
 */
export const GUIDES_DIR = 'src/content/docs/v2/guides/_generated';

/**
 * The `info.description` sections that stay on the reference overview on purpose. Any other
 * section no guide takes stays there too, but with a warning, so a new section in the spec
 * doesn't land on the overview unnoticed. With SPEC_SECTIONS_STRICT=true (set in CI), it fails
 * the build instead.
 */
export const OVERVIEW_SECTIONS = ['Beta'];

/** The URL path of the generated reference (starlight-openapi's `base`). */
export const REFERENCE_BASE = 'v2/reference';

/**
 * @typedef {object} Guide
 * @property {string} slug The page's file name and URL segment under /v2/guides/.
 * @property {string} title
 * @property {string} description For the page's meta description and the guide list.
 * @property {string} [lead] Markdown shown before the spec's text.
 * @property {string[]} [sections] The `info.description` sections (`##` headings) the page takes.
 * @property {'bearerAuth'} [securityScheme] A security scheme whose description the page takes.
 */

/** @type {Guide[]} */
export const GUIDES = [
	{
		slug: 'authentication',
		title: 'Authentication',
		description: 'API v2 tokens: how to create them, scopes, sender ID limits and expiry.',
		lead: [
			'Every request authenticates with an API token, sent as a bearer token in the `Authorization` header:',
			'',
			'```http',
			'Authorization: Bearer <token>',
			'```',
		].join('\n'),
		securityScheme: 'bearerAuth',
	},
	{
		slug: 'concepts',
		title: 'Concepts and conventions',
		description:
			'Messages and campaigns, data retention, channels, compatibility, phone numbers, the address book, statuses, scheduled sends, request IDs, amounts, timestamps and ids.',
		sections: [
			'Concepts',
			'Channels',
			'Compatibility',
			'Phone numbers',
			'Address book',
			'Statuses',
			'Scheduled sends',
			'Request IDs',
			'Amounts',
			'Timestamps',
			'Ids',
			'Created resources',
		],
	},
	{
		slug: 'errors',
		title: 'Errors',
		description: 'The API v2 error envelope, every error code with its HTTP status and meaning, and how unknown fields are handled.',
		sections: ['Errors'],
	},
	{
		slug: 'idempotency',
		title: 'Idempotency',
		description: 'Retry sends safely with the Idempotency-Key header.',
		sections: ['Idempotent sends'],
	},
	{
		slug: 'pagination',
		title: 'Pagination',
		description: 'Cursor pagination on API v2 list endpoints.',
		sections: ['Pagination'],
	},
	{
		slug: 'rate-limits',
		title: 'Rate limits',
		description: 'The API v2 rate-limit buckets, their headers, and the limits on failed authentication.',
		sections: ['Rate limiting'],
	},
	{
		slug: 'webhooks',
		title: 'Webhooks',
		description:
			'Webhook event types, batched delivery and retries, deduplication, source IP addresses and signature verification.',
		sections: ['Webhooks'],
	},
];

/** The hand-written guide, listed first. */
export const GETTING_STARTED = { slug: 'getting-started', title: 'Getting started' };

/**
 * Links (`[label](url)`) that do not end the Markdown in a URL-less state when inserted.
 *
 * @param {string} label
 * @param {string} url
 */
const link = (label, url) => `[${label}](${url})`;

/**
 * A heading's anchor, as Starlight (github-slugger) makes it for these plain headings.
 *
 * @param {string} heading
 */
export const anchor = (heading) =>
	heading
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.replace(/\s/g, '-');

/**
 * Splits Markdown into the text before the first `##` heading and its `##` sections, ignoring
 * headings inside fenced code blocks.
 *
 * @param {string} markdown
 * @returns {{ preamble: string, sections: { heading: string, body: string }[] }}
 */
export function splitSections(markdown) {
	/** @type {{ heading: string, lines: string[] }[]} */
	const sections = [];
	/** @type {string[]} */
	const preamble = [];
	let inFence = false;
	for (const line of markdown.split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) {
			inFence = !inFence;
		}
		const heading = inFence ? null : /^## (.+?)\s*$/.exec(line);
		if (heading) {
			sections.push({ heading: heading[1], lines: [] });
		} else if (sections.length > 0) {
			sections[sections.length - 1].lines.push(line);
		} else {
			preamble.push(line);
		}
	}
	return {
		preamble: preamble.join('\n').trim(),
		sections: sections.map(({ heading, lines }) => ({ heading, body: lines.join('\n').trim() })),
	};
}

/**
 * The `###` subheadings of a section body, outside code blocks.
 *
 * @param {string} body
 */
function subheadings(body) {
	/** @type {string[]} */
	const found = [];
	let inFence = false;
	for (const line of body.split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) {
			inFence = !inFence;
		}
		const heading = inFence ? null : /^### (.+?)\s*$/.exec(line);
		if (heading) {
			found.push(heading[1]);
		}
	}
	return found;
}

/**
 * Raises every heading outside code blocks by one level (`###` becomes `##`).
 *
 * @param {string} body
 */
function promoteHeadings(body) {
	let inFence = false;
	return body
		.split('\n')
		.map((line) => {
			if (/^\s*(```|~~~)/.test(line)) {
				inFence = !inFence;
			}
			return !inFence && /^#{3,6} /.test(line) ? line.slice(1) : line;
		})
		.join('\n');
}

/**
 * Applies `replace` to the parts of Markdown that are not code (fenced blocks or inline code).
 *
 * @param {string} markdown
 * @param {(text: string) => string} replace
 */
function outsideCode(markdown, replace) {
	return markdown
		.split(/(^\s*```[\s\S]*?^\s*```)/m)
		.map((part, index) =>
			index % 2 === 1
				? part
				: part
						.split(/(`[^`]*`)/)
						.map((piece, pieceIndex) => (pieceIndex % 2 === 1 ? piece : replace(piece)))
						.join(''),
		)
		.join('');
}

/**
 * @param {any} spec The parsed OpenAPI document.
 */
function webhookOperationUrl(spec) {
	const [name, pathItem] = Object.entries(spec.webhooks ?? {})[0] ?? [];
	const operationId = pathItem?.post?.operationId ?? name;
	return operationId ? `/${REFERENCE_BASE}/webhooks/${String(operationId).toLowerCase()}/` : null;
}

/**
 * Builds the API v2 guides from the spec, writes them to GUIDES_DIR, and returns the copy of
 * the spec that starlight-openapi renders: its overview keeps only the sections no guide
 * takes, plus links to the guides, and the spec's quoted references to its own sections
 * (`see "Rate limiting"`) become links to the page that now holds that section.
 *
 * Throws when a section or security scheme a guide takes is missing from the spec or empty,
 * so a renamed or emptied section fails the build instead of leaving an empty guide.
 *
 * @param {{ root: string, spec: any }} options
 * @returns {Promise<{ referenceSpec: any, guides: { slug: string, title: string, description: string }[] }>}
 */
export async function buildV2Guides({ root, spec }) {
	const description = typeof spec.info?.description === 'string' ? spec.info.description : '';
	const { preamble, sections } = splitSections(description);
	const byHeading = new Map(sections.map((section) => [section.heading, section]));

	/** Section and subsection names, mapped to the URL that now holds them. @type {Map<string, string>} */
	const targets = new Map();
	for (const guide of GUIDES) {
		const page = `/v2/guides/${guide.slug}/`;
		const many = (guide.sections?.length ?? 0) > 1;
		for (const heading of guide.sections ?? []) {
			const section = byHeading.get(heading);
			if (!section) {
				throw new Error(
					`The API v2 guide "${guide.title}" takes the section "## ${heading}" of the spec's info.description, but the spec has no such section. Update GUIDES in src/integrations/v2-guides.mjs.`,
				);
			}
			if (section.body.trim() === '') {
				throw new Error(
					`The API v2 guide "${guide.title}" takes the section "## ${heading}" of the spec's info.description, but that section is empty.`,
				);
			}
			targets.set(heading, many ? `${page}#${anchor(heading)}` : page);
			for (const subheading of subheadings(section.body)) {
				targets.set(subheading, `${page}#${anchor(subheading)}`);
			}
		}
	}
	const kept = sections.filter((section) => !targets.has(section.heading));
	const unmapped = kept.filter((section) => !OVERVIEW_SECTIONS.includes(section.heading)).map((section) => section.heading);
	if (unmapped.length > 0) {
		const message = `The spec's info.description has section(s) no API v2 guide takes: ${unmapped.map((heading) => `"## ${heading}"`).join(', ')}. They are shown on the reference overview. Add each to a guide in GUIDES, or to OVERVIEW_SECTIONS, in src/integrations/v2-guides.mjs.`;
		if (process.env.SPEC_SECTIONS_STRICT === 'true') {
			throw new Error(message);
		}
		console.warn(`Warning: ${message}`);
	}
	for (const section of kept) {
		targets.set(section.heading, `/${REFERENCE_BASE}/#${anchor(section.heading)}`);
	}

	const webhookOperation = webhookOperationUrl(spec);
	/** @param {string} markdown */
	const linkify = (markdown) =>
		outsideCode(markdown, (text) => {
			let result = text;
			// The Webhooks section says the request "is documented under "Webhooks" as `events`":
			// that is the webhook operation in the reference, not the Webhooks guide.
			if (webhookOperation) {
				result = result.replace(/under\s+"Webhooks"(\s+as)/g, (_, as) => `under ${link('Webhooks', webhookOperation)}${as}`);
			}
			for (const [heading, url] of targets) {
				const words = heading.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
				result = result.replace(new RegExp(`"(${words.join('\\s+')})"`, 'g'), (_, label) => link(label, url));
			}
			return result;
		});

	const scheme = spec.components?.securitySchemes?.bearerAuth;

	// GUIDES_DIR holds only generated pages: start it afresh, so a removed guide disappears.
	const dir = path.resolve(root, GUIDES_DIR);
	await rm(dir, { recursive: true, force: true });
	await mkdir(dir, { recursive: true });

	for (const guide of GUIDES) {
		/** @type {string[]} */
		const parts = [];
		if (guide.lead) {
			parts.push(guide.lead);
		}
		if (guide.securityScheme) {
			const text = spec.components?.securitySchemes?.[guide.securityScheme]?.description;
			if (typeof text !== 'string' || text.trim() === '') {
				throw new Error(
					`The API v2 guide "${guide.title}" takes the description of the security scheme "${guide.securityScheme}", but the spec has none.`,
				);
			}
			// The scheme's paragraphs start with bold labels ("**Scopes.**"): make them headings,
			// so they are listed under "On this page".
			parts.push(linkify(text.trim().replace(/^\*\*([A-Z][\w ]*)\.\*\*\s*/gm, '## $1\n\n')));
		}
		const many = (guide.sections?.length ?? 0) > 1;
		for (const heading of guide.sections ?? []) {
			const body = /** @type {{ body: string }} */ (byHeading.get(heading)).body;
			parts.push(many ? `## ${heading}\n\n${linkify(body)}` : linkify(promoteHeadings(body)));
		}
		parts.push(
			`_This page is generated from the [API v2 OpenAPI spec](${PUBLIC_SPEC_URL}), version ${spec.info?.version ?? ''}._`,
		);

		const frontmatter = [
			'---',
			'# Generated from the OpenAPI spec by src/integrations/v2-guides.mjs. Do not edit.',
			`slug: v2/guides/${guide.slug}`,
			`title: ${JSON.stringify(guide.title)}`,
			`description: ${JSON.stringify(guide.description)}`,
			'---',
		].join('\n');
		await writeFile(path.join(dir, `${guide.slug}.md`), `${frontmatter}\n\n${parts.join('\n\n')}\n`);
	}

	// The spec starlight-openapi renders. A deep copy: the original stays as served.
	const referenceSpec = structuredClone(spec);
	const guideList = [
		`- ${link(GETTING_STARTED.title, `/v2/guides/${GETTING_STARTED.slug}/`)}`,
		...GUIDES.map((guide) => `- ${link(guide.title, `/v2/guides/${guide.slug}/`)}: ${guide.description}`),
	].join('\n');
	referenceSpec.info.description = [
		preamble,
		...kept.map((section) => `## ${section.heading}\n\n${section.body}`),
		`## Guides\n\nThe rest of this reference's introduction is in the guides:\n\n${guideList}`,
	]
		.filter((part) => part !== '')
		.join('\n\n');
	if (scheme) {
		referenceSpec.components.securitySchemes.bearerAuth.description =
			'Send an API token as a bearer token: `Authorization: Bearer <token>`. See [Authentication](/v2/guides/authentication/) for creating tokens, their scopes and expiry.';
	}
	linkifyDescriptions(referenceSpec, linkify);
	titleReferencedVariants(referenceSpec);

	return {
		referenceSpec,
		guides: [
			{ slug: GETTING_STARTED.slug, title: GETTING_STARTED.title, description: '' },
			...GUIDES.map(({ slug, title, description }) => ({ slug, title, description })),
		],
	};
}

/**
 * Runs `linkify` on every `description` string in the document, in place.
 *
 * @param {any} node
 * @param {(markdown: string) => string} linkify
 */
function linkifyDescriptions(node, linkify) {
	if (Array.isArray(node)) {
		node.forEach((item) => linkifyDescriptions(item, linkify));
	} else if (node && typeof node === 'object') {
		for (const [key, value] of Object.entries(node)) {
			if (key === 'description' && typeof value === 'string') {
				node[key] = linkify(value);
			} else if (!['example', 'examples', 'x-codeSamples'].includes(key)) {
				linkifyDescriptions(value, linkify);
			}
		}
	}
}

/**
 * starlight-openapi labels the alternatives of a `oneOf` / `anyOf` with their `title`, or else
 * just "object". Gives each component schema used as an alternative its name as a title, so
 * the webhook event alternatives read `MessageWebhookEvent`, `BalanceLowWebhookEvent`, ...
 *
 * @param {any} spec
 */
function titleReferencedVariants(spec) {
	const schemas = spec.components?.schemas ?? {};
	/** @param {any} node */
	const visit = (node) => {
		if (Array.isArray(node)) {
			node.forEach(visit);
			return;
		}
		if (!node || typeof node !== 'object') {
			return;
		}
		for (const key of ['oneOf', 'anyOf']) {
			for (const variant of Array.isArray(node[key]) ? node[key] : []) {
				const name = /^#\/components\/schemas\/(.+)$/.exec(variant?.$ref ?? '')?.[1];
				if (name && schemas[name] && schemas[name].title === undefined) {
					schemas[name].title = name;
				}
			}
		}
		Object.values(node).forEach(visit);
	};
	visit(spec);
}
