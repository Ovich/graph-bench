// capture-hook#D31: the order the Python environment is looked for in, and that a system Python is never one.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findPythonEnvironment } from "./python-environment";
import {
	environmentInFolder,
	type PythonEnvironment,
} from "./reading/named-hook";

const scratch = () => mkdtempSync(join(tmpdir(), "gbench-pyenv-"));

/** A virtual environment as `python -m venv` lays it out on this machine's kind of OS. */
function makeVenv(folder: string): string {
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, "pyvenv.cfg"), "home = /usr/bin\n");
	const sitePackages =
		process.platform === "win32"
			? join(folder, "Lib", "site-packages")
			: join(folder, "lib", "python3.13", "site-packages");
	mkdirSync(sitePackages, { recursive: true });
	if (process.platform === "win32") mkdirSync(join(folder, "Scripts"));
	return sitePackages;
}

const fromUv =
	(environment: PythonEnvironment | undefined) => (): typeof environment =>
		environment;

test("uv's answer comes first, then .venv, then venv", () => {
	const project = scratch();
	const dotVenv = makeVenv(join(project, ".venv"));
	const plainVenv = makeVenv(join(project, "venv"));
	const viaUv: PythonEnvironment = {
		sitePackages: "/uv/site-packages",
		python: "/uv/python",
		foundBy: "uv run python",
	};
	const find = (uv: PythonEnvironment | undefined) =>
		findPythonEnvironment(project, { fromUv: fromUv(uv), variables: {} });
	expect(find(viaUv)?.sitePackages).toBe("/uv/site-packages");
	expect(find(undefined)).toMatchObject({
		sitePackages: dotVenv,
		foundBy: ".venv",
	});
	const onlyVenv = scratch();
	expect(
		findPythonEnvironment(onlyVenv, {
			fromUv: fromUv(undefined),
			variables: {},
		}),
	).toBeUndefined();
	makeVenv(join(onlyVenv, "venv"));
	expect(
		findPythonEnvironment(onlyVenv, {
			fromUv: fromUv(undefined),
			variables: {},
		}),
	).toMatchObject({ foundBy: "venv" });
	expect(plainVenv).toContain("venv");
});

test("VIRTUAL_ENV is the last resort, and nothing found is undefined", () => {
	const project = scratch();
	const envFolder = join(scratch(), "elsewhere");
	const sitePackages = makeVenv(envFolder);
	expect(
		findPythonEnvironment(project, {
			fromUv: fromUv(undefined),
			variables: { VIRTUAL_ENV: envFolder },
		}),
	).toMatchObject({ sitePackages, foundBy: "VIRTUAL_ENV" });
	expect(
		findPythonEnvironment(project, {
			fromUv: fromUv(undefined),
			variables: {},
		}),
	).toBeUndefined();
});

test("a folder that is no virtual environment (no pyvenv.cfg) is not one", () => {
	const folder = scratch();
	mkdirSync(join(folder, "Lib", "site-packages"), { recursive: true });
	expect(environmentInFolder(folder, "x")).toBeUndefined();
});
