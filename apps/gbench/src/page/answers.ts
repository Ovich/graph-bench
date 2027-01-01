// What each of the page's routes files is given to answer with (page-apart, 3d): the records as they stand, and as an
// experiment or a replay sees them. Nothing here writes: the records are a reader's.
import { replayIdOf } from "@graph-bench/contracts";
import {
	forExperiment,
	type RecordsReader,
	versionNumbersOf,
} from "../records/reader";
import { RunReading } from "../runs/reading";

type Answer = Response | Promise<Response>;

/** SQLite's own word that another connection holds the file, once the reader's wait is over (`RECORDS_BUSY_TIMEOUT_MS`). */
export const isLocked = (error: unknown): boolean =>
	String((error as { code?: unknown } | null)?.code).startsWith("SQLITE_BUSY");

const locked = () =>
	new Response("the records are held by another program: asked again, soon", {
		status: 503,
		headers: { "retry-after": "1" },
	});

export function answersFrom(records: RecordsReader) {
	/** The project's files are read where its bench last worked, as the machinery keeps it; its name is that checkout's. */
	const followCheckout = () => {
		const bench = records.now.bench();
		if (!bench) return;
		records.project.folder = bench.folder;
		records.project.name = bench.project.name;
	};

	/** A route of the page's: never cut while it is at work (every run ever, first read, takes longer than a server waits),
	 * 503 while the records are locked. */
	const forPage =
		<R extends Request>(answer: (request: R) => Answer) =>
		async (request: R, server: Bun.Server<undefined>): Promise<Response> => {
			server.timeout(request, 0);
			try {
				followCheckout();
				return await answer(request);
			} catch (error) {
				if (isLocked(error)) return locked();
				throw error;
			}
		};

	/** What the page reads of experiment `n`, its versions read and written in its own numbering (T16). */
	const ownNumbers = async (
		n: string | number | undefined,
		answer: (
			kept: (typed: string | undefined) => string,
			/** As that experiment sees them, several being open. */
			records: RecordsReader,
		) => Answer,
	): Promise<Response> => {
		const experiment = records.experiments.get(Number(n));
		const its = forExperiment(records, experiment);
		const numbers = versionNumbersOf(its, experiment);
		const response = await answer((typed) => numbers.kept(typed ?? ""), its);
		if (!response.ok) return response;
		return new Response(numbers.shown(await response.text()), {
			status: response.status,
			headers: response.headers,
		});
	};

	/** What `run` names: a run of the project, or a replay, its version in its experiment's own numbering (`replayNameOf`). */
	const withRun = (
		run: string | undefined,
		answer: (records: RecordsReader, run?: string) => Answer,
	): Answer => {
		const id = replayIdOf(run ?? "");
		if (!id) return answer(records, run);
		const [address = "", caseName, version = "", place] = id.split("/");
		const experiment = records.experiments.get(
			Number(address.replace("exp:", "")),
		);
		const seen = forExperiment(records, experiment);
		const kept = versionNumbersOf(seen, experiment).kept(version);
		// named as asked: what it holds is its own words, no version's name in them written over
		const its = RunReading.withReplay(
			seen,
			[address, caseName, kept, place].join("/"),
			run,
		);
		return its
			? answer(its.records, its.run.name)
			: new Response(`no replay ${id}`, { status: 404 });
	};

	/** A run's own answer, or a replay's: the route's `:run`. */
	const ofRun = (
		answer: (
			records: RecordsReader,
			params: Record<string, string>,
			url: URL,
		) => Answer,
	) =>
		forPage(({ params, url }: Bun.BunRequest<string>) =>
			withRun(params.run, (records, run = "") =>
				answer(records, { ...params, run }, new URL(url)),
			),
		);

	return { records, forPage, ownNumbers, withRun, ofRun };
}

/** What a routes file is given: `export const labRoutes = ({ records, forPage }: PageAnswers) => ({ … })`. */
export type PageAnswers = ReturnType<typeof answersFrom>;
