// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import cspScriptHashes from './src/integrations/csp-script-hashes.mjs';

const SITE = 'https://developer.notify.lk';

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
				'@fontsource/open-sans/400.css',
				'@fontsource/open-sans/600.css',
				'@fontsource/open-sans/700.css',
				'./src/styles/notify.css',
			],
			components: {
				// Adds the www.notify.lk and dashboard sign-up links to the header.
				SocialIcons: './src/components/HeaderLinks.astro',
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
						// #669 adds the v2 guides (src/content/docs/v2/guides/) and the reference
						// generated from the OpenAPI spec here.
					],
				},
			],
			plugins: [
				starlightLlmsTxt({
					projectName: 'Notify.lk',
					description:
						'Notify.lk is an SMS gateway for Sri Lanka. It offers a simple HTTP API (v1, stable) and a REST API (v2, in beta) for sending SMS and managing contacts, groups and messages.',
					details: [
						'- API v1 (`https://app.notify.lk/api/v1/`) is the stable, default API. It authenticates with a user ID and an API key.',
						'- API v2 (`https://api.notify.lk/v2/`) is in beta. Its reference is published under `/v2/`.',
					].join('\n'),
					// #669 adds the raw OpenAPI spec (https://api.notify.lk/v2/openapi.json) to `optionalLinks`.
				}),
			],
		}),
		cspScriptHashes(),
	],
});
