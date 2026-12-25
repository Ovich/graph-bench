// A replay of an experiment, read as a run (the Runs page shows it alone): its name is its id with no slash, so that it
// stands wherever a run's name does. No run of the project has such a name: theirs hold no `:`.

const REPLAY_NAME = /^exp:\d+~[^~/]+~[^~/]+~\d+$/;

/** `exp:12/late/v3/1` as `exp:12~late~v3~1`. */
export const replayNameOf = (id: string): string => id.replaceAll("/", "~");

export const isReplayName = (run: string): boolean => REPLAY_NAME.test(run);

/** The replay a run's name is of; none for a run of the project. */
export const replayIdOf = (run: string): string | undefined =>
	isReplayName(run) ? run.replaceAll("~", "/") : undefined;
