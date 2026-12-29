// @ts-check
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightOpenApi, { createOpenAPISidebarGroup } from 'starlight-openapi';
import cspScriptHashes from './src/integrations/csp-script-hashes.mjs';
import { loadOpenApiSpec, PUBLIC_SPEC_URL } from './src/integrations/openapi-spec.mjs';
import { buildV2Guides, REFERENCE_BASE } from './src/integrations/v2-guides.mjs';

const SITE = 'https://developer.notify.lk';
const ROOT = fileURLToPath(new URL('.', import.meta.url));

// The API v2 reference and guides are generated from the OpenAPI spec named by SPEC_URL: a
// URL or a path to a JSON file. Unset, it is the public spec served by the API
// (https://api.notify.lk/v2/openapi.json), which production builds use, so the docs always
// match what is deployed. CI sets SPEC_URL=spec/openapi.snapshot.json. The build fails if the
// spec cannot be loaded, is empty or has no operations: an empty reference is never published.
const { spec, source, operations } = await loadOpenApiSpec({ root: ROOT, source: process.env.SPEC_URL });

// Writes the guides (src/content/docs/v2/guides/_generated/, gitignored) and returns the copy of the
// spec that starlight-openapi renders. See src/integrations/v2-guides.mjs.
const { referenceSpec, guides } = await buildV2Guides({ root: ROOT, spec });
const REFERENCE_SPEC_FILE = fileURLToPath(new URL('./.cache/openapi.reference.json', import.meta.url));
await mkdir(fileURLToPath(new URL('./.cache/', import.meta.url)), { recursive: true });
await writeFile(REFERENCE_SPEC_FILE, JSON.stringify(referenceSpec));
console.info(`API v2: ${operations} operations and ${guides.length} guides from ${source}`);

const v2Reference = createOpenAPISidebarGroup();

/**
 * The reference's operation pages, for llms.txt: `/v2/reference/operations/<operationId>/`,
 * and `/v2/reference/webhooks/<operationId>/` for the webhook request.
 */
const v2Operations = [
	...Object.entries({ operations: spec.paths, webhooks: spec.webhooks ?? {} }).flatMap(([kind, pathItems]) =>
		Object.values(pathItems).flatMap((pathItem) =>
			Object.values(pathItem ?? {})
				.filter((operation) => typeof operation?.operationId === 'string')
				.map((operation) => ({
					summary: operation.summary ?? operation.operationId,
					url: `${SITE}/${REFERENCE_BASE}/${kind}/${operation.operationId.toLowerCase()}/`,
				})),
		),
	),
];

