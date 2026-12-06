// The graph pane's zoom: 25% steps from 25% to 400%, a fit that shows the whole graph, the zoom kept per graph id for
// the page session, and the minimap's arithmetic. Pure, so the steps and clamps are tested without a browser.

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
const ZOOM_STEP = 0.25;

/** A zoom held within 25%–400%. */
export const clampZoom = (zoom: number): number =>
	Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

/** The next 25% step up; a zoom between steps (a fit) goes to the step above it. */
export const zoomIn = (zoom: number): number =>
	clampZoom(Math.floor(zoom / ZOOM_STEP + 1e-6) * ZOOM_STEP + ZOOM_STEP);

/** The next 25% step down; a zoom between steps goes to the step below it. */
export const zoomOut = (zoom: number): number =>
	clampZoom(Math.ceil(zoom / ZOOM_STEP - 1e-6) * ZOOM_STEP - ZOOM_STEP);

/** The largest 25% step at which the whole graph fits the panel, never above 100% and never under 25%. */
export function fitZoom(
	content: { width: number; height: number },
	panel: { width: number; height: number },
): number {
	if (content.width <= 0 || content.height <= 0) return 1;
	const whole = Math.min(
		1,
		panel.width / content.width,
		panel.height / content.height,
	);
	return clampZoom(Math.floor(whole / ZOOM_STEP + 1e-6) * ZOOM_STEP);
}

/** `75%`. */
export const zoomWords = (zoom: number): string => `${Math.round(zoom * 100)}%`;

/** The scroll that keeps the graph's point under `at` (a point in the panel) in place as the zoom changes. */
export const scrollAround = (
	scroll: number,
	at: number,
	from: number,
	to: number,
): number => Math.max(0, ((scroll + at) * to) / from - at);

/** The drawn graph overflows the visible panel: the minimap is shown. */
export const overflows = (
	drawn: { width: number; height: number },
	panel: { width: number; height: number },
): boolean => drawn.width > panel.width + 1 || drawn.height > panel.height + 1;

/** The zoom chosen for each graph id, kept for the page session (a reload fits again). */
const keptZooms = new Map<string, number>();
export const keptZoomOf = (graphId: string): number | undefined =>
	keptZooms.get(graphId);
export const keepZoom = (graphId: string, zoom: number): void => {
	keptZooms.set(graphId, zoom);
};
