// Whether a build's commands take longer than another's (dev tooling, never shipped): the same lines typed on both, in
// turn, each round on the same records put back, its bench started and stopped as an agent does.
import { type Build, benchStarted, type Place, STAND_IN_PORT } from "./bench";

/** Each of five under each of the other's five comes by chance once in 252. */
const ROUNDS = 5;

export interface Line {
	name: string;
	args: string[];
}

/** How much longer a command takes beyond what its own times vary by, ms; undefined while the two can't be told apart. */
export function slowerBy(
	its: readonly number[],
	others: readonly number[],
): number | undefined {
	const apart = Math.min(...its) - Math.max(...others);
	return apart > 0 ? apart : undefined;
}

type TimesOfLine = Map<string, number[]>;

/** One round: the bench started, each line typed once, the bench stopped. */
async function typedOnce(
	build: Build,
	{ place, lines }: { place: Place; lines: readonly Line[] },
	times: TimesOfLine,
	refusals: string[],
): Promise<void> {
	const took = (name: string, ms: number) =>
		times.set(name, [...(times.get(name) ?? []), ms]);
	const bench = await benchStarted(build, place);
	try {
		took("the bench started", bench.startedMs);
		await bench.command("attach", `http://localhost:${STAND_IN_PORT}`);
		for (const { name, args } of [
			...lines,
			{ name: "--stop", args: ["--stop"] },
		]) {
			const { ms, exit, text } = await bench.command(...args);
			took(name, ms);
			if (exit !== 0)
				refusals.push(`${build.name}, ${name}: exit ${exit}: ${text.trim()}`);
		}
	} finally {
		await bench.stop();
	}
}

const between = (times: readonly number[]) =>
	`${(Math.min(...times) / 1_000).toFixed(2)} to ${(Math.max(...times) / 1_000).toFixed(2)} s`;

/** The lines typed on `build` and on `other`; `slower`: those of the first that took longer, in words. */
export async function commandsCompared(
	[build, other]: [Build, Build],
	given: { place: Place; restore: () => void; lines: readonly Line[] },
): Promise<{
	rows: Record<string, Record<string, string>>;
	refusals: string[];
	slower: string[];
}> {
	const its: TimesOfLine = new Map();
	const others: TimesOfLine = new Map();
	const refusals: string[] = [];
	for (let round = 0; round < ROUNDS; round++)
		for (const [each, times] of [
			[build, its],
			[other, others],
		] as const) {
			given.restore();
			await typedOnce(each, given, times, refusals);
		}
	const compared = [...its].map(([name, times]) => {
		const those = others.get(name) ?? [];
		return {
			name,
			shown: { [build.name]: between(times), [other.name]: between(those) },
			by: slowerBy(times, those),
		};
	});
	return {
		rows: Object.fromEntries(compared.map(({ name, shown }) => [name, shown])),
		refusals: [...new Set(refusals)],
		slower: compared.flatMap(({ name, shown, by }) =>
			by === undefined
				? []
				: `${name}: ${shown[build.name]}, ${shown[other.name]} on ${other.name}`,
		),
	};
}
