import { expect, test } from "bun:test";
import { jsonFaultLine } from "./json-fault-line";

test("the line JSON text goes wrong on: a bare key, a missing comma, text cut short, text after the value", () => {
	expect(jsonFaultLine('{\n  "a": 1,\n  b: 2\n}')).toBe(3);
	expect(jsonFaultLine('{\n  "a": [1, 2]\n  "b": 2\n}')).toBe(3);
	expect(jsonFaultLine('{\n  "a": {\n    "b": tru\n  }\n}')).toBe(3);
	expect(jsonFaultLine('{"a": 1}\n\n}')).toBe(3);
	expect(jsonFaultLine('{\n  "a": "x\\"y",\n')).toBe(3);
});
