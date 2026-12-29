/** The site's three sections: the tabs in the header, and what the sidebar is limited to. */
export const sections = [
	{ id: 'v1', label: 'API v1', href: '/v1/' },
	{ id: 'v2', label: 'API v2 guides', href: '/v2/' },
	{ id: 'v2-reference', label: 'API v2 reference', href: '/v2/reference/' },
] as const;

/** The section a page is in, or undefined for the home and 404 pages. */
export function sectionOf(pathname: string): (typeof sections)[number]['id'] | undefined {
	if (pathname.startsWith('/v2/reference/')) return 'v2-reference';
	if (pathname.startsWith('/v2/')) return 'v2';
	if (pathname.startsWith('/v1/')) return 'v1';
	return undefined;
}
