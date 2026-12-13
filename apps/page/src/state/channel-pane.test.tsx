// The model calls behind a subgraph's write: the ones its own task made carry no word, the ones it may share with a
// parallel task say `maybe`; a write with no task of its own gives its node's calls at its step.
import { expect, test } from "bun:test";
import type { CallRow } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { WriteCalls } from "./channel-pane";
import type { StateLinks } from "./step-tasks";

const call = (number: string): CallRow =>
	({ number, seq: Number(number) }) as CallRow;
const links = (held?: { own: CallRow[]; shared: CallRow[] }): StateLinks => ({
	onStep: () => {},
	onOpenNode: () => {},
	onOpenCall: () => {},
	callsOf: () => [call("0009")],
	callsOfTask: () => held,
});

test("a call the hook tied to the task is its own; one that could be a parallel task's says maybe", () => {
	const html = renderToStaticMarkup(
		<WriteCalls
			spot={{ step: 7, node: "research:think", taskId: "t" }}
			links={links({ own: [call("0002")], shared: [call("0003")] })}
		/>,
	);
	expect(html).toContain(">0002<");
	expect(html).toContain(">0003<");
	expect(html.match(/maybe/g)).toHaveLength(1);
	expect(html.indexOf("0002")).toBeLessThan(html.indexOf("maybe"));
});

test("a task with no calls of its own known shows only what it has; a write with no task shows its node's calls", () => {
	const none = renderToStaticMarkup(
		<WriteCalls
			spot={{ step: 7, node: "research:think", taskId: "t" }}
			links={links({ own: [call("0002")], shared: [] })}
		/>,
	);
	expect(none).toContain(">0002<");
	expect(none).not.toContain("maybe");
	const node = renderToStaticMarkup(
		<WriteCalls spot={{ step: 2, node: "plan" }} links={links()} />,
	);
	expect(node).toContain(">0009<");
});
