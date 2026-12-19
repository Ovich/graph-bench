/** The person's own LangGraph dev server's port: never a version's (node-replay#D3). */
export const FORBIDDEN_PORT = 2024;
export const FREE_PORT_TRIES = 20;
/** How long a version's server has to answer `/ok` by default: a cold start takes 30 s and more. */
export const READY_LIMIT_DEFAULT_S = 300;
/** How long an install may run (AGENTS rule 5). */
export const INSTALL_LIMIT_S = 300;
/** One `/ok` probe, one connect. */
export const READY_PROBE_LIMIT_MS = 2_000;
/** How long a stopped server's port has to come free. */
export const PORT_FREE_LIMIT_MS = 10_000;
/** The lockfiles whose bytes key an install: a worktree is installed again only when they differ from what it holds. */
export const LOCKFILE_NAMES = [
	"pnpm-lock.yaml",
	"bun.lock",
	"bun.lockb",
	"package-lock.json",
	"yarn.lock",
	"uv.lock",
	"poetry.lock",
	"requirements.txt",
];
/** What an install leaves in the worktree, by lockfile: without it the worktree is installed again, whatever its key. */
export const INSTALLED_FOLDER_OF: Record<string, string> = {
	"pnpm-lock.yaml": "node_modules",
	"bun.lock": "node_modules",
	"bun.lockb": "node_modules",
	"package-lock.json": "node_modules",
	"yarn.lock": "node_modules",
	"uv.lock": ".venv",
	"poetry.lock": ".venv",
};
/** What keys it where no lockfile is. */
export const MANIFEST_NAMES = ["package.json", "pyproject.toml"];
/** What a LangGraph dev server keeps beside the code: the threads and the store of the runs before. */
export const SERVER_STATE_FOLDER = ".langgraph_api";
/** The name the pinned original takes (node-replay#D2). */
export const ORIGINAL_NAME = "original";
