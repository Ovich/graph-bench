// The recorder's errors in the menu: there while there are some.
import { expect, test } from "bun:test";
import type { RecordingSwitch } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { RecorderErrors } from "./recorder-errors";

const now = {
	count: 3,
	first: "store put, before in intake_js: Error: no get",
	last: "output kept in intake_js: TypeError: x",
};
const earlier = { count: 910, last: "Error: x", before: "0.3.0-ab12" };

test("no error, nothing is said", () => {
	expect(renderToStaticMarkup(<RecorderErrors recording={{}} />)).toBe("");
});

test("T101, L-d: the errors are counted, what they say is under them", () => {
	const html = renderToStaticMarkup(
		<RecorderErrors recording={{ hookErrors: now }} />,
	);
	expect(html).toContain("3 recording errors");
	expect(html).toContain(now.last);
});

test("an older recorder's errors are not said in the menu", () => {
	expect(
		renderToStaticMarkup(
			<RecorderErrors
				recording={{ hookErrorsEarlier: earlier } as RecordingSwitch}
			/>,
		),
	).toBe("");
});
