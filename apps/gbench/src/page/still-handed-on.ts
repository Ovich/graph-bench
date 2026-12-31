/** Each page address, as its route's pattern, that the machinery still answers: the page's thread hands it on. A POST is
 * not listed: it is the machinery's for good. */
export const STILL_HANDED_ON: readonly string[] = [
	"/api/state",
	// when none is kept (`graph-routes.ts`)
	"/api/graphs/:graphId/structure",
	"/api/experiments",
	"/api/experiments/:n",
	"/api/live",
];
