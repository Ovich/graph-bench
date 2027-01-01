import type { Database } from "bun:sqlite";

export const CASES_TABLE = `CREATE TABLE IF NOT EXISTS cases (
	name TEXT NOT NULL, graph_id TEXT NOT NULL, node TEXT NOT NULL, namespace TEXT NOT NULL,
	source_run TEXT NOT NULL, task_id TEXT NOT NULL, step INTEGER NOT NULL, input TEXT NOT NULL, as_node TEXT NOT NULL,
	parent TEXT, configurable TEXT NOT NULL, started_at TEXT NOT NULL, calls INTEGER NOT NULL,
	added TEXT NOT NULL, thread_id TEXT, seed TEXT, group_tag TEXT, recursion_limit INTEGER, PRIMARY KEY (graph_id, node, name)
);`;

// The records' tables (see-graph#D10, #D18): graphs, servers, runs, tasks, checkpoints, activity, meta; schema 2 adds calls (calls#D10); schema 3 the labs, variants, tries, reads and calls.raw_input (call-labs#D13, #D34); schema 4 the experiments, their events and verdicts, tries.experiment and activity.experiment (experiments#D13, #D21); schema 5 the state: blobs, checkpoint states, task input and result, custom events, graph schemas (graph-bench-state#D1, #D3, #D16).; schema 6 the captured model calls, exact request and response bytes from the capture hook (capture-hook#D24); schema 7 the recordings, each run naming its own (recording#D2, #D6); schema 8 the blocks, each array item stored once and referenced by frames, and a variant's sent request (recording-storage#1241); schema 9 drops the experiments' tables of before node replay (node-replay#D11); schema 10 every experiment made before it, its cases, versions and replays included, and the grades; schema 11 the store capture's tables (entries-records.ts) and captured_calls.entry, dropping the experiments again; schema 12 the experiments made before it once more, their drafts with them, an experiment's number never given twice.
export const RECORDS_TABLES = `
CREATE TABLE IF NOT EXISTS servers (
	url TEXT PRIMARY KEY, language TEXT NOT NULL, state TEXT NOT NULL, since TEXT NOT NULL,
	attached_at TEXT, attached_by TEXT
);
CREATE TABLE IF NOT EXISTS graphs (
	graph_id TEXT PRIMARY KEY, url TEXT NOT NULL, language TEXT NOT NULL, state TEXT NOT NULL, since TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
	graph_id TEXT NOT NULL, name TEXT NOT NULL, thread_id TEXT NOT NULL, run_id TEXT NOT NULL,
	started_by TEXT NOT NULL, by_bench INTEGER NOT NULL, label TEXT, input TEXT,
	worktree TEXT NOT NULL, commit_sha TEXT NOT NULL, status TEXT NOT NULL, thread_status TEXT,
	started_at TEXT NOT NULL, ended_at TEXT, interrupt TEXT, error TEXT, run_values TEXT, last_event_id TEXT,
	recording INTEGER, started_at_node TEXT, case_name TEXT, config TEXT, branch TEXT,
	PRIMARY KEY (graph_id, name)
);
CREATE TABLE IF NOT EXISTS recordings (
	id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL, ended_at TEXT, before INTEGER NOT NULL DEFAULT 0, checkout TEXT
);
CREATE TABLE IF NOT EXISTS tasks (
	graph_id TEXT NOT NULL, run_name TEXT NOT NULL, namespace TEXT NOT NULL, node TEXT NOT NULL,
	task_id TEXT NOT NULL, step INTEGER NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, error TEXT,
	PRIMARY KEY (graph_id, run_name, task_id)
);
CREATE TABLE IF NOT EXISTS checkpoints (
	graph_id TEXT NOT NULL, run_name TEXT NOT NULL, namespace TEXT NOT NULL, checkpoint_id TEXT NOT NULL,
	parent_id TEXT, step INTEGER NOT NULL, created_at TEXT NOT NULL,
	PRIMARY KEY (graph_id, run_name, checkpoint_id)
);
CREATE TABLE IF NOT EXISTS activity (
	seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, act INTEGER NOT NULL,
	graph_id TEXT, run TEXT, lab TEXT, mark TEXT, command TEXT, text TEXT NOT NULL,
	said_by_verb INTEGER
);
CREATE TABLE IF NOT EXISTS calls (
	graph_id TEXT NOT NULL, run_name TEXT NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, n INTEGER,
	lc_run_id TEXT, node TEXT NOT NULL, path TEXT NOT NULL, step INTEGER NOT NULL, model TEXT, provider TEXT,
	params TEXT, context TEXT, response TEXT, usage TEXT, response_usage TEXT,
	sent_ms INTEGER, first_content_ms INTEGER, first_thinking_ms INTEGER, first_text_ms INTEGER,
	last_chunk_ms INTEGER, ended_ms INTEGER, state TEXT NOT NULL, error TEXT, source TEXT NOT NULL, raw_input TEXT,
	PRIMARY KEY (graph_id, run_name, seq), UNIQUE (graph_id, run_name, lc_run_id)
);
CREATE TABLE IF NOT EXISTS labs (
	name TEXT PRIMARY KEY, source TEXT NOT NULL, folder TEXT NOT NULL, created TEXT NOT NULL,
	budget REAL, spent REAL NOT NULL DEFAULT 0, error TEXT, tags TEXT
);
CREATE TABLE IF NOT EXISTS variants (
	name TEXT PRIMARY KEY, lab TEXT NOT NULL, parent TEXT, snapshot TEXT NOT NULL, why TEXT,
	changes TEXT NOT NULL, match TEXT, match_by TEXT, created TEXT NOT NULL, request TEXT
);
CREATE TABLE IF NOT EXISTS tries (
	variant TEXT NOT NULL, round INTEGER NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, question TEXT,
	sent_ms INTEGER, first_content_ms INTEGER, ended_ms INTEGER, status TEXT NOT NULL,
	response TEXT, usage TEXT, cost REAL, error TEXT, body_hash TEXT, cost_estimated INTEGER,
	PRIMARY KEY (variant, round, n)
);
CREATE TABLE IF NOT EXISTS reads (
	seq INTEGER PRIMARY KEY AUTOINCREMENT, variant TEXT NOT NULL, paths TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS state_blobs (hash TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoint_states (
	graph_id TEXT NOT NULL, run_name TEXT NOT NULL, namespace TEXT NOT NULL, checkpoint_id TEXT NOT NULL,
	parent_id TEXT, step INTEGER NOT NULL, source TEXT, next TEXT NOT NULL, channels TEXT NOT NULL, created_at TEXT NOT NULL,
	PRIMARY KEY (graph_id, run_name, checkpoint_id)
);
CREATE TABLE IF NOT EXISTS task_io (
	graph_id TEXT NOT NULL, run_name TEXT NOT NULL, task_id TEXT NOT NULL, namespace TEXT NOT NULL, node TEXT NOT NULL,
	step INTEGER NOT NULL, input TEXT, result TEXT, error TEXT,
	PRIMARY KEY (graph_id, run_name, task_id)
);
CREATE TABLE IF NOT EXISTS custom_events (
	seq INTEGER PRIMARY KEY AUTOINCREMENT, graph_id TEXT NOT NULL, run_name TEXT NOT NULL, namespace TEXT NOT NULL,
	step INTEGER NOT NULL, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS graph_schemas (
	graph_id TEXT PRIMARY KEY, input_schema TEXT, output_schema TEXT, state_schema TEXT, config_schema TEXT,
	context_schema TEXT, read_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS captured_calls (
	id TEXT PRIMARY KEY, run_id TEXT, thread_id TEXT, assistant_id TEXT, node TEXT, checkpoint_ns TEXT, task_id TEXT, step INTEGER,
	order_in_node INTEGER NOT NULL, host TEXT NOT NULL, path TEXT NOT NULL, status INTEGER, request_headers_json TEXT NOT NULL,
	request_body BLOB, response_headers_json TEXT, response_body BLOB, started_at TEXT NOT NULL, first_byte_at TEXT, done_at TEXT,
	retry INTEGER NOT NULL DEFAULT 0, error TEXT, pid INTEGER NOT NULL, labels_json TEXT
);
CREATE INDEX IF NOT EXISTS captured_calls_by_run ON captured_calls (run_id, started_at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, bytes TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS versions (
	name TEXT PRIMARY KEY, ref TEXT NOT NULL, commit_sha TEXT NOT NULL, worktree TEXT NOT NULL, why TEXT,
	original INTEGER NOT NULL, port INTEGER, pid INTEGER, copied TEXT, log TEXT, added TEXT NOT NULL
);
${CASES_TABLE}
CREATE TABLE IF NOT EXISTS samples (
	id TEXT PRIMARY KEY, case_name TEXT NOT NULL, version TEXT NOT NULL, commit_sha TEXT NOT NULL, through TEXT,
	nodes TEXT NOT NULL, sources TEXT NOT NULL, cost REAL NOT NULL, cache_read INTEGER NOT NULL,
	cache_write INTEGER NOT NULL, ms INTEGER NOT NULL, at TEXT NOT NULL, failed TEXT, store TEXT
);
CREATE TABLE IF NOT EXISTS sample_calls (
	sample_id TEXT NOT NULL, n INTEGER NOT NULL, node TEXT NOT NULL, step TEXT NOT NULL, label TEXT, model TEXT, effort TEXT,
	usage TEXT NOT NULL, cost REAL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, request TEXT,
	response TEXT, PRIMARY KEY (sample_id, n)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS experiments (
	n INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, state TEXT NOT NULL, setup TEXT NOT NULL,
	opened TEXT NOT NULL, ended TEXT
);
CREATE TABLE IF NOT EXISTS experiment_samples (
	experiment INTEGER NOT NULL, case_name TEXT NOT NULL, version TEXT NOT NULL, k INTEGER NOT NULL,
	sample_id TEXT NOT NULL, PRIMARY KEY (experiment, case_name, version, k)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS comparisons (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, setup TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS judgements (
	comparison INTEGER NOT NULL, from_file TEXT NOT NULL, item TEXT NOT NULL, reading TEXT NOT NULL, value REAL NOT NULL,
	why TEXT, PRIMARY KEY (comparison, from_file, item, reading)
);
CREATE TABLE IF NOT EXISTS calibration_draws (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, version TEXT NOT NULL, kind TEXT NOT NULL,
	reason TEXT NOT NULL, comparison INTEGER, at TEXT NOT NULL
);
`;

