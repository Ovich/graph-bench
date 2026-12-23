// C3-3: a version's server started by another bench process, which then ends at once as a killed instance does: its
// server left running. Prints the server's PID and port.
import { Records } from "../../records";
import { Versions } from "..";

const [folder, home] = process.argv.slice(2) as [string, string];
const records = Records.open(folder, { home, clock: () => new Date() });
const served = await Versions.serve({ records, folder }, "original", {
	hook: { nodeFile: "", nodeOptionsFor: () => "", refusalIn: () => undefined },
	readyLimitS: 30,
});
records.close();
console.log(JSON.stringify({ pid: served.pid, port: served.port }));
process.exit(0);
