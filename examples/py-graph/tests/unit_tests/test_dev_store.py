"""dev_store_py (T136b): its search, get, nested put, put and delete, on an in-memory store as the server's."""

import sys
from pathlib import Path

from langgraph.store.memory import InMemoryStore

# the dev graphs are served by module path (`src.dev.store:graph`), from the example's folder
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from src.dev.store import graph  # noqa: E402


def test_store_graph_reads_writes_and_deletes() -> None:
    store = InMemoryStore()
    store.put(("documents",), "cv-1", {"owner": "u1", "kind": "cv", "text": "a CV"})
    store.put(("soft_skills", "u1"), "list", {"items": ["listening"]})
    store.put(("profile_writes", "u1"), "w-0", {"text": "old"})
    served = graph.builder.compile(store=store, name="dev_store_py")
    out = served.invoke({"userId": "u1"})
    assert out["notes"] == ["1 cv, skills found", "profile note written", "profile written"]
    assert store.get(("profile", "u1"), "note").value == {"text": "read the CV"}
    assert store.get(("profile_writes", "u1"), "w-2").value["text"] == "Cut picking errors"
    assert store.get(("profile_writes", "u1"), "w-0") is None