/** Columns a table gained after it was first made: the tables above hold them, an older database gains them in place at
 * open (`addMissingColumns`), its old rows none. */
const ADDED_COLUMNS: readonly {
	table: string;
	column: string;
	type: string;
}[] = [
	{ table: "cases", column: "seed", type: "TEXT" }, // store-capture §3a: a whole-graph case's pinned seed
	{ table: "cases", column: "group_tag", type: "TEXT" }, // T14: a pool case's group
	{ table: "cases", column: "recursion_limit", type: "INTEGER" }, // T139: its recorded run's recursion limit
	{ table: "cases", column: "thread_before", type: "TEXT" }, // a whole-graph case's thread, as the runs before it left it
	{ table: "activity", column: "mark", type: "TEXT" }, // schema 1, same sprint
	{ table: "activity", column: "command", type: "TEXT" },
	{ table: "activity", column: "lab", type: "TEXT" }, // a lab's act names its lab apart from any graph (call-labs#D15)
	{ table: "activity", column: "said_by_verb", type: "INTEGER" }, // experience-fixes#D16
	{ table: "calls", column: "raw_input", type: "TEXT" }, // a v2 database (call-labs#D13, #D34)
	{ table: "servers", column: "attached_at", type: "TEXT" }, // a server's attach source (field-019#D7)
	{ table: "servers", column: "attached_by", type: "TEXT" },
	{ table: "captured_calls", column: "labels_json", type: "TEXT" }, // from-runs labels: run name, tags
	{ table: "captured_calls", column: "entry", type: "TEXT" }, // store-capture §3: the innermost entry a call ran in
	{ table: "tries", column: "not_sent", type: "INTEGER" }, // call-lab#D7: the samples a failed first try kept back
	{ table: "entries", column: "tags_program", type: "TEXT" }, // T52: what gave an entry its tags, re-tagged on open
	{ table: "entries", column: "tags_rule", type: "INTEGER" },
	{ table: "entries", column: "seed_resolved", type: "TEXT" }, // T76: the store.seed declarations as the hook resolved them
	{ table: "entries", column: "root_seq", type: "INTEGER" }, // T97 #3: a nested entry's root seq at its start
	{ table: "entries", column: "dropped_kinds", type: "TEXT" }, // T137: what each dropped value was
	{ table: "entries", column: "recursion_limit", type: "INTEGER" }, // T139: the invoke's recursion limit
	{ table: "entries", column: "secret_shaped", type: "TEXT" }, // T113: the configurable's paths left out as secrets
	{ table: "snapshots", column: "partial", type: "INTEGER" }, // T94 #1: a snapshot of only what a call read
	{ table: "entries", column: "output_cut", type: "INTEGER" }, // T134: an output past the hook's cap, its size
	{ table: "entries", column: "steps_out", type: "TEXT" }, // why the hook kept no step of an app's run
	{ table: "samples", column: "store", type: "TEXT" }, // store-capture §5: a whole graph's sample keeps its run's store
	{ table: "runs", column: "recording", type: "INTEGER" }, // a v6 database (recording#D2, #D6)
	{ table: "runs", column: "started_at_node", type: "TEXT" }, // run-node#1247
	{ table: "runs", column: "case_name", type: "TEXT" },
	{ table: "runs", column: "config", type: "TEXT" },
	{ table: "runs", column: "branch", type: "TEXT" }, // a schema 9 database may lack it
	{ table: "recordings", column: "checkout", type: "TEXT" }, // filled with the project's folder by the caller
	{ table: "variants", column: "request", type: "TEXT" }, // recording-storage#1241
	{ table: "labs", column: "tags", type: "TEXT" }, // lab-tags#1256
	{ table: "labs", column: "beside", type: "TEXT" }, // call-lab#D2: the lab shown beside this one
	{ table: "tries", column: "cost_estimated", type: "INTEGER" },
	{ table: "judgements", column: "at", type: "TEXT" }, // T149: when an answer was read in; older ones have none
];

