// A server's change in Activity says what bare gbench says of it then, never words of its own (T126 round 2).
import { expect, test } from "bun:test";
import { changeText } from "./attached-servers";
import { stateWords } from "./status-words";

const url = "http://localhost:2024";
const view = (reachability: object) =>
	({ url, language: "js", reachability, graphs: [], alsoServes: [] }) as never;

test("round 2: a server that stops answering is said in Activity as the brief says it, never 'restarting…'", () => {
	const up = { kind: "up" } as never;
	const reloading = { kind: "reloading" } as never;
	const gone = { kind: "cant-reach" } as never;
	expect(changeText(url, up, reloading)).toBe(
		`${url} ${stateWords(view(reloading))}`,
	);
	expect(changeText(url, up, reloading)).not.toContain("restarting");
	expect(changeText(url, reloading, gone)).toStartWith(stateWords(view(gone)));
});
