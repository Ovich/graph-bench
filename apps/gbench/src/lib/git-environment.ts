// The environment a git command runs in, here and in the tests: the caller's, less what pins git to one repository. Every
// git call names its folder (`-C`, `cwd`); an inherited GIT_DIR (`git bisect run`, a hook, `rebase --exec` set it)
// overrides that and acts on its repository instead: a `git init` there reinitialised the shared repository as bare (T35).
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

export const gitEnvironment = (): NodeJS.ProcessEnv =>
	Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !PINNING.has(name)),
	);
