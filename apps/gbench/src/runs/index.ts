// runs (plan §3): the bench's runs and the others', followed into the records; the run, wait, resume and show verbs.
import type { InstanceContext } from "../instance/verb-routes";
import { instanceRunsOf } from "./instance-runs";

export { showVerb } from "./run-show";
export { resumeVerb, runVerb, waitVerb } from "./run-verbs";

/** One watch tick for a server that is up: outside runs (D19). */
function observe(context: InstanceContext, url: string): Promise<void> {
	return instanceRunsOf(context).observe(url);
}

/** At the instance's start: rejoin every run recorded running (D17). */
function rejoinRunning(context: InstanceContext): void {
	instanceRunsOf(context).rejoinRunning();
}

export const Runs = { observe, rejoinRunning };
