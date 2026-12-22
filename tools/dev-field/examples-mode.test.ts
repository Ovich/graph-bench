import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../../apps/gbench/src/lib/git";
import { exampleVenvAfterCaptureOn } from "./examples-mode";

const venvOf = (checkout: string) =>
	join(checkout, "examples", "py-graph", ".venv");

test("V3-2: a worktree's example server runs in the venv `capture on` made and hooked there, not the main checkout's", () => {
	const scratch = mkdtempSync(join(tmpdir(), "dev-field-venv-"));
	try {
		const main = join(scratch, "main");
		const worktree = join(scratch, "worktree");
		mkdirSync(venvOf(main), { recursive: true });
		writeFileSync(join(main, "README.md"), "x");
		for (const args of [
			["init", "-q"],
			["add", "README.md"],
			["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"],
			["worktree", "add", "-q", worktree],
		])
			expect(git(main, ...args).isDone).toBe(true);

		// `capture on`'s `uv run python` makes the worktree's venv and writes the hook's .pth into it
		const { venv, captureAnswer } = exampleVenvAfterCaptureOn(
			worktree,
			() => {
				mkdirSync(venvOf(worktree), { recursive: true });
				return "capture on";
			},
		);

		expect(captureAnswer).toBe("capture on");
		expect(venv).toBe(venvOf(worktree));
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
});
