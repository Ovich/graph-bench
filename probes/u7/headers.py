# /// script
# requires-python = ">=3.11"
# dependencies = ["langchain-anthropic", "langchain-core", "anthropic"]
# ///
"""U7, Python: what LangChain's ChatAnthropic sends (anthropic-version, anthropic-beta), per variant.
Variants in PROBE_VARIANTS (comma-separated), model in PROBE_MODEL."""
import os

import anthropic
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage

MODEL = os.environ.get("PROBE_MODEL", "claude-haiku-5-5")
VARIANTS = os.environ.get("PROBE_VARIANTS", "plain,stream,betas,thinking,cache").split(",")
CACHED_SYSTEM = SystemMessage(content=[{"type": "text", "text": "You answer in one short sentence.", "cache_control": {"type": "ephemeral"}}])
ASK = [HumanMessage("Name one colour.")]


def model_for(variant: str) -> ChatAnthropic:
    if variant == "betas":
        return ChatAnthropic(model=MODEL, max_tokens=64, betas=["interleaved-thinking-2025-05-14"])
    if variant == "thinking":
        return ChatAnthropic(model=MODEL, max_tokens=2048, thinking={"type": "enabled", "budget_tokens": 1024})
    return ChatAnthropic(model=MODEL, max_tokens=64)


for variant in VARIANTS:
    chat = model_for(variant).with_config(run_name=f"py-{variant}")
    if variant == "sdk":
        anthropic.Anthropic().messages.create(model=MODEL, max_tokens=64, messages=[{"role": "user", "content": "Name one colour."}])
    elif variant == "stream":
        for _ in chat.stream(ASK):
            pass
    elif variant == "cache":
        chat.invoke([CACHED_SYSTEM, *ASK])
    else:
        chat.invoke(ASK)
    print(f"py {variant} done")
