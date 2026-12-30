// The foot's line: the newest act and where it leads; the agent at one thing, act after act, is one line that counts them.
import { expect, test } from "bun:test";
import type { ActivityRow } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityPanel } from "./activity-panel";

const footOf = (rows: ActivityRow[]) =>
	renderToStaticMarkup(
		<ActivityPanel
			rows={rows}
			newSeen={{}}
			onGo={() => {}}
			onGoNewest={() => {}}
			liveSeq={0}
			beat={0}
			stopped={false}
			address={null}
		/>,
	).replace(/<[^>]+>/g, (tag) => (tag.startsWith("<button") ? "[" : ""));

const made = (seq: number): ActivityRow => ({
	seq,
	at: "2026-12-14T10:00:00Z",
	kind: "verb",
	act: true,
	lab: `judge_${seq}`,
	command: `gbench lab --from-request j${seq}.json --as judge_${seq}`,
	text: `lab judge_${seq} from j${seq}.json`,
});
const sent = (seq: number): ActivityRow => ({
	...made(seq),
	command: `gbench resend judge_${seq} --n 1`,
	text: `v:judge_${seq}, round 1, 1 try`,
});

test("labs made one after another are one line, the last one's, counted; then the sends are another", () => {
	const labs = Array.from({ length: 30 }, (_, at) => made(at + 1));
	expect(footOf([{ ...made(0), kind: "event" }, ...labs])).toContain(
		"[×30 lab judge_30 from j30.json",
	);
	expect(footOf([...labs, sent(31)])).toContain("[v:judge_31, round 1");
	expect(footOf([...labs, sent(31), sent(32)])).toContain(
		"[×2 v:judge_32, round 1",
	);
});

test("a count that begins with the oldest row kept may be more", () => {
	expect(footOf([made(1), made(2)])).toContain("×2+ lab judge_2");
});

test("a run's line leads to the run; a row that names no place leads nowhere", () => {
	const run = { ...made(1), lab: undefined };
	expect(
		footOf([{ ...run, graphId: "agent_js", run: "r1", text: "r1 success" }]),
	).toContain("[r1 success");
	expect(footOf([{ ...run, text: "recording on" }])).not.toContain(
		"[recording on",
	);
});

test("D2-11: the foot's newest act is a description: one line, a long one may end in an ellipsis, read whole in the list", () => {
	const html = (rows: ActivityRow[]) =>
		renderToStaticMarkup(
			<ActivityPanel
				rows={rows}
				newSeen={{}}
				onGo={() => {}}
				onGoNewest={() => {}}
				liveSeq={0}
				beat={0}
				stopped={false}
				address={null}
			/>,
		);
	const long =
		"compare:1 · exp:1 · original vs v1 · 24 pairs · 6 cases from 6 threads";
	for (const row of [
		{ ...made(1), lab: undefined, graphId: "agent_js", run: "r1", text: long },
		{ ...made(1), lab: undefined, text: long },
	])
		expect(html([row])).toMatch(/class="lastcmd"[^>]*data-long=""/);
});
