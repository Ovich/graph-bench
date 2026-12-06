"""client: custom stream events out (text, step with progress, a change matching a channel, one matching none, desk) and an interrupt."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List

from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt
from typing_extensions import TypedDict

from .fixtures import load

FIXTURE = load("client")


class Desk(TypedDict, total=False):
    """The run's channels: the notes the client is told about, and what was published."""

    ask: str
    notesList: Annotated[List[Dict[str, Any]], operator.add]
    published: str


def reply(state: Desk) -> Dict[str, Any]:
    """Stream the reply as text fragments."""
    write = get_stream_writer()
    for fragment in FIXTURE["reply"]:
        write({"kind": "text", "text": fragment})
    return {}


def work(state: Desk) -> Dict[str, Any]:
    """Steps with progress then a result, a change that matches ``notesList``, one that matches nothing, desk status."""
    write = get_stream_writer()
    write(FIXTURE["desk"][0])
    steps = FIXTURE["steps"]
    for at, step in enumerate(steps, start=1):
        write({"kind": "step", "label": step["label"], "progress": {"at": at, "of": len(steps), "item": step["item"]}})
    write({"kind": "step", "label": "read the notes", "result": f"{len(steps)} notes read"})
    write({"kind": "change", "change": {"kind": "notes.list", "items": FIXTURE["notes"]}})
    write(FIXTURE["unwritten_change"])
    write(FIXTURE["desk"][1])
    return {"notesList": FIXTURE["notes"]}


def ask(state: Desk) -> Dict[str, Any]:
    """Wait for the person: an interrupt, answered by a resume."""
    return {"published": str(interrupt(FIXTURE["question"]))}


graph = (
    StateGraph(Desk)
    .add_node(reply)
    .add_node(work)
    .add_node(ask)
    .add_edge(START, "reply")
    .add_edge("reply", "work")
    .add_edge("work", "ask")
    .add_edge("ask", END)
    .compile(name="dev_client_py")
)
