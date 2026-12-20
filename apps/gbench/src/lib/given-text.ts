// The input or value text a verb is given from a file or stdin (see-graph#D15, #D40 (9)): read by the CLI, unparsed.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const UTF8_BOM = "\uFEFF";

/** A file or stdin that begins with a UTF-8 byte order mark (Windows PowerShell 5.1 writes one) reads without it. */
function withoutByteOrderMark(text: string): string {
	return text.startsWith(UTF8_BOM) ? text.slice(UTF8_BOM.length) : text;
}

export class UnreadableGivenFile extends Error {}

/** The files these paths name, a folder by its `.json` files in order; undefined when one is no path here. */
export function filesNamed(paths: string[]): string[] | undefined {
	if (!paths.every((path) => existsSync(path))) return undefined;
	return paths.flatMap((path) =>
		statSync(path).isDirectory()
			? readdirSync(path)
					.filter((name) => name.endsWith(".json"))
					.sort()
					.map((name) => join(path, name))
			: [path],
	);
}

/** `-` reads stdin; anything else is a path. */
export async function readGivenText(source: string): Promise<string> {
	if (source === "-") return withoutByteOrderMark(await Bun.stdin.text());
	try {
		return withoutByteOrderMark(readFileSync(source, "utf8"));
	} catch {
		throw new UnreadableGivenFile(`cannot read ${resolve(source)}`);
	}
}
