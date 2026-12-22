// The person's own key may sit in this machine's environment (a Windows User variable, for a client's real experiments):
// every process here inherits it. Our test and verification tooling never passes it on (T142): each entry point removes
// both variables before it starts anything, unless GBENCH_ALLOW_REAL_KEY=1 asks otherwise. Stand-in keys a tool sets on a
// child of its own are set after, so they stay.

export const REAL_KEY_VARIABLES = [
	"GBENCH_ANTHROPIC_API_KEY",
	"ANTHROPIC_API_KEY",
];
export const REAL_KEY_REMOVED_LINE =
	"real key in the environment: removed for this run";

const sayOnStderr = (line) => console.error(line);
const realKeyAllowed = (environment) =>
	environment.GBENCH_ALLOW_REAL_KEY === "1";

/**
 * A copy of `environment` without either key, unless allowed; says REAL_KEY_REMOVED_LINE once when it removed one.
 * @param {Record<string, string | undefined>} environment
 * @param {(line: string) => void} [say]
 * @returns {Record<string, string | undefined>}
 */
export function withoutRealKey(environment, say = sayOnStderr) {
	if (realKeyAllowed(environment)) return { ...environment };
	const kept = { ...environment };
	let removed = false;
	for (const name of REAL_KEY_VARIABLES)
		if (name in kept) {
			delete kept[name];
			removed = true;
		}
	if (removed) say(REAL_KEY_REMOVED_LINE);
	return kept;
}

/**
 * Removes both keys from this process's own environment (process.env by default), so every child it starts inherits none.
 * @param {Record<string, string | undefined>} [environment]
 * @param {(line: string) => void} [say]
 */
export function removeRealKeyFromThisProcess(
	environment = process.env,
	say = sayOnStderr,
) {
	const kept = withoutRealKey(environment, say);
	for (const name of REAL_KEY_VARIABLES)
		if (!(name in kept)) delete environment[name];
}
