// The environment a git of the dev tooling's .mjs scripts runs in, as apps/gbench/src/lib/git-environment.ts gives the
// TypeScript side (node runs these, without TypeScript): the caller's, less what pins git to one repository (T35).
const PINNING = new Set([
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_INDEX_FILE",
	"GIT_COMMON_DIR",
	"GIT_OBJECT_DIRECTORY",
	"GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_NAMESPACE",
	"GIT_PREFIX",
]);

export const gitEnvironment = () =>
	Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !PINNING.has(name)),
	);
