// What is read of the capture: what a server's hook does now, this build's hook, how a seed's namespaces are written, the
// project's declarations in force among them.
export { variableValue } from "./env-file";
export {
	hookBuildWords,
	isAnotherBuildsHook,
	thisBuildsHook,
} from "./hook-build";
export {
	isUnder,
	searchOutsideSeedHint,
	seedDeclaredIn,
	seedMissLines,
	seedNamespaceOf,
	seedResolved,
	undeclaredSearchHint,
} from "./seed-placeholders";
export { isHookOffFor, stateOfServing } from "./server-capture";
