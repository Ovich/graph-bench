"""store: the Python store graph (verifier kit, T136b), after intake_js.

It searches the shared ``documents`` namespace for the user's CV, reads their soft skills, runs a nested graph inside a
node that writes a note, then writes and deletes profile items. On the server's store; no model call, so it runs on the
stand-in at $0.

The Python capture hook records model calls only, never store calls (store capture is the Node hook's): this graph is
how a verifier sees what gbench says of a Python graph's store.
"""

from __future__ import annotations

from typing import Annotated, Any, Dict, List

from langgraph.config import get_store
from langgraph.graph import END, START, StateGraph
from typing_extensions import TypedDict


def added(held: List[str], new: List[str]) -> List[str]:
    """Append the new notes after the held ones."""
    return [*held, *new]


class StoreRun(TypedDict, total=False):
    """The run's input and what it notes."""

    userId: str
    notes: Annotated[List[str], added]


def profile_note(state: StoreRun) -> Dict[str, Any]:
    """Write the nested graph's one note under the user's profile."""
    get_store().put(("profile", state.get("userId", "u1")), "note", {"text": "read the CV"})
    return {"notes": ["profile note written"]}


profile_reading = (
    StateGraph(StoreRun)
    .add_node("profile_note", profile_note)
    .add_edge(START, "profile_note")
    .add_edge("profile_note", END)
    .compile(name="dev_store_profile_py")
)


def document_read(state: StoreRun) -> Dict[str, Any]:
    """Search the shared namespace for the user's CV, and get their soft skills."""
    store = get_store()
    user = state.get("userId", "u1")
    cvs = store.search(("documents",), filter={"owner": user, "kind": "cv"}, limit=5)
    skills = store.get(("soft_skills", user), "list")
    return {"notes": [f"{len(cvs)} cv, skills {'found' if skills else 'nothing'}"]}


def profile_read(state: StoreRun) -> Dict[str, Any]:
    """Invoke the nested graph inside the node: its put is the nested one."""
    read = profile_reading.invoke({"userId": state.get("userId", "u1")})
    return {"notes": read["notes"]}


def profile_written(state: StoreRun) -> Dict[str, Any]:
    """Put the result, then delete an earlier write."""
    store = get_store()
    user = state.get("userId", "u1")
    store.put(("profile_writes", user), "w-2", {"field": "result", "text": "Cut picking errors"})
    store.delete(("profile_writes", user), "w-0")
    return {"notes": ["profile written"]}


graph = (
    StateGraph(StoreRun)
    .add_node("document_read", document_read)
    .add_node("profile_read", profile_read)
    .add_node("profile_written", profile_written)
    .add_edge(START, "document_read")
    .add_edge("document_read", "profile_read")
    .add_edge("profile_read", "profile_written")
    .add_edge("profile_written", END)
    .compile(name="dev_store_py")
)
