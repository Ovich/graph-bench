"""A research flow for graph-bench's Calls tool (graph-bench-calls#D25).

``plan`` (one model call, unstreamed) -> ``fanout`` ``Send``s to ``research``, a compiled subgraph of one node
``think`` (one call each, in parallel, each writing one custom event ``{"researching": <part>}``) -> ``write`` (one
call) -> end. Each call carries a long system prompt of its own, marked ``cache_control``
(graph-bench-cost-cache#D9): ``plan`` 1 h, ``think`` 5 min (one text shared by both calls, so two parallel calls write
it twice), ``write`` 5 min; each holds the run's topic and this example's language, so two runs share a prefix only on
the same topic in Python. The model is built inside each node, so the graph lists with no key.
"""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send
from pydantic import BaseModel, Field
from typing_extensions import TypedDict

HAIKU_MODEL = "claude-haiku-5-5"
EXAMPLE_LANGUAGE = "Python"
# Each prompt's length: well over twice Haiku 5.5's minimum cacheable prompt (512 tokens), at characters / 4.
SYSTEM_PROMPT_MIN_CHARS = 12_000


def _system_prompt(role: str, topic: str) -> str:
    """A long system prompt of a node's own, holding the topic and the language, repeated to its size."""
    head = f'You are the {role} of a research written in {EXAMPLE_LANGUAGE} on the topic "{topic}".\n'
    rules = "\n".join(
        f'{index + 1}. As the {role} on "{topic}" ({EXAMPLE_LANGUAGE}), keep to what the topic asks; '
        "say each point once, plainly, with its reason."
        for index in range(12)
    )
    prompt = head
    while len(prompt) < SYSTEM_PROMPT_MIN_CHARS:
        prompt += rules + "\n"
    return prompt


def _marked_system(role: str, topic: str, ttl: str) -> SystemMessage:
    """The node's system prompt, marked for the cache with the given ttl ("5m" or "1h")."""
    return SystemMessage(
        content=[
            {
                "type": "text",
                "text": _system_prompt(role, topic),
                "cache_control": {"type": "ephemeral", "ttl": ttl},
            }
        ]
    )


def _model(**options: Any) -> ChatAnthropic:
    return ChatAnthropic(model=HAIKU_MODEL, max_tokens=256, **options)


def _text_of(content: Any) -> str:
    return content if isinstance(content, str) else str(content)


class ResearchInput(BaseModel):
    """What a research starts from."""

    topic: str = Field(default="graph-bench", description="What to research")
    fanout: int = Field(default=2, ge=1, description="How many parts are researched in parallel")


class ResearchState(TypedDict, total=False):
    """The research as it goes."""

    topic: str
    fanout: int
    outline: str
    notes: Annotated[List[str], operator.add]
    report: str


class PartState(TypedDict, total=False):
    """One part researched by the subgraph."""

    research_topic: str
    part: str
    notes: Annotated[List[str], operator.add]


async def think(state: PartState, config: RunnableConfig) -> Dict[str, Any]:
    """Research one part, saying which first."""
    get_stream_writer()({"researching": state["part"]})
    system = _marked_system("part researcher", state["research_topic"], "5m")
    reply = await _model().ainvoke([system, HumanMessage(f"Research this part: {state['part']}")], config)
    return {"notes": [_text_of(reply.content)]}


research = StateGraph(PartState).add_node(think).add_edge(START, "think").add_edge("think", END).compile()


async def plan(state: ResearchState, config: RunnableConfig) -> Dict[str, Any]:
    """Outline the parts, in one unstreamed call; the input's defaults fill what was not given."""
    given = ResearchInput.model_validate({key: state[key] for key in ResearchInput.model_fields if key in state})
    reply = await _model(disable_streaming=True).ainvoke(
        [_marked_system("planner", given.topic, "1h"), HumanMessage(f"Outline {given.fanout} parts of: {given.topic}")],
        config,
    )
    return {**given.model_dump(), "outline": _text_of(reply.content)}


def fan_out(state: ResearchState) -> List[Send]:
    """Send one ``research`` per part."""
    return [
        Send("research", {"research_topic": state["topic"], "part": f"{state['topic']} · part {index + 1}"})
        for index in range(state["fanout"])
    ]


async def write(state: ResearchState, config: RunnableConfig) -> Dict[str, Any]:
    """Write the report."""
    system = _marked_system("report writer", state["topic"], "5m")
    notes = "\n".join(state.get("notes", []))
    reply = await _model().ainvoke([system, HumanMessage(f"Notes:\n{notes}")], config)
    return {"report": _text_of(reply.content)}


graph = (
    StateGraph(ResearchState, input_schema=ResearchInput)
    .add_node(plan)
    .add_node("research", research)
    .add_node(write)
    .add_edge(START, "plan")
    .add_conditional_edges("plan", fan_out, ["research"])
    .add_edge("research", "write")
    .add_edge("write", END)
    .compile(name="research_py")
)
