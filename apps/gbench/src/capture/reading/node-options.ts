// The `NODE_OPTIONS` value as capture-hook#D32 handles it: our `--import` flag appended to what is there, or taken
// out again, the rest of the value left byte for byte as it was; an env file's loaders found from its folder (T44).

import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";

interface Word {
	start: number;
	end: number;
	text: string;
}

/** The words of a `NODE_OPTIONS` value, a double-quoted stretch counting as part of its word (as Node reads it). */
function wordsOf(value: string): Word[] {
	const words: Word[] = [];
	let at = 0;
	while (at < value.length) {
		if (/\s/.test(value[at] ?? "")) {
			at++;
			continue;
		}
		const start = at;
		let quoted = false;
		while (at < value.length && (quoted || !/\s/.test(value[at] ?? ""))) {
			if (value[at] === '"') quoted = !quoted;
			at++;
		}
		words.push({ start, end: at, text: value.slice(start, at) });
	}
	return words;
}

const withoutQuotes = (text: string): string => text.replaceAll('"', "");

/** The hook's own file wherever it was pinned: `…/capture/<version>/node/capture.mjs`, as a path or a file URL. */
const OUR_HOOK_FILE = /\/capture\/[^/]+\/node\/capture\.mjs$/;

/** Where our flag sits in the value: from its `--import` word to the end of the file it names; the other forms are not ours. */
function ourFlagRange(
	value: string,
): { start: number; end: number } | undefined {
	const words = wordsOf(value);
	for (const [index, word] of words.entries()) {
		const inline = word.text.match(/^--import=(.*)$/s);
		if (inline && OUR_HOOK_FILE.test(withoutQuotes(inline[1] ?? ""))) {
			return { start: word.start, end: word.end };
		}
		const next = words[index + 1];
		if (
			word.text === "--import" &&
			next &&
			OUR_HOOK_FILE.test(withoutQuotes(next.text))
		) {
			return { start: word.start, end: next.end };
		}
	}
	return undefined;
}

/** `--import "file:///…/capture.mjs"`: quoted so a path with spaces stays one word (D22). */
export function importFlagFor(hookFileUrl: string): string {
	return `--import "${hookFileUrl}"`;
}

/** The value with our flag in it: appended after what is there, or put in place of an older one of ours. */
function withOurFlag(value: string, flag: string): string {
	const range = ourFlagRange(value);
	if (range) return value.slice(0, range.start) + flag + value.slice(range.end);
	return value === "" ? flag : `${value} ${flag}`;
}

/** The value as it was before our flag: its one joining space goes with it, nothing else. */
export function withoutOurFlag(value: string): string {
	const range = ourFlagRange(value);
	if (!range) return value;
	const spaceBefore = range.start > 0 && value[range.start - 1] === " ";
	const spaceAfter = !spaceBefore && value[range.end] === " ";
	return (
		value.slice(0, spaceBefore ? range.start - 1 : range.start) +
		value.slice(spaceAfter ? range.end + 1 : range.end)
	);
}

export const hasOurFlag = (value: string): boolean =>
	ourFlagRange(value) !== undefined;

/** The hook file our flag in the value imports, as written (a path or a file URL); undefined without our flag. */
export function ourHookFileIn(value: string): string | undefined {
	const range = ourFlagRange(value);
	if (!range) return undefined;
	const flag = withoutQuotes(value.slice(range.start, range.end));
	return flag.replace(/^--import[= ]\s*/, "");
}

/** A `NODE_OPTIONS` value without any gbench hook's flag, of this version or an older one. */
export function withoutAnyHook(value: string): string {
	let left = value;
	while (hasOurFlag(left)) left = withoutOurFlag(left);
	return left.trim();
}

/** The value with no gbench hook's flag but its first, which stays where it is. */
function withFirstHookOnly(value: string): string {
	const first = ourFlagRange(value);
	if (!first) return value;
	let rest = value.slice(first.end);
	while (hasOurFlag(rest)) rest = withoutOurFlag(rest);
	return value.slice(0, first.end) + rest;
}

/** Two values as one, each kept once, in order; the first left byte for byte when the second adds nothing. */
function joined(first: string, second: string): string {
	const b = second.trim();
	if (b === "" || first.includes(b)) return first;
	const a = first.trim();
	return a === "" || b.includes(a) ? b : `${a} ${b}`;
}

/**
 * The one `NODE_OPTIONS` of a hooked Node process (capture-hook#D32): the env file's value, then the shell's, each kept
 * once, with `hookFlag` in place of the first gbench hook's flag (appended where none is) and no other of ours; the env
 * file's loaders found from `loadersFrom`, its langgraph.json folder (T44), when given. Throws for a loader not there.
 */
export function composedNodeOptions(options: {
	file?: string;
	shell?: string;
	loadersFrom?: string;
	hookFlag: string;
}): string {
	const { file = "", shell = "", loadersFrom, hookFlag } = options;
	const fromFile = loadersFrom ? withLoadersFrom(file, loadersFrom) : file;
	return withOurFlag(
		withFirstHookOnly(joined(fromFile, withoutAnyHook(shell))),
		hookFlag,
	);
}

/** Node's flags whose value is a file it loads at its start, as `NODE_OPTIONS` may hold them. */
const LOADER_FLAGS = [
	"--import",
	"--require",
	"-r",
	"--loader",
	"--experimental-loader",
];

/**
 * T44: the value with each loader flag's file found from `folder` (the langgraph.json folder its env file belongs to),
 * whatever folder the process starts in: an `--import` or `--loader` as a quoted file URL, a `--require` as a quoted
 * path; one already absolute (a path, `file:`, `node:`, `data:`) left as written. Throws, naming the flag, for one not found.
 */
export function withLoadersFrom(value: string, folder: string): string {
	const words = wordsOf(value);
	let resolved = "";
	let at = 0;
	for (let index = 0; index < words.length; index++) {
		const word = words[index] as Word;
		const inline = /^(--[a-z-]+)=(.*)$/s.exec(word.text);
		const flag = inline?.[1] ?? word.text;
		if (!LOADER_FLAGS.includes(flag)) continue;
		const valueWord = inline ? undefined : words[index + 1];
		if (valueWord) index++;
		const given = withoutQuotes(inline?.[2] ?? valueWord?.text ?? "");
		const loader = given && loaderFrom(flag, given, folder);
		if (!loader) continue;
		resolved += `${value.slice(at, word.start)}${flag} "${loader}"`;
		at = (valueWord ?? word).end;
	}
	return resolved + value.slice(at);
}

/** The loader's file as the flag takes it; undefined when `given` is absolute already. */
function loaderFrom(
	flag: string,
	given: string,
	folder: string,
): string | undefined {
	if (isAbsolute(given) || /^[a-z][a-z\d+.-]+:/i.test(given)) return undefined;
	const file = /^\.\.?([/\\]|$)/.test(given)
		? resolve(folder, given)
		: packageFileOf(given, folder);
	if (!file || !existsSync(file))
		throw new Error(`${flag} ${given} not found from ${folder}`);
	return flag === "--require" || flag === "-r"
		? file.replaceAll("\\", "/")
		: pathToFileURL(file).href;
}

/** A bare name as a module resolves it from `folder`; undefined when none does. */
function packageFileOf(name: string, folder: string): string | undefined {
	try {
		return Bun.resolveSync(name, folder);
	} catch {
		return undefined;
	}
}
