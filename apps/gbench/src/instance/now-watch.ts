// What the instance alone knows, kept in the records for the page's thread (page-apart#D4): the bench as the poll says it,
// and what the runs under way hold of the budget. The bench is worked out as it starts, at once when a page opens, and,
// while one is, every 2 s at most and only when the records, the servers or the hooks' probes moved: it asks the system's
// processes and listeners, on the thread the agent's commands run on (rule 0f); the first time, it reads them without
// holding it, as the command that started the bench waits there.
import { Capture, type ProcessProbe, type ServerHooks } from "../capture";
import { keepHeldNow } from "../cost";
import { noteProcessFault } from "../lib/process-fault";
import { mainFolderOf } from "../lib/repository";
import type { BenchNow } from "../records";
import { benchFieldsOf } from "./bench-fields";
import type { Checkouts } from "./checkouts";
import { pageCliStatusNow } from "./cli-status";
import { attachedOf, startPortField } from "./menu-servers";

const HELD_EVERY_MS = 1_000;
const BENCH_EVERY_MS = 2_000;

type HooksOf = (serverUrls: string[]) => ServerHooks;

export interface NowWatch {
	/** A page opened: it is told what stands now, never what stood when the last one closed. */
	pageOpened(): void;
	stop(): void;
}

export function startNowWatch(
	checkouts: Checkouts,
	/** How many pages are open. */
	openPages: () => number,
	everyMs = { held: HELD_EVERY_MS, bench: BENCH_EVERY_MS },
	firstProbeSoon: (
		captureFolders: string[],
	) => Promise<ProcessProbe> = Capture.firstProbeSoon,
): NowWatch {
	const { records } = checkouts.page;
	/** The sets of servers the last answer asked the hooks of: asked again, they say whether the probes moved. */
	let hooksAsked: string[][] = [];
	let seen: string | undefined;
	let isStopped = false;
	/** One at a time; one asked for meanwhile is worked out once this one is written. */
	let working: Promise<void> | undefined;
	let isAskedAgain = false;
	let isFirst = true;
	/** A bench that stops leaves its last words standing: with its checkouts gone, it would say their servers' capture off. */
	const isOver = () => isStopped || checkouts.isBenchStopping();

	const markNow = (): string =>
		JSON.stringify([
			records.changeMark(),
			records.project.folder,
			attachedOf(checkouts).map(({ records: its, discovery }) =>
				its.graphs.list().map(({ graphId }) => discovery.assistantOf(graphId)),
			),
			hooksAsked.map((urls) => [...Capture.hooksOfServersOnPoll(urls)]),
		]);

	/** The system's answers for the first reading; none when it failed or was late: asked then as each question comes. */
	const askedFirst = async (): Promise<ProcessProbe | undefined> => {
		const projects = checkouts.contexts().map((each) => each.records.project);
		try {
			const probe = await firstProbeSoon(
				projects.map(({ captureFolder }) => captureFolder),
			);
			// which hooked processes are alive is kept once known: what reads it next asks the system nothing
			for (const { captureFolder, folder } of projects)
				Capture.hookedAppFolders(captureFolder, mainFolderOf(folder), probe);
			return probe;
		} catch {
			return undefined;
		}
	};

	const write = async (): Promise<void> => {
		// until then a server's state is the last instance's
		await checkouts.checked();
		const port = await startPortField(checkouts);
		const probe = isFirst ? await askedFirst() : undefined;
		isFirst = false;
		if (isOver()) return;
		const asked: string[][] = [];
		const hooksOf: HooksOf = (urls) => {
			asked.push(urls);
			return Capture.hooksOfServersOnPoll(
				urls,
				probe && { probe, probeSoon: async () => probe },
			);
		};
		// first: the rows of a server gone go as its status is worked out, and what is listed is read after
		const status = pageCliStatusNow(checkouts, hooksOf);
		const bench: BenchNow = {
			...benchFieldsOf({
				records,
				attached: attachedOf(checkouts),
				hooksOf,
				...port,
			}),
			status,
			folder: records.project.folder,
		};
		records.now.keepBench(bench);
		hooksAsked = asked;
		seen = markNow();
	};
	const keepBench = (): void => {
		if (working) {
			isAskedAgain = true;
			return;
		}
		working = write()
			.catch((error) => {
				if (!isStopped) noteProcessFault("the bench's state", error);
			})
			.finally(() => {
				working = undefined;
				if (!isAskedAgain || isStopped) return;
				isAskedAgain = false;
				keepBench();
			});
	};

	const bench = setInterval(() => {
		if (openPages() > 0 && !working && !isOver() && markNow() !== seen)
			keepBench();
	}, everyMs.bench);
	const eachSecond = setInterval(() => {
		keepHeldNow(records);
		// T151b: what the bench did on its own, the Activity's for good; a page's read writes no row
		records.activity.addSaidOnce();
	}, everyMs.held);
	keepBench();
	return {
		pageOpened: keepBench,
		stop: () => {
			isStopped = true;
			clearInterval(bench);
			clearInterval(eachSecond);
		},
	};
}
