// The records' tables (see-graph#D10, #D18): graphs, servers, runs, tasks, checkpoints, activity, meta; schema 2 adds calls (calls#D10); schema 3 the labs, variants, tries, reads and calls.raw_input (call-labs#D13, #D34); schema 4 the experiments, their events and verdicts, tries.experiment and activity.experiment (experiments#D13, #D21); schema 5 the state: blobs, checkpoint states, task input and result, custom events, graph schemas (graph-bench-state#D1, #D3, #D16).; schema 6 the captured model calls, exact request and response bytes from the capture hook (capture-hook#D24); schema 7 the recordings, each run naming its own (recording#D2, #D6); schema 8 the blocks, each array item stored once and referenced by frames, and a variant's sent request (recording-storage#1241); schema 9 drops the experiments' tables of before node replay (node-replay#D11).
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
	recording INTEGER, experiment INTEGER, started_at_node TEXT, case_name TEXT, config TEXT, branch TEXT,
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
	graph_id TEXT, run TEXT, lab TEXT, mark TEXT, command TEXT, text TEXT NOT NULL, experiment TEXT,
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
	response TEXT, usage TEXT, cost REAL, error TEXT, body_hash TEXT, experiment INTEGER,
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
CREATE TABLE IF NOT EXISTS grades (
	id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,
	graph_id TEXT, run_name TEXT, call_n INTEGER, variant TEXT, n INTEGER,
	ok INTEGER NOT NULL, why TEXT NOT NULL, by TEXT NOT NULL, source TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS grades_run ON grades (graph_id, run_name);
CREATE TABLE IF NOT EXISTS versions (
	name TEXT PRIMARY KEY, ref TEXT NOT NULL, commit_sha TEXT NOT NULL, worktree TEXT NOT NULL, why TEXT,
	original INTEGER NOT NULL, made_worktree INTEGER NOT NULL, changes TEXT NOT NULL, installed_lock TEXT,
	port INTEGER, pid INTEGER, copied TEXT, log TEXT, added TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
	name TEXT PRIMARY KEY, tag TEXT NOT NULL, graph_id TEXT NOT NULL, node TEXT NOT NULL, namespace TEXT NOT NULL,
	source_run TEXT NOT NULL, task_id TEXT NOT NULL, step INTEGER NOT NULL, input TEXT NOT NULL, as_node TEXT NOT NULL,
	parent TEXT, configurable TEXT NOT NULL, started_at TEXT NOT NULL, calls INTEGER NOT NULL, set_name TEXT NOT NULL,
	added TEXT NOT NULL, thread_id TEXT, UNIQUE (graph_id, source_run, task_id)
);
CREATE TABLE IF NOT EXISTS samples (
	id TEXT PRIMARY KEY, case_name TEXT NOT NULL, version TEXT NOT NULL, commit_sha TEXT NOT NULL, through TEXT,
	nodes TEXT NOT NULL, sources TEXT NOT NULL, cost REAL NOT NULL, cache_read INTEGER NOT NULL,
	cache_write INTEGER NOT NULL, ms INTEGER NOT NULL, at TEXT NOT NULL, failed TEXT, aside TEXT
);
CREATE TABLE IF NOT EXISTS sample_calls (
	sample_id TEXT NOT NULL, n INTEGER NOT NULL, node TEXT NOT NULL, label TEXT, model TEXT, effort TEXT,
	usage TEXT NOT NULL, cost REAL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, request TEXT,
	response TEXT, PRIMARY KEY (sample_id, n)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS experiments (
	n INTEGER PRIMARY KEY, question TEXT NOT NULL, why TEXT, state TEXT NOT NULL, setup TEXT NOT NULL,
	opened TEXT NOT NULL, ended TEXT
);
CREATE TABLE IF NOT EXISTS experiment_samples (
	experiment INTEGER NOT NULL, case_name TEXT NOT NULL, version TEXT NOT NULL, k INTEGER NOT NULL,
	sample_id TEXT NOT NULL, PRIMARY KEY (experiment, case_name, version, k)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS experiment_asks (
	experiment INTEGER NOT NULL, n INTEGER NOT NULL, question TEXT NOT NULL, asked TEXT NOT NULL, answer TEXT,
	answered TEXT, PRIMARY KEY (experiment, n)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sample_notes (
	sample_id TEXT NOT NULL, n INTEGER NOT NULL, words TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (sample_id, n)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS comparisons (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, setup TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS judgements (
	comparison INTEGER NOT NULL, from_file TEXT NOT NULL, item TEXT NOT NULL, reading TEXT NOT NULL, value REAL NOT NULL,
	why TEXT, PRIMARY KEY (comparison, from_file, item, reading)
);
CREATE TABLE IF NOT EXISTS calibration_draws (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sample_translations (
	sample_id TEXT PRIMARY KEY, text TEXT NOT NULL, at TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS note_types (
	experiment INTEGER NOT NULL, name TEXT NOT NULL, notes TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (experiment, name)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS decisions (
	n INTEGER PRIMARY KEY AUTOINCREMENT, experiment INTEGER NOT NULL, version TEXT NOT NULL, kind TEXT NOT NULL,
	reason TEXT NOT NULL, comparison INTEGER, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS golden_samples (
	id TEXT PRIMARY KEY, sample TEXT NOT NULL, why TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS golden_oks (words TEXT NOT NULL, fingerprint TEXT NOT NULL, at TEXT NOT NULL);
`;

/** Run once every column is there (an old database gains some in place): a project of thousands of labs is read by these. */
export const RECORDS_INDEXES = `
CREATE INDEX IF NOT EXISTS runs_by_recording ON runs (recording, started_at);
CREATE INDEX IF NOT EXISTS variants_by_lab ON variants (lab);
CREATE INDEX IF NOT EXISTS variants_by_parent ON variants (parent);
CREATE INDEX IF NOT EXISTS tries_unpriced ON tries (variant) WHERE status = 'answered' AND cost IS NULL;
CREATE INDEX IF NOT EXISTS grades_by_variant ON grades (variant);
`;
