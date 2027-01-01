// What the poll says that the instance alone knows: the project, how it is served, its servers. Kept in the records for the
// page's thread (`now-watch.ts`).
import { join } from "node:path";
import type {
	InstanceState,
	LanggraphConfigState,
} from "@graph-bench/contracts";
import { Capture } from "../capture";
import { invokedText } from "../lib/invoked-text";
import { Project } from "../project";
import type { Records } from "../records";
import {
	type MenuServersOptions,
	notAttachedOf,
	serversOfAll,
} from "./menu-servers";

export interface BenchFieldsOptions extends MenuServersOptions {
	/** The port the start command names, while nothing is attached. */
	startPort?: number;
}

const graphIdsOf = (records: Records): string[] =>
	records.graphs.list().map((graph) => graph.graphId);

/** graph-bench-connect#D15: read each time, so an edited `langgraph.json` shows at once. */
function langgraphConfigOf(
	records: Records,
	port?: number,
): LanggraphConfigState | null {
	const { folder } = records.project;
	const [first] = Project.several(folder);
	const config =
		Project.find(folder, { served: graphIdsOf(records) }) ??
		// several and none attached: the first says how one is served, never that this is an app
		(first === undefined ? null : Project.find(join(folder, first)));
	return config
		? {
				configFile: config.configFile,
				language: config.language,
				graphs: config.graphs.map((graph) => graph.id),
				// T125, V3-18: the brief's serve line, record form where the store capture works, as gbench was invoked
				startCommand: invokedText(
					Capture.servedRecordedLine(
						config.language,
						Project.startCommand(config, folder, port),
					),
				),
			}
		: null;
}

export function benchFieldsOf(
	options: BenchFieldsOptions,
): Pick<
	InstanceState,
	"project" | "langgraphConfig" | "servers" | "notAttached"
> {
	const { records } = options;
	const servers = serversOfAll(options);
	return {
		project: { folder: records.project.folder, name: records.project.name },
		langgraphConfig: langgraphConfigOf(records, options.startPort),
		servers,
		notAttached: notAttachedOf(records, servers),
	};
}
