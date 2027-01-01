// What the page is told of the human's project (page-apart#D1): read from its files, nothing started nor written.
import {
	CONFIG_FILE,
	find,
	isApp,
	type LangGraphJson,
	nearestAbove,
	several,
	storeGapOf,
} from "./langgraph-json";

export { CONFIG_FILE, type LangGraphJson, nearestAbove };

export const ProjectReading = {
	find,
	several,
	isApp,
	/** V4-1: why a Python graph's runs keep no store calls; undefined for a Node graph. */
	storeGapOf,
};
