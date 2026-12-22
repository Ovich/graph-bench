// gbench run as `npx --package <p> gbench` (or `npx -c …`) carries npm exec's call in its environment. Every command
// gbench starts inherits it: the person's app (record), a version's install and server, the relay, the script host, the
// instance itself. A child `npx @scope/pkg` then reads `@scope/pkg` as a command to run, not a package (V3-8). Forgotten
// once, as each gbench process starts, before it starts anything.

/** What npm exec tells a child npx about the call that started gbench, read in place of its own words. */
const OUTER_NPX_CALL = new Set(["npm_config_package", "npm_config_call"]);

/** Removes npm exec's call from `env` (gbench's own, at its start), in any case Windows gave the names. */
export function forgetOuterNpxCall(env: NodeJS.ProcessEnv = process.env): void {
	for (const key of Object.keys(env))
		if (OUTER_NPX_CALL.has(key.toLowerCase())) delete env[key];
}
