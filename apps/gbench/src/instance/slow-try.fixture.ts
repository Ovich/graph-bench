// The made-up shop's experiment served on its page, its next version tried as slowly as a real one: a replay, then an
// answer, every so many milliseconds. `bun slow-try.fixture.ts <port> <ms> [mixed] [labels]` says `ready` once the original
// is judged, tries the version when told a line, lets its replays in from the next line on, and says `done`; then tries a
// second version whose judges never answer, says `second` (W-15, W-16: a version still judging beside one judged); `mixed`:
// some cases are won, some lost, some even; `labels`: then, told a line, 30 pairs offered to label, as a real project's
// draw, says `labelled` (D2-1); `more`: once done and told a line, the first version is tried on four more
// cases, says `more done`; `rubric`: once done and told a line, one criterion of its file is another and one is new, the
// first version judged again on them, says `rubric done`. For the page's own specs, which watch what moves.
import { readFileSync, writeFileSync } from "node:fs";
import { judgeVerbOf } from "../experiment/judge-verb";
import { answerJudgeFile, FILE, shopWith } from "../experiment/shop.fixture";
import { serveBench } from "./served-bench.fixture";

const [port, pace] = process.argv.slice(2, 4).map(Number) as [number, number];
const flags = process.argv.slice(4);
const isMixed = flags.includes("mixed");
// its records timed from now, as a live line's are: a stage's time is told from them (stage-pace.ts)
const shop = shopWith({ conversations: 12, clockFrom: Date.now() });
// its criteria named as long as a real project's: the page's specs read whether their names fit
const file = FILE.replace("says when:", "clear-to-trade-recruiter:")
	.replace("kind:", "recruiter-would-rather-receive:")
	.replace(
		"    length:",
		"    claims-shown-not-asserted: Which reply shows its facts rather than asserting them?\n    length:",
	);
shop.write(file);
await shop.judged(shop.start());
// all run: at rest, the page says the round that ended
if (flags.includes("more")) shop.context.records.recordings.stop();

const { sender } = shop.ways;
const held = Promise.withResolvers<void>();
shop.ways.sender = (...asked) => {
	const at = (sender as NonNullable<typeof sender>)(...asked);
	return {
		...at,
		replay: async (...replay) => {
			await held.promise;
			// sent several at once, they come in one by one
			await Bun.sleep(pace * (2 + Math.random() * 4));
			return at.replay(...replay);
		},
	};
};

/** What the judges pick by a case's place in its file, whichever way round it is shown: the new version, the original, neither. */
function answerMixed(file: string) {
	const text = readFileSync(file, "utf8");
	const isSecond = text.includes("criterion: recruiter-would-rather-receive");
	const lines = text
		.split(/^## case /m)
		.slice(1)
		.flatMap((shown, at) => {
			const turn = (at + Number(isSecond)) % 3;
			return [...shown.matchAll(/^(p-\w{8})\n {2}output A:\n {4}(.*)$/gm)].map(
				([, pair, first = ""]) => {
					const isNewFirst = first.includes("Monday it comes");
					const pick =
						turn === 2 ? "tie" : isNewFirst === (turn === 0) ? "A" : "B";
					return JSON.stringify({
						pair,
						read: "whole",
						why: "by its case",
						pick,
					});
				},
			);
		});
	writeFileSync(file.replace(/\.txt$/, ".jsonl"), lines.join("\n"));
}

/** Every file's answers at once, a line at a time in turn, as judges that work side by side write them. */
async function answerSlowly(files: readonly string[]) {
	const written = files.map((file) => {
		(isMixed ? answerMixed : answerJudgeFile)(file);
		const answers = file.replace(/\.txt$/, ".jsonl");
		const lines = readFileSync(answers, "utf8").split("\n");
		writeFileSync(answers, "");
		return { answers, lines };
	});
	const most = Math.max(...written.map(({ lines }) => lines.length));
	for (let at = 1; at <= most; at++)
		for (const { answers, lines } of written) {
			if (at > lines.length) continue;
			writeFileSync(answers, lines.slice(0, at).join("\n"));
			await Bun.sleep(pace);
		}
}

async function judging() {
	const judge = judgeVerbOf({ answerMs: 5_000, startMs: 1_000 });
	for (;;) {
		const { data, exit } = await judge(shop.context);
		const { files } = (data ?? {}) as { files?: string[] };
		if (files) await answerSlowly(files);
		else if (exit === 0) return;
	}
}

/** A draw of 30 pairs, none labelled yet: the page's head says `30 pairs to label` (D2-1). */
function offerThirtyPairs() {
	const { records } = shop;
	const [experiment] = records.experiments.list();
	if (!experiment) return;
	const criterion = "length";
	records.calibrations.add(experiment.n, {
		criteria: [criterion],
		words: { [criterion]: criterion },
		pairs: Array.from({ length: 30 }, (_, at) => ({
			id: `label-${at}`,
			comparison: 1,
			pair: `p-label${at}`,
			case: `r${at}`,
			samples: { a: `a${at}`, b: `b${at}` },
			first: "a" as const,
			half: "random" as const,
			outputs: { [criterion]: ["A", "B"] as [string, string] },
			grader: { [criterion]: { label: "tie" as const } },
			labels: {},
		})),
	});
}

await serveBench({
	folder: shop.folder,
	pagePort: port,
	secret: "none",
	verbContext: shop.context,
	onStopAsked: () => process.exit(0),
});
console.log("ready");

const told = console[Symbol.asyncIterator]();
await told.next();
const line = shop.tryIt(shop.worktree("sooner", "Monday it comes, thank you"));
const both = Promise.all([line, judging()]);
await told.next();
held.resolve();
await both;
console.log("done");

// four cases more on the same version, two left (runs-cases-waves#D33)
if (flags.includes("more")) {
	await told.next();
	await Promise.all([shop.tryIt("v1", { cases: "10" }), judging()]);
	console.log("more done");
}

// the same replays, judged again on a rubric changed since
if (flags.includes("rubric")) {
	await told.next();
	shop.write(
		file.replace(
			"    claims-shown-not-asserted: Which reply shows its facts rather than asserting them?\n",
			"    first-look-convinces: Which reply convinces at first look?\n    ready-to-send: Which reply could go out as it is?\n",
		),
	);
	await Promise.all([shop.tryIt("v1"), judging()]);
	console.log("rubric done");
}

// a second version on the first, its judges asked and never answering: still judging beside the one judged
await told.next();
void shop.tryIt(
	shop.worktree("warmer", "Monday it comes, warm thanks", "sooner"),
);
console.log("second");

// D2-1: the pairs to label, offered while one version is judged and one judges
if (flags.includes("labels")) {
	await told.next();
	offerThirtyPairs();
	console.log("labelled");
}
