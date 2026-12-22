/** The state `intake_js` and `profile_reading_js` share, and the store both read (store-capture §12). */
import { Annotation, type BaseStore, getStore } from "@langchain/langgraph";

export const IntakeState = Annotation.Root({
  userId: Annotation<string>(),
  lookup: Annotation<string | undefined>(),
  database: Annotation<string | undefined>(),
  /** Reads the offer kept under the run's own thread, as JOBAPP's offer graph does (`["profile","thread",<thread_id>]`). */
  threadOffer: Annotation<boolean | undefined>(),
  /** Reads the profile note a second time, after the model call: another writer between the two is seen. */
  noteRereads: Annotation<boolean | undefined>(),
  notes: Annotation<string[]>({ reducer: (held, added) => held.concat(added), default: () => [] }),
});
export type IntakeRun = typeof IntakeState.State;

export const storeOf = (): BaseStore => {
  const store = getStore();
  if (!store) throw new Error("intake_js reads the store: compile it with one, or serve it");
  return store;
};