/** Adds each of `ADDED_COLUMNS` the database lacks; gives back the ones added, as `table.column`. */
export function addMissingColumns(database: Database): Set<string> {
	const added = new Set<string>();
	for (const { table, column, type } of ADDED_COLUMNS) {
		const present = database
			.query<{ name: string }, []>(`PRAGMA table_info(${table})`)
			.all()
			.some((existing) => existing.name === column);
		if (present) continue;
		database.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
		added.add(`${table}.${column}`);
	}
	return added;
}

/** A run that ended by itself, well or not: one going on, waiting, cut or lost says nothing of how its graph does (F17). */
export const FINISHED_RUN = "status IN ('success', 'error', 'timeout')";

/**
 * Run once every column is there (an old database gains some in place): a project of thousands of labs is read by these;
 * P-2: a sample's calls are counted on `sample_calls_by_sample`, never by walking their requests' rows; a run found by its
 * id (a nested run's outer one, per listed run) on `runs_by_run_id`, never by reading every run; an entry's nested
 * entries (a run's captured calls) on `entries_by_parent`; what samples cost since on `samples_spent`, never by
 * reading their nodes, and a case's on a version on `samples_by_case`; G-2: the newest runs, of the project or one graph, on `runs_by_start` and `runs_by_graph_start`,
 * never by sorting every run; F17: a graph's last finished run on `runs_finished`.
 */
