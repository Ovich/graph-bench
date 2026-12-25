// The version's one source is the root package.json, bundled into every build (npm-package#D8).
import rootPackage from "../../../../package.json" with { type: "json" };

export const GBENCH_VERSION: string = rootPackage.version;
