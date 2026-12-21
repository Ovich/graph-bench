import { appendFileSync } from "node:fs";
appendFileSync(process.env.SPIKE_MARK, `marker loaded in pid ${process.pid} NODE_OPTIONS=${process.env.NODE_OPTIONS}\n`);
