// What two starts of one bench say differently (dev tooling, never shipped): its port, its process, the time it is, since
// when it records, how much its files take. All else a command prints is compared as it stands.
const OF_THIS_START: readonly [RegExp, string][] = [
	[/(localhost|127\.0\.0\.1):(?!47821)\d{4,5}/g, "$1:<port>"],
	[/\bpid \d+/g, "pid <n>"],
	[/"(pid|port|startedAt|answeredAt)":\s*("[^"]*"|\d+)/g, '"$1":<now>'],
	[
		/\b(\d+ ?(s|min|h|d|seconds?|minutes?|hours?|days?)) ago\b/g,
		"<a while> ago",
	],
	[/("recording":\{"on":true,"id":\d+,"since":)"[^"]*"/g, "$1<now>"],
	// asked again since: how many times is the watch's
	[/("answeredAt":<now>,"question":)\d+/g, "$1<n>"],
	[/(at midnight, in )(\d+ h )?\d+ min/g, "$1<a while>"],
	[/\b[\d.]+ [KMG]?B \(records [^)]*\)/g, "<its size>"],
	[/\b[\d.]+ [KMG]?B on disk/g, "<its size> on disk"],
];

/** A command's words without what tells one start of a bench from another. */
export const wordsOfRecords = (said: string): string =>
	OF_THIS_START.reduce(
		(words, [each, name]) => words.replace(each, name),
		said.replaceAll("\r\n", "\n"),
	);

/** The first line two commands' words differ at, each side's; undefined where they are the same. */
export function firstApart(
	was: string,
	is: string,
): { line: number; was: string; is: string } | undefined {
	const [before, after] = [was, is].map((said) =>
		wordsOfRecords(said).split("\n"),
	) as [string[], string[]];
	const count = Math.max(before.length, after.length);
	for (let at = 0; at < count; at++)
		if (before[at] !== after[at])
			return {
				line: at + 1,
				was: before[at] ?? "(nothing)",
				is: after[at] ?? "(nothing)",
			};
	return undefined;
}
