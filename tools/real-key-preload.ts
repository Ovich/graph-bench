// `bun test`'s preload (bunfig.toml, apps/page/bunfig.toml): the unit and flow suites, and all they start, never carry
// the person's key from this machine's environment (tools/real-key.mjs, T142).
import { removeRealKeyFromThisProcess } from "./real-key.mjs";

removeRealKeyFromThisProcess();
