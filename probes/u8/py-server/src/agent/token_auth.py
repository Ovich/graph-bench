"""U8's server auth: LangGraph custom auth admitting one bearer token (a probe's, not a secret)."""

from langgraph_sdk import Auth

PROBE_TOKEN = "probe-token"
auth = Auth()


@auth.authenticate
async def authenticate(authorization: str | None) -> str:
    """Admit the probe's bearer token; refuse anything else with 401."""
    if authorization != f"Bearer {PROBE_TOKEN}":
        raise Auth.exceptions.HTTPException(status_code=401, detail="probe: bearer token required")
    return "probe-user"
