import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';
import { sectionOf } from './sections';

/**
 * The Beta banner on every API v2 page. A route middleware rather than `banner` frontmatter,
 * so it also reaches the reference pages that starlight-openapi generates, which have no
 * frontmatter of their own. A page with its own `banner` shows both, the Beta notice first.
 */
const V2_BETA_BANNER =
	'API v2 is in beta and open to every account. <a href="/v2/reference/#beta">What beta means</a> · <a href="/v1/">API v1</a> is the stable API.<br />The PHP and Node.js SDKs in the code samples are not released yet. Use the curl samples until then.';

type Sidebar = StarlightRouteData['sidebar'];

/** The entries of the group with this label. Throws, so renaming a group fails the build. */
function groupEntries(sidebar: Sidebar, label: string): Sidebar {
	const group = sidebar.find((entry) => entry.type === 'group' && entry.label === label);
	if (group?.type !== 'group') {
		throw new Error(`The sidebar has no "${label}" group (src/routeData.ts).`);
	}
	return group.entries;
}

export const onRequest = defineRouteMiddleware(async (context, next) => {
	const { starlightRoute } = context.locals;
	const { entry } = starlightRoute;
	const { pathname } = context.url;

	if (pathname.startsWith('/v2/')) {
		const own = entry.data.banner?.content;
		entry.data.banner = { content: own ? `${V2_BETA_BANNER}<br />${own}` : V2_BETA_BANNER };
	}

	// After starlight-openapi's middleware, which fills in the Reference group.
	await next();

	const section = sectionOf(pathname);
	if (section === 'v1') {
		starlightRoute.sidebar = groupEntries(starlightRoute.sidebar, 'API v1');
	} else if (section) {
		const v2 = groupEntries(starlightRoute.sidebar, 'API v2');
		starlightRoute.sidebar =
			section === 'v2'
				? v2.filter((item) => item.label !== 'Reference')
				: groupEntries(v2, 'Reference');
	}

	// Operation pages show the request beside the text instead of a table of contents.
	if (/^\/v2\/reference\/(operations\/(?!tags\/)|webhooks\/)/.test(pathname)) {
		starlightRoute.toc = undefined;
	}
});
