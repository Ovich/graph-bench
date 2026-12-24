// F13: a command that starts Python is known at its start, and whether `gbench capture on` put the hook where it runs.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pythonStartOf } from "./python-command";

const folder = mkdtempSync(join(tmpdir(), "gbench-python-command-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A virtual environment's folder as Windows lays it out; its program, never run. */
function writeEnvironment(name: string, isHooked: boolean): string {
	const environment = join(folder, name);
	const sitePackages = join(environment, "Lib", "site-packages");
	mkdirSync(sitePackages, { recursive: true });
	mkdirSync(join(environment, "Scripts"));
	writeFileSync(join(environment, "pyvenv.cfg"), "");
	if (isHooked)
		writeFileSync(join(sitePackages, "graph_bench_capture.pth"), "");
	return environment;
}
const nowhere = { folder, variables: {}, whereIs: () => null };

test("python, python3, py and uv, by name, by path, as .exe or .cmd, start Python; others don't", () => {
	for (const word of [
		"python",
		"python3",
		"python3.12",
		"py",
		"uv",
		"uvx",
		"Python.EXE",
		"C:\\tools\\python.cmd",
		"/usr/bin/python3",
	])
		expect([word, pythonStartOf([word, "app.py"], nowhere)]).toEqual([
			word,
			{ isHooked: false },
		]);
	for (const word of ["node", "npm", "make", "bun", "pytorch-js", "pyright"])
		expect([word, pythonStartOf([word], nowhere)]).toEqual([word, null]);
	expect(pythonStartOf([], nowhere)).toBeNull();
});

test("a virtual environment's own program starts Python, whatever its name", () => {
	const program = join(
		writeEnvironment("bare", false),
		"Scripts",
		"uvicorn.exe",
	);
	expect(
		pythonStartOf(["uvicorn", "app:app"], {
			...nowhere,
			whereIs: () => program,
		}),
	).toEqual({ isHooked: false });
});

test("the hook gbench capture on wrote is seen in the environment the command runs in, uv's and py's included", () => {
	const hooked = writeEnvironment(".venv", true);
	const python = join(hooked, "Scripts", "python.exe");
	expect(
		pythonStartOf(["python"], { ...nowhere, whereIs: () => python }),
	).toEqual({ isHooked: true });
	expect(pythonStartOf(["uv", "run", "app.py"], nowhere)).toEqual({
		isHooked: true,
	});
	expect(
		pythonStartOf(["py"], { ...nowhere, variables: { VIRTUAL_ENV: hooked } }),
	).toEqual({ isHooked: true });
	// a Python of the machine runs outside the folder's environment
	expect(pythonStartOf(["python"], nowhere)).toEqual({ isHooked: false });
});