export const RECORDS_INDEXES = `
CREATE INDEX IF NOT EXISTS runs_by_recording ON runs (recording, started_at);
CREATE INDEX IF NOT EXISTS captured_calls_by_entry ON captured_calls (entry);
CREATE INDEX IF NOT EXISTS variants_by_lab ON variants (lab);
CREATE INDEX IF NOT EXISTS variants_by_parent ON variants (parent);
CREATE INDEX IF NOT EXISTS tries_unpriced ON tries (variant) WHERE status = 'answered' AND cost IS NULL;
CREATE INDEX IF NOT EXISTS entries_untagged ON entries (started_at) WHERE replay IS NULL AND tags_hash IS NULL;
CREATE INDEX IF NOT EXISTS sample_calls_by_sample ON sample_calls (sample_id);
CREATE INDEX IF NOT EXISTS runs_by_run_id ON runs (run_id);
CREATE INDEX IF NOT EXISTS entries_by_parent ON entries (parent_entry);
CREATE INDEX IF NOT EXISTS samples_by_case ON samples (case_name, version);
CREATE INDEX IF NOT EXISTS samples_spent ON samples (at, cost);
CREATE INDEX IF NOT EXISTS runs_by_start ON runs (started_at);
CREATE INDEX IF NOT EXISTS runs_by_graph_start ON runs (graph_id, started_at);
CREATE INDEX IF NOT EXISTS runs_finished ON runs (graph_id, ended_at) WHERE ${FINISHED_RUN};
CREATE INDEX IF NOT EXISTS runs_by_thread ON runs (thread_id, graph_id, started_at);
CREATE INDEX IF NOT EXISTS runs_counted ON runs (graph_id, started_by, started_at, run_id);
CREATE INDEX IF NOT EXISTS entries_nested ON entries (entry, parent_entry, graph_id);
`;
