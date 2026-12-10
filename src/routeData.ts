import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * The Beta banner on every API v2 page. A route middleware rather than `banner` frontmatter,
 * so it also reaches the reference pages that starlight-openapi generates, which have no
 * frontmatter of their own.
 */
const V2_BETA_BANNER =
	'API v2 is in beta and is enabled per account. <a href="/v2/reference/#beta">What beta means</a> · <a href="/v1/">API v1</a> is the stable API.';

export const onRequest = defineRouteMiddleware((context) => {
	const { entry } = context.locals.starlightRoute;
	if (context.url.pathname.startsWith('/v2/') && !entry.data.banner) {
		entry.data.banner = { content: V2_BETA_BANNER };
	}
});
