"""graph-bench capture hook for Python, loaded by a .pth file (`import graph_bench_capture`) in the project's virtual environment.

It records each model call this process makes inside a LangGraph run (request and response bytes, tags from the run
context) as JSON lines in <GBENCH_CAPTURE_DIR>/<pid>.<UTC day>.jsonl, one file per day; a call outside any graph run is let through untouched, and the
file is made at the first graph call, so a process of the environment that never makes one writes nothing; the lines are described in FORMAT.md next to this file's folder. It makes no network
call, keeps every header outside an allowlist as "[redacted]", does nothing when CI is set, and on any error of its own
lets the call through untouched (capture-hook#D1-D5, D25).

It patches httpx's and httpx2's transports (the Anthropic SDK and langchain-anthropic use one of them) when they are
imported, never importing them itself, so a process that never makes a model call pays nothing. The `.pth` loads it before
a server's env file is applied, so it cannot decide at load whether capture is on: the wrappers ask at each call, and
while GBENCH_CAPTURE_DIR is unset they do nothing (no file, no status line); the first call after it is set starts the
capture (capture-hook#D33, D34a).
"""

import atexit
import base64
import contextvars
import functools
import importlib.abc
import importlib.util
import json
import os
import re
import sys
import threading
import time
import uuid
import weakref

KEPT_REQUEST_HEADER = re.compile(
    r"^(content-type|content-length|accept|accept-encoding|anthropic-version|anthropic-beta|user-agent|x-stainless-.*)$", re.I
)
KEPT_RESPONSE_HEADER = re.compile(
    r"^(content-type|content-length|accept|accept-encoding|anthropic-version|anthropic-beta|user-agent|x-stainless-.*|content-encoding|request-id)$",
    re.I,
)
HTTP_LIBRARIES = ("httpx", "httpx2")

_write_lock = threading.Lock()
_counts = {"seen": 0, "captured": 0, "first_call_announced": False, "bypass_announced": False}
# the capture's own state: unknown until GBENCH_CAPTURE_DIR is set, then on (a file to write) or off (CI, or a folder it cannot make)
_capture = {"folder": None, "day_file": None, "started": False, "on": False, "file_started": False}
# T59b: one file per UTC day, so retention deletes a live server's past days whole and never rewrites the file it appends
# to; each day's file starts with the last status of each phase so far (its load first), so it reads alone
_status_so_far = {}
# status lines from before the file starts wait here, then go first
_waiting_status = []


def _write_line(line, file=None):
    _start_file()
    _append(line, file)


# the days a file nobody reads stays: the bench reads and deletes them, and a server may run for months without one
_UNREAD_KEPT_DAYS = 90


def _delete_unread():
    """The hooks' own files not written for that long, or for as long as the folder's own retention where that is longer."""
    try:
        folder, days = _capture["folder"], _UNREAD_KEPT_DAYS
        for name, read in (("hook.json", lambda text: json.loads(text).get("keepDays") or 0), ("retention-days", float)):
            try:
                with open(os.path.join(folder, name), encoding="utf-8") as own:
                    days = max(days, read(own.read()))
            except (OSError, ValueError):
                pass
        before = time.time() - days * 86_400
        for name in os.listdir(folder):
            if not re.fullmatch(r"\d+(\.\d{4}-\d\d-\d\d)?\.jsonl", name):
                continue
            try:
                file = os.path.join(folder, name)
                if os.path.getmtime(file) < before:
                    os.remove(file)
            except OSError:
                pass
    except Exception:
        pass


def _todays_file():
    file = os.path.join(_capture["folder"], f"{os.getpid()}.{time.strftime('%Y-%m-%d', time.gmtime(time.time()))}.jsonl")
    if file != _capture["day_file"]:
        _delete_unread()
    if _capture["day_file"] is not None and file != _capture["day_file"]:
        for stamped in _status_so_far.values():
            _append_to(file, stamped)
    _capture["day_file"] = file
    return file


def _start_file():
    if _capture["file_started"] or not _capture["folder"]:
        return
    _capture["file_started"] = True
    try:
        _make_capture_folder(_capture["folder"])
    except Exception:
        pass
    for line in _waiting_status:
        _append(line)
    del _waiting_status[:]