export default defineConfig({
	site: SITE,
	// Every page is a directory with an index.html, so URLs end in a slash
	// (/v1/api-endpoints/). public/_redirects relies on this.
	trailingSlash: 'always',
	build: { format: 'directory' },
	vite: {
		build: {
			// Never inline assets as data: URIs (Vite does that below 4 KiB, e.g. small font
			// subsets). Everything stays a file under /_astro/, so the CSP needs no `data:` fonts.
			assetsInlineLimit: 0,
		},
	},
	integrations: [
		starlight({
			title: 'Notify.lk Developers',
			description:
				'Developer documentation for Notify.lk, the SMS gateway for Sri Lanka: the v1 HTTP API, the v2 REST API (beta) and integrations.',
			logo: {
				light: './src/assets/notify-logo-light.png',
				dark: './src/assets/notify-logo-dark.png',
				alt: 'Notify.lk',
				replacesTitle: true,
			},
			favicon: '/favicon.ico',
			// src/pages/404.astro builds the 404 page.
			disable404Route: true,
			head: [
				{ tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' } },
				{ tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192x192.png' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
			],
			customCss: [
				'@fontsource-variable/instrument-sans/index.css',
				'@fontsource-variable/jetbrains-mono/index.css',
				'./src/styles/notify.css',
			],
			components: {
				// Two rows: logo, search and account links, then the section tabs.
				Header: './src/components/Header.astro',
				// The same links in the mobile menu, where the header has no room for them.
				SocialIcons: './src/components/HeaderLinks.astro',
				// The home page opens with a request in three languages.
				Hero: './src/components/Hero.astro',
			},
			// Adds the Beta banner to every page under /v2/, including the generated reference, and
			// limits the sidebar to the section (tab) the page is in.
			routeMiddleware: './src/routeData.ts',
			expressiveCode: {
				// The spec's curl samples (`x-codeSamples`) use `lang: Shell`, the Redocly
				// convention. Shiki's language names are lowercase.
				shiki: { langAlias: { Shell: 'shell', PHP: 'php', JavaScript: 'javascript' } },
				themes: ['github-dark', 'github-light'],
				useStarlightUiThemeColors: false,
				styleOverrides: {
					borderRadius: '0.5rem',
					borderColor: 'var(--sl-color-gray-5)',
					codeBackground: 'var(--notify-code-bg)',
					codeFontFamily: 'var(--__sl-font-mono)',
					codeFontSize: '0.8125rem',
					frames: {
						frameBoxShadowCssValue: 'none',
						editorBackground: 'var(--notify-code-bg)',
						terminalBackground: 'var(--notify-code-bg)',
						terminalTitlebarBackground: 'var(--notify-code-bg)',
						terminalTitlebarBorderBottomColor: 'transparent',
					},
				},
			},
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/notifylk' }],
			sidebar: [
				{
					label: 'API v1',
					items: [
						{ label: 'Overview and integrations', link: '/v1/' },
						{ label: 'Direct API endpoints', link: '/v1/api-endpoints/' },
					],
				},
				{
					label: 'API v2',
					badge: { text: 'Beta', variant: 'caution' },
					items: [
						{ label: 'Introduction', link: '/v2/' },
						{
							label: 'Guides',
							items: guides.map((guide) => ({ label: guide.title, link: `/v2/guides/${guide.slug}/` })),
						},
						v2Reference,
					],
				},
			],
			plugins: [
				// One static page per operation, plus the webhook request, the tags and an
				// overview, under /v2/reference/. Read-only: the plugin has no "try it".
				starlightOpenApi([
					{
						base: REFERENCE_BASE,
						schema: REFERENCE_SPEC_FILE,
						sidebar: { label: 'Reference', group: v2Reference, collapsed: false, operations: { badges: true } },
					},
				]),
				starlightLlmsTxt({
					projectName: 'Notify.lk',
					description:
						'Notify.lk is an SMS gateway for Sri Lanka. It offers a simple HTTP API (v1, stable) and a REST API (v2, in beta) for sending SMS and managing contacts, groups and messages.',
					details: [
						'- API v1 (`https://app.notify.lk/api/v1/`) is the stable, default API. It authenticates with a user ID and an API key.',
						'- API v2 (`https://api.notify.lk/v2/`) is in beta. Its reference and guides are published under `/v2/`.',
						'',
						`API v2 is described by its OpenAPI 3.1 spec, the complete machine-readable reference: ${PUBLIC_SPEC_URL}`,
						'',
						'API v2 pages:',
						'',
						`- [API v2 introduction](${SITE}/v2/)`,
						...guides.map((guide) => `- [${guide.title}](${SITE}/v2/guides/${guide.slug}/)`),
						`- [API v2 reference overview](${SITE}/${REFERENCE_BASE}/)`,
						...v2Operations.map((operation) => `- [${operation.summary}](${operation.url})`),
					].join('\n'),
					optionalLinks: [
						{
							label: 'API v2 OpenAPI spec',
							url: PUBLIC_SPEC_URL,
							description: 'the OpenAPI 3.1 document (JSON) the API v2 reference is generated from',
						},
					],
					customSets: [
						{
							label: 'API v2 guides',
							description: 'the API v2 (beta) introduction and guides only',
							paths: ['v2/**'],
						},
					],
				}),
			],
		}),
		cspScriptHashes(),
	],
});
