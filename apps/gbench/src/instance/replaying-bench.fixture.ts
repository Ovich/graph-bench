// A bench in a process of its own, a line of the made-up shop's experiment at work, its replays sent and held:
// `bun replaying-bench.fixture.ts <port>` says its project's folder as JSON once they are out, then does a line of its
// input at a time, and says what came of it: `end`, `throw` or `exit` its page's thread, `busy <ms>` the machinery itself,
// `let in` its replays, answered once the line has ended.
import { judgeVerbOf } from "../experiment/judge-verb";
import { answerJudgeFile, shopWith } from "../experiment/shop.fixture";
import { actingPageThreads } from "./page-thread-acts.fixture";
import { serveBench } from "./served-bench.fixture";

const pageThreads = actingPageThreads();
const shop = shopWith({ conversations: 12, clockFrom: Date.now() });
await shop.judged(shop.start());

const letIn = Promise.withResolvers<void>();
const areOut = Promise.withResolvers<void>();
const { sender } = shop.ways;
shop.ways.sender = (...asked) => {
	const through = (sender as NonNullable<typeof sender>)(...asked);
	return {
		...through,
		replay: async (...replay) => {
			areOut.resolve();
			await letIn.promise;
			return through.replay(...replay);
		},
	};
};
await serveBench({
	folder: shop.folder,
	pagePort: Number(process.argv[2]),
	secret: "none",
	verbContext: shop.context,
	onStopAsked: () => process.exit(0),
});
const line = shop.tryIt(shop.worktree("sooner", "Monday it comes, thank you"));
await areOut.promise;
console.log(JSON.stringify({ folder: shop.folder }));

/** The version's judges, asked until the line has all it needs. */
async function judged(): Promise<void> {
	const judge = judgeVerbOf({ answerMs: 5_000, startMs: 1_000 });
	for (;;) {
		const { data, exit } = await judge(shop.context);
		const { files } = (data ?? {}) as { files?: string[] };
		for (const file of files ?? []) answerJudgeFile(file);
		if (!files && exit === 0) return;
	}
}

const ACTS: Record<string, (ms: number) => unknown> = {
	end: () => pageThreads.end(),
	throw: () => pageThreads.act({ throw: "a fault of the page's" }),
	exit: () => pageThreads.act({ exit: 3 }),
	// told before it is: nothing is said while it is busy
	busy: (ms) => void setTimeout(() => Bun.sleepSync(ms)),
	let: async () => {
		letIn.resolve();
		const [{ exit }] = await Promise.all([line, judged()]);
		return `exit ${exit}`;
	},
};
for await (const told of console) {
	const [act = "", ms] = told.split(" ");
	console.log((await ACTS[act]?.(Number(ms))) ?? "told");
}
