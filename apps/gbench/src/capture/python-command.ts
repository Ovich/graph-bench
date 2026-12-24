// Whether the command `gbench record` is given starts Python (F13): NODE_OPTIONS loads the hook in Node alone, so a
// Python app is captured only where `gbench capture on` wrote the hook's `.pth` in the environment it runs in. Read from
// the command's words and the environment's files, no program asked.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { PTH_FILE_NAME } from "./capture-plan";
import {
	environmentInFolder,
	type PythonEnvironment,
} from "./python-environment";

export interface PythonStart {
	/** The environment it runs in loads the hook that `gbench capture on` wrote. */
	isHooked: boolean;
}

/** Where the command runs, narrowed to what tells its Python environment. */
interface CommandPlace {
	folder: string;
	variables: Record<string, string | undefined>;
	/** The program a first word starts, as the shell finds it. */
	whereIs: (word: string) => string | null;
}

const PYTHON_PROGRAM = /^(python[\d.]*|pyw?|uvx?)$/;

const environmentAt = (folder: string | undefined) =>
	folder ? environmentInFolder(folder, "the command") : undefined;

/** The Python a command starts by its first word: one of Python's own programs, or any of a virtual environment's; else null. */
export function pythonStartOf(
	command: readonly string[],
	{ folder, variables, whereIs }: CommandPlace,
): PythonStart | null {
	const [word] = command;
	if (!word) return null;
	const program = whereIs(word) ?? word;
	const name = (word.split(/[\\/]/).at(-1) ?? "")
		.toLowerCase()
		.replace(/\.(exe|cmd|bat)$/, "");
	// `<environment>/bin/<program>`, `Scripts` on Windows
	const own = environmentAt(dirname(dirname(program)));
	if (!own && !PYTHON_PROGRAM.test(name)) return null;
	const environmentOfLauncher: Record<
		string,
		() => PythonEnvironment | undefined
	> = {
		uv: () => environmentAt(join(folder, ".venv")),
		py: () => environmentAt(variables.VIRTUAL_ENV),
	};
	const environment = environmentOfLauncher[name]?.() ?? own;
	return {
		isHooked:
			environment !== undefined &&
			existsSync(join(environment.sitePackages, PTH_FILE_NAME)),
	};
}
