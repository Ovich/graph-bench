// Three people played by a script that sends each turn the moment the last one answered (runs-cases-waves#D3): every run
// the server made is kept, each once, whichever thread is busy when the bench looks. Each example, stand-in model, $0.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { Glob } from "bun";
import { RunStream, Runs, Threads } from "../../packages/langgraph";
import {
	capSet,
	gbenchSession,
	servedExamples,
	skipReasonOf,
} from "../calls-flow/gbench-session";

const PEOPLE = ["Ana", "Ben", "Cleo"];
const TURNS = 4;

/** The server's ids of the runs a bench home's records hold. */
function keptRunIds(benchHome: string): string[] {
	return [
		...new Glob("**/records.sqlite").scanSync({
			cwd: benchHome,
			absolute: true,
			dot: true,
		}),
	].flatMap((file) => {
		const records = new Database(file, { readonly: true });
		try {
			return records
				.query<{ run_id: string }, []>("SELECT run_id FROM runs")
				.all()
				.map((row) => row.run_id);
		} finally {
			records.close();
		}
	});
}

for (const example of servedExamples) {
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `${example.lang}: skipped, ${skipped}`
			: `${example.lang}: turns sent at once by three people are all kept`,
		async () => {
			const server = { url: example.url as string, headers: {} };
			const graph = `agent_${example.lang}`;
			const { benchHome, gbench, stop } = gbenchSession();
			try {
				await gbench("attach", server.url);
				await capSet({ gbench }, 1);
				expect((await gbench("record", "on")).code).toBe(0);
				const made = await Promise.all(
					PEOPLE.map(async (person) => {
						const { thread_id: threadId } = await Threads.create(server);
						for (let turn = 1; turn <= TURNS; turn++)
							for await (const _ of RunStream.start(server, threadId, {
								assistantId: graph,
								input: {
									messages: [
										{ role: "user", content: `${person}, turn ${turn}` },
									],
								},
								streamMode: ["values"],
								streamSubgraphs: false,
								streamResumable: false,
							}));
						return (await Runs.list(server, threadId)).map((run) => run.run_id);
					}),
				);
				expect(made.map((runs) => runs.length)).toEqual(
					PEOPLE.map(() => TURNS),
				);
				const wanted = made.flat().sort();
				const until = Date.now() + 15_000;
				while (
					keptRunIds(benchHome).length < wanted.length &&
					Date.now() < until
				)
					await Bun.sleep(500);
				expect(keptRunIds(benchHome).sort()).toEqual(wanted);
			} finally {
				await stop();
			}
		},
		120_000,
	);
}