def _append(line, file=None):
    """A line to today's file, or to the file a call began in: a call's lines stay in one file."""
    try:
        with _write_lock:
            file = file or _todays_file()
            stamped = {"t": int(time.time() * 1000), "pid": os.getpid(), **line}
            if line.get("type") == "status" and line.get("phase") != "exit":
                _status_so_far.pop(line.get("phase"), None)
                _status_so_far[line.get("phase")] = stamped
            _append_to(file, stamped)
    except Exception:
        pass


def _append_to(file, stamped):
    data = (json.dumps(stamped, default=str) + "\n").encode("utf-8")
    fd = os.open(file, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
    try:
        os.write(fd, data)
    finally:
        os.close(fd)


def _hook_build():
    """The bench build this copy is of, from its folder `<home>/capture/<build>/python/`; `source` in the repository."""
    hook_folder = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.basename(hook_folder) if os.path.basename(os.path.dirname(hook_folder)) == "capture" else "source"


def _write_status(phase, **fields):
    # a load or a hook error says the build that wrote it: the bench tells this build's errors from an older one's
    build = {"hook": _hook_build()} if phase in ("load", "hook_error") else {}
    line = {"type": "status", "phase": phase, **build, **fields}
    if _capture["file_started"]:
        _append(line)
    elif len(_waiting_status) < 20:
        _waiting_status.append({"t": int(time.time() * 1000), "pid": os.getpid(), **line})


def _capture_is_on():
    """Whether this call is captured: starts the capture at the first call made with GBENCH_CAPTURE_DIR set."""
    if _capture["started"]:
        return _capture["on"]
    capture_dir = os.environ.get("GBENCH_CAPTURE_DIR")
    if not capture_dir:
        return False
    _capture["started"] = True
    try:
        # this hook's folder is in use while this process lives: the bench never prunes it (T19). Only a hook folder the
        # bench wrote (`<home>/capture/<build>/`) is marked: one loaded from the source tree leaves it as it is (T42)
        hook_folder = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        if os.path.basename(os.path.dirname(hook_folder)) == "capture":
            loaded = os.path.join(hook_folder, "loaded")
            os.makedirs(loaded, exist_ok=True)
            open(os.path.join(loaded, str(os.getpid())), "a").close()
    except Exception:
        pass
    try:
        _capture["folder"] = capture_dir
        # a version's server: its replays are kept by the bench itself, its other runs by nobody
        inactive = "CI" if os.environ.get("CI") else "a version's server" if os.environ.get("GBENCH_STORE_SEEDS") else None
        if inactive:
            _write_status("load", inactive=inactive, cwd=os.getcwd())
            return False
        atexit.register(lambda: _capture["file_started"] and _write_status("exit", calls=_counts["captured"]))
        _write_status("load", runtime="python " + sys.version.split()[0], cwd=os.getcwd(), argv=sys.argv[:2])
        _capture["on"] = True
    except Exception as error:
        _write_status("load", inactive=f"hook error: {error!r}", cwd=os.getcwd())
    return _capture["on"]


def _make_capture_folder(capture_dir):
    """Windows gets no mode: Python 3.13 turns one into an ACL that locks the folder's own user out."""
    if sys.platform == "win32":
        os.makedirs(capture_dir, exist_ok=True)
    else:
        os.makedirs(capture_dir, mode=0o700, exist_ok=True)


def _is_model_call(host, path):
    """Host and path of a model API call: api.anthropic.com, or any host whose path ends in /v1/messages."""
    return host == "api.anthropic.com" or path.endswith("/v1/messages")


def _allowlisted(pairs, allowed):
    return {name.lower(): (value if allowed.match(name) else "[redacted]") for name, value in pairs}


_invoke_ids_weak = weakref.WeakKeyDictionary()
_invoke_ids = {}  # id() of a per-invoke object -> uuid, for objects that take no weak reference


def _root_run_id(configurable):
    """One id per in-process invoke: LangGraph shares one runtime control object across every task of an invoke (an internal, so a missing one leaves the tag out)."""
    marker = getattr(configurable.get("__pregel_runtime"), "control", None)
    if marker is None:
        return None
    try:
        return _invoke_ids_weak.setdefault(marker, str(uuid.uuid4()))
    except TypeError:
        return _invoke_ids.setdefault(id(marker), str(uuid.uuid4()))


# The same rule as callLabelsOf in packages/langgraph/chat-events: LangChain's own names and tags left out; a run named
# by its model's class (ChatAnthropic, CachedChatAnthropic) carries no label (FIX10 NEW-13).
_DEFAULT_NAME = re.compile(
    r"^(?=[A-Z])[A-Za-z0-9]*(Chat|Runnable|Fake|Anthropic|OpenAI|Ollama|Bedrock|Gemini|VertexAI|Mistral|Groq|Cohere)[A-Za-z0-9]*$"
)
_INTERNAL_TAG = re.compile(r"^(seq:|langsmith:|graph:step:|langgraph:|map:key:|__)")


def _call_labels(config):
    """A model call's labels, in order: its run name (a class's name left out), its metadata's label, its tags."""
    labels = []
    name = config.get("run_name")
    if isinstance(name, str) and name.strip() and not _DEFAULT_NAME.search(name.strip()):
        labels.append(name.strip())
    label = (config.get("metadata") or {}).get("label")
    if isinstance(label, str) and label.strip():
        labels.append(label.strip())
    for tag in config.get("tags") or []:
        if isinstance(tag, str) and tag.strip() and not _INTERNAL_TAG.search(tag):
            labels.append(tag.strip())
    seen = []
    for label in labels:
        if label not in seen:
            seen.append(label)
    return seen[:8] or None


# The chat model's own start (FIX10 NEW-13): its tags and metadata (set at construction, bind_tools, with_structured_output)
# reach only LangChain's callbacks, never the node's config; a configure hook adds a handler that keeps them for the
# HTTP call that follows in the same context.
_model_start_labels = contextvars.ContextVar("graph_bench_model_start_labels", default=None)
_model_start_hook = {"installed": False}


def _install_model_start_hook():
    """Register the handler with langchain_core's configure hooks, once, when langchain_core is there."""
    if _model_start_hook["installed"] or "langchain_core.tracers.context" not in sys.modules:
        return
    _model_start_hook["installed"] = True
    try:
        from langchain_core.callbacks.base import BaseCallbackHandler
        from langchain_core.tracers.context import register_configure_hook

        class ModelStartLabels(BaseCallbackHandler):
            run_inline = True

            def on_chat_model_start(self, serialized, messages, *, run_id, tags=None, metadata=None, **kwargs):
                _model_start_labels.set(_call_labels({"run_name": kwargs.get("name"), "tags": tags, "metadata": metadata}))

        handler = contextvars.ContextVar("graph_bench_model_start_handler", default=ModelStartLabels())
        register_configure_hook(handler, True)
    except Exception as error:
        _write_status("hook_error", where="model start labels", error=repr(error))


def _labels_of(config):
    """The call's labels: its chat model's start first, then its node's config, each once."""
    labels = (_model_start_labels.get() or []) + (_call_labels(config) or [])
    seen = []
    for label in labels:
        if label not in seen:
            seen.append(label)
    return seen[:8] or None


def _langgraph_tags():
    """The running node's RunnableConfig, read only when LangGraph is already loaded in this process."""
    if "langgraph.config" not in sys.modules:
        return {}
    try:
        from langgraph.config import get_config

        config = get_config()
        configurable, metadata = config.get("configurable") or {}, config.get("metadata") or {}
        return {
            "thread_id": configurable.get("thread_id") or metadata.get("thread_id"),
            "run_id": metadata.get("run_id") or configurable.get("run_id"),
            "assistant_id": metadata.get("assistant_id") or configurable.get("assistant_id"),
            "node": metadata.get("langgraph_node"),
            "checkpoint_ns": configurable.get("checkpoint_ns") or metadata.get("langgraph_checkpoint_ns"),
            "task_id": configurable.get("__pregel_task_id"),
            "step": metadata.get("langgraph_step"),
            "root_run_id": _root_run_id(configurable),
            "graph_id": metadata.get("graph_id"),
            "labels": _labels_of(config),
        }
    except Exception:
        return {}


def _b64(data):
    return base64.b64encode(data).decode()


def _inside_graph_run(tags):
    """A call inside a LangGraph run: its config names the node or the task (a call outside any run carries none)."""
    return bool(tags.get("node") or tags.get("task_id") or tags.get("thread_id") or tags.get("run_id"))


class CallRecord:
    """One model call's lines: start, request_body, response, chunk..., done. Each is written as soon as it is known."""

    def __init__(self, layer, request, tags):
        _counts["seen"] += 1
        self.id = f"{os.getpid()}-{_counts['seen']}"
        with _write_lock:
            self.file = _todays_file()  # its lines all go to the file it began in
        self.finished = False
        request_headers = _allowlisted(request.headers.items(), KEPT_REQUEST_HEADER)
        if not _counts["first_call_announced"]:
            _counts["first_call_announced"] = True
            _write_status("first_call", layer=layer)
        try:
            retry = int(request_headers.get("x-stainless-retry-count", 0))
        except ValueError:
            retry = 0
        _write_line(
            {
                "type": "start",
                "id": self.id,
                "layer": layer,
                "method": request.method,
                "host": request.url.netloc.decode() if isinstance(request.url.netloc, bytes) else str(request.url.netloc),
                "path": request.url.path,
                "request_headers": request_headers,
                "retry": retry,
                **tags,
            },
            self.file,
        )
        try:
            _write_line({"type": "request_body", "id": self.id, "b64": _b64(request.content)}, self.file)
        except Exception:
            pass  # a streamed request body that was not read: not recorded

    def response(self, response):
        headers = [(k, v) for k, v in response.headers.items() if k.lower() != "set-cookie"]
        _write_line(
            {
                "type": "response",
                "id": self.id,
                "status": response.status_code,
                "response_headers": _allowlisted(headers, KEPT_RESPONSE_HEADER),
            },
            self.file,
        )

    def chunk(self, data):
        try:
            _write_line({"type": "chunk", "id": self.id, "b64": _b64(bytes(data))}, self.file)
        except Exception:
            pass

    def done(self, error=None):
        if self.finished:
            return
        self.finished = True
        _counts["captured"] += 1
        _write_line({"type": "done", "id": self.id, **({"error": repr(error)[:500]} if error is not None else {})}, self.file)


def _tee_stream(httpx, record, stream, is_async):
    """Chunks pass through unchanged; their raw (still content-encoded) bytes go to the record."""
    if is_async:

        class RecordingStream(httpx.AsyncByteStream):
            async def __aiter__(self):
                try:
                    async for piece in stream:
                        record.chunk(piece)
                        yield piece
                    record.done()
                except BaseException as error:
                    record.done(error)
                    raise

            async def aclose(self):
                try:
                    await stream.aclose()
                finally:
                    record.done()

    else:

        class RecordingStream(httpx.SyncByteStream):
            def __iter__(self):
                try:
                    for piece in stream:
                        record.chunk(piece)
                        yield piece
                    record.done()
                except BaseException as error:
                    record.done(error)
                    raise

            def close(self):
                try:
                    stream.close()
                finally:
                    record.done()

    return RecordingStream()


def _patch_transports(httpx):
    original_sync, original_async = httpx.HTTPTransport.handle_request, httpx.AsyncHTTPTransport.handle_async_request

    def start_record(request):
        try:
            if _is_model_call(request.url.host, request.url.path) and _capture_is_on():
                tags = _langgraph_tags()
                if _inside_graph_run(tags):
                    return CallRecord(httpx.__name__, request, tags)
        except Exception as error:
            _write_status("hook_error", where="model call, request", error=repr(error))
        return None

    def attach(record, response, is_async):
        try:
            record.response(response)
            response.stream = _tee_stream(httpx, record, response.stream, is_async)
        except Exception as error:
            _write_status("hook_error", where="model call, response", error=repr(error))

    def handle_request(self, request):
        record = start_record(request)
        try:
            response = original_sync(self, request)
        except BaseException as error:
            if record:
                record.done(error)
            raise
        if record:
            attach(record, response, False)
        return response

    async def handle_async_request(self, request):
        record = start_record(request)
        try:
            response = await original_async(self, request)
        except BaseException as error:
            if record:
                record.done(error)
            raise
        if record:
            attach(record, response, True)
        return response

    httpx.HTTPTransport.handle_request = handle_request
    httpx.AsyncHTTPTransport.handle_async_request = handle_async_request


def _patch_when_imported(library_name, patch=None):
    """Patch the library right after its first import, or now when it is already imported."""
    patch = patch or _patch_transports
    if library_name in sys.modules:
        patch(sys.modules[library_name])
        return

    class PatchAfterImport(importlib.abc.MetaPathFinder):
        def find_spec(self, name, path, target=None):
            if name != library_name:
                return None
            sys.meta_path.remove(self)
            spec = importlib.util.find_spec(name)
            if spec is None or spec.loader is None:
                return spec
            real_exec = spec.loader.exec_module

            def exec_then_patch(module):
                real_exec(module)
                try:
                    patch(module)
                except Exception as error:
                    _write_status("hook_error", where=f"patch of {library_name}", error=repr(error))

            spec.loader.exec_module = exec_then_patch
            return spec

    sys.meta_path.insert(0, PatchAfterImport())


def _audit(event, args):
    """A model call through http.client (urllib, requests) never touches httpx: say so, once."""
    try:
        if (
            event == "http.client.send"
            and not _counts["bypass_announced"]
            and re.match(rb"(POST|PUT) \S*/v1/messages[ ?]", args[1][:300])
            and _capture_is_on()
            and _inside_graph_run(_langgraph_tags())
        ):
            _counts["bypass_announced"] = True
            # a graph's call: the file starts for it
            _write_line({"type": "status", "phase": "bypass", "reason": "model call through http.client, not captured"})
    except Exception:
        pass


_structures_told = set()


def _tell_structure(graph, name):
    """The `graph_structure` line: the definition as LangGraph draws it, its subgraphs' insides and without."""
    try:
        drawn = {form: graph.get_graph(xray=form == "xray").to_json() for form in ("xray", "flat")}
        _write_line({"type": "graph_structure", "graph": name, **drawn})
    except Exception as error:
        _write_status("hook_error", where="graph structure", graph=name, error=repr(error))


def _structure_due(graph, config):
    """Once per process and graph, for a run no server started: drawn on a thread beside the run, which never waits for it."""
    try:
        if not _capture_is_on():
            return
        given = {**(getattr(graph, "config", None) or {}), **(config or {})}
        metadata, configurable = given.get("metadata") or {}, given.get("configurable") or {}
        if metadata.get("run_id") or configurable.get("run_id"):
            return
        outer = _langgraph_tags()
        # a subgraph running as a node of its parent is drawn inside it: only a graph named apart is its own
        if (outer.get("node") or "__pregel_task_id" in configurable) and metadata.get("graph_id") in (None, outer.get("graph_id")):
            return
        name = metadata.get("graph_id") or graph.name
        if name not in _structures_told:
            _structures_told.add(name)
            threading.Thread(target=_tell_structure, args=(graph, name)).start()
    except Exception as error:
        _write_status("hook_error", where="graph structure", error=repr(error))


def _patch_pregel(module):
    def telling(original):
        @functools.wraps(original)
        def stream(self, input, config=None, *args, **kwargs):
            _structure_due(self, config)
            return original(self, input, config, *args, **kwargs)

        return stream

    for method in ("stream", "astream"):
        setattr(module.Pregel, method, telling(getattr(module.Pregel, method)))


def _install():
    for library_name in HTTP_LIBRARIES:
        _patch_when_imported(library_name)
    _patch_when_imported("langgraph.pregel", _patch_pregel)
    _patch_when_imported("langchain_core.tracers.context", lambda _module: _install_model_start_hook())
    sys.addaudithook(_audit)
    _capture_is_on()  # the variable already set at load (a shell's export): the capture starts now, `load` line included


_install()
