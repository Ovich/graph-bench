import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LabNote } from "./lab-note";

const NOTE =
	"assembled from the stream: format, tools, params not recorded (marked missing in their files)";

test("a lab from a call the hook did not see says it is rebuilt, in the served words", () => {
	for (const capture of ["stream", "state"] as const) {
		const html = renderToStaticMarkup(
			<LabNote lab={{ note: NOTE, capture }} />,
		);
		expect(html).toContain('data-component="lab-rebuilt"');
		expect(html).toContain(NOTE);
	}
});

test("a lab from an exact call, or a variant, carries no rebuilt notice", () => {
	for (const capture of ["exact", undefined] as const) {
		const html = renderToStaticMarkup(
			<LabNote lab={{ note: "approximate: x", capture }} />,
		);
		expect(html).not.toContain("lab-rebuilt");
		expect(html).toContain('data-testid="lab-approximate"');
	}
	expect(renderToStaticMarkup(<LabNote lab={{ capture: "stream" }} />)).toBe(
		"",
	);
});

test("a rebuilt lab's note shows the served tail that points to an exact lab, whole (field-019#D4, US4)", () => {
	const tail = "gbench capture on and run again for an exact lab";
	const html = renderToStaticMarkup(
		<LabNote lab={{ note: `${NOTE} · ${tail}`, capture: "stream" }} />,
	);
	expect(html).toContain('data-testid="lab-rebuilt"');
	expect(html).toContain(tail);
});
