// The CLI's own status (T126): the lines bare `gbench` prints of the recording, the store capture, each server and an
// app project, from the functions that print them. `/api/state` serves them as `status`; the page shows them as they are.
import type { CliStatus } from "@graph-bench/contracts";
import { Capture, type ServerHooks } from "../capture";
import {
	appProjectLine,
	Discovery,
	type ServerView,
	serverStatusOf,
} from "../discovery";
import { invokedText } from "../lib/invoked-text";
import { Project } from "../project";
import { Recording } from "../recording";
import type { Checkouts } from "./checkouts";
import type { InstanceContext } from "./verb-routes";

/** The status as bare `gbench` says it now, for these servers as the watch last saw them. */
export function cliStatusOf(
	context: InstanceContext,
	servers: ServerView[],
	hooksOf: (serverUrls: string[]) => ServerHooks = Capture.hooksOfServers,
): CliStatus {
	const hooked = hooksOf(servers.map((server) => server.url));
	const { words, isHooked } = serverStatusOf(context, servers, hooked);
	// the brief says it only while nothing is attached: a server attached by URL answers for the project
	const appProject = servers.length ? undefined : appProjectLine(context);
	return {
		recording: Recording.statusLine(context.records),
		storeCapture: storeCaptureStatusOf(context, isHooked),
		servers: words,
		...(appProject ? { appProject } : {}),
	};
}

/**
 * The store capture line bare `gbench`'s header and the page's status say (T126): on where a server here loads the hook,
 * with the gap of the project's Python graphs as doctor says it (V3-6).
 */
export function storeCaptureStatusOf(
	context: Pick<InstanceContext, "folder" | "records">,
	isHooked: boolean,
): string {
	const config = Project.find(context.folder, {
		served: context.records.graphs.list().map((graph) => graph.graphId),
	});
	return Capture.withPythonStoreGap(
		Capture.storeCaptureHereOf(isHooked, context.records.project.captureFolder),
		context.folder,
		config,
	);
}

/** How long the poll reuses the status: its process probe and hook settings are not read at every poll. */
const POLL_REUSE_MS = 2_000;

const lastOf = new WeakMap<
	object,
	{ at: number; mark: string; status: CliStatus }
>();

/**
 * The poll's status: read again at most every two seconds per project, and at once when the records changed (round 2:
 * the switch and its line never disagree for a poll).
 */
export function polledCliStatusOf(
	context: InstanceContext,
	servers: () => ServerView[],
	now = Date.now(),
): CliStatus {
	const last = lastOf.get(context.records);
	const mark = context.records.changeMark();
	if (last && last.mark === mark && now - last.at < POLL_REUSE_MS)
		return last.status;
	// P-1: the records change at every call of a run, so the probe is reused by its own reading too
	const status = cliStatusOf(context, servers(), Capture.hooksOfServersOnPoll);
	lastOf.set(context.records, { at: now, mark, status });
	return status;
}

/**
 * The status `/api/state` serves (V2-3): each checkout's own, as its watch and the brief read it, never the page
 * context's records (no watch, so no assistants: every server's capture off). The checkout used last says the recording
 * and store capture; every checkout's servers are said.
 */
export function pageCliStatusOf(checkouts: Checkouts): CliStatus {
	return invokedStatusOf(
		pageStatusOf(checkouts, (context) =>
			polledCliStatusOf(context, () => serverViewsOf(context)),
		),
	);
}

/** The same, worked out now: no poll's reading of the last two seconds answers for it. */
export const pageCliStatusNow = (
	checkouts: Checkouts,
	hooksOf: (serverUrls: string[]) => ServerHooks,
): CliStatus =>
	invokedStatusOf(
		pageStatusOf(checkouts, (context) =>
			cliStatusOf(context, serverViewsOf(context), hooksOf),
		),
	);

const serverViewsOf = (context: InstanceContext): ServerView[] =>
	Discovery.open(context.records, context).view();

/**
 * V3-18: a status with its command lines (an older hook's restart, recording's switch) in the form the bench was invoked
 * with, as bare `gbench` and doctor print them: the instance runs with its starter's environment.
 */
export function invokedStatusOf(
	status: CliStatus,
	command?: string,
): CliStatus {
	const invoked = (line: string) => invokedText(line, command);
	return {
		recording: invoked(status.recording),
		storeCapture: invoked(status.storeCapture),
		servers: Object.fromEntries(
			Object.entries(status.servers).map(([url, words]) => [
				url,
				{
					...words,
					...(words.capture ? { capture: invoked(words.capture) } : {}),
					...(words.notServed ? { notServed: invoked(words.notServed) } : {}),
				},
			]),
		),
		...(status.appProject ? { appProject: invoked(status.appProject) } : {}),
	};
}

function pageStatusOf(
	checkouts: Checkouts,
	statusOf: (context: InstanceContext) => CliStatus,
): CliStatus {
	const [used, ...others] = checkouts.contexts().map(statusOf);
	const status = used as CliStatus;
	return {
		...status,
		servers: Object.assign(
			{},
			...others.map(({ servers }) => servers),
			status.servers,
		),
	};
}
