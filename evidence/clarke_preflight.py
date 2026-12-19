"""Non-broadcasting Clarke preflight. Run with genlayer-py 0.19+."""
import json
import urllib.error
import urllib.request

from genlayer_py.abi import calldata
from genlayer_py.abi.transactions import serialize
from genlayer_py.contracts.utils import make_calldata_object

CLARKE = "https://rpc.clarke.genlayer.com"
BRADBURY = "https://rpc.bradbury.genlayer.com"
ZERO = "0x" + "00" * 20
CALLER = "0x" + "00" * 19 + "01"
REFERENCE = "0xdd85713cb9ea4f4a9ef242cb99aa3479fb50b9e3"
EXISTING_TX = "0xb442362ec357cc08a3d8d30b8b95d43484b9ab4f736b3307d74951c07eaa940f"

HEADER = '''# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
import genlayer as gl
'''
SEMANTIC = '''class Probe(gl.contract.Contract):
    def __init__(self, activity: str, expected: str):
        def judge():
            prompt = ("Rule: no speech audible to others during a quiet exam. "
                      "Classify the activity below as ALLOW if compatible, CONFLICT "
                      "if incompatible, or NEEDS_CLARIFICATION if the sound level "
                      "cannot be inferred. Return JSON with key verdict. Activity: " + activity)
            return gl.nondet.exec_prompt(prompt, response_format="json")["verdict"]
        def verify(result):
            return isinstance(result, gl.vm.Return) and result.calldata == judge()
        assert gl.vm.run_nondet(judge, verify) == expected
'''
FIXTURES = {
    "positive": ("People work individually and silently using muted laptops.", "ALLOW"),
    "negative": ("Spanish practice where attendees repeat phrases aloud.", "CONFLICT"),
    "clarification": ("Group workshop; format to be decided.", "NEEDS_CLARIFICATION"),
}


def rpc(url, method, argument):
    payload = {"jsonrpc": "2.0", "id": 1, "method": method, "params": [argument]}
    request = urllib.request.Request(
        url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=35) as response:
            return json.load(response)
    except (urllib.error.URLError, TimeoutError) as error:
        return {"transport_error": str(error)}


def encode(method=None, args=None):
    return calldata.encode(make_calldata_object(method=method, args=args or [], kwargs=None))


def simulate(url, body, args=None):
    data = serialize([(HEADER + body).encode(), encode(args=args), b"\x00"])
    response = rpc(url, "gen_call", {"type": "deploy", "from": CALLER, "to": ZERO, "data": data})
    result = response.get("result")
    if not isinstance(result, dict):
        return response
    return {key: result[key] for key in ("status", "stdout", "stderr") if key in result}


def finalized_reference():
    receipt = rpc(CLARKE, "gen_getTransactionReceipt", {"txId": EXISTING_TX})
    response = rpc(CLARKE, "gen_call", {
        "type": "read", "from": CALLER, "to": REFERENCE,
        "data": serialize([encode("active_route"), False]), "status": "finalized",
        "transaction_hash_variant": "latest-final",
    })
    result = response.get("result", {})
    if isinstance(result, dict) and result.get("status", {}).get("code") == 0:
        result = {
            "status": result["status"],
            "decoded": json.loads(calldata.decode(bytes.fromhex(result["data"].removeprefix("0x")))),
        }
    rec = receipt.get("result")
    if isinstance(rec, dict):
        rec = {key: rec.get(key) for key in ("recipient", "status", "statusName", "result", "txExecutionResultName")}
    return {"existing_transaction": EXISTING_TX, "receipt": rec or receipt, "view": result or response}


if __name__ == "__main__":
    deterministic = "class Control(gl.contract.Contract):\n    def __init__(self):\n        pass\n"
    minimal = ("class Control(gl.contract.Contract):\n    def __init__(self):\n"
               "        gl.eq_principle.strict_eq(lambda: gl.nondet.exec_prompt('Reply YES.'))\n")
    report = {
        "mode": "read-only RPC and leader-mode simulation; no state writes",
        "clarke_rpc": CLARKE,
        "reference": finalized_reference(),
        "deterministic_control": simulate(CLARKE, deterministic),
        "minimal_llm_control": simulate(CLARKE, minimal),
        "semantic": {
            name: {"expected": example[1], "observed_rpc": simulate(CLARKE, SEMANTIC, list(example))}
            for name, example in FIXTURES.items()
        },
        "bradbury_rpc": BRADBURY,
        "bradbury_positive": simulate(BRADBURY, SEMANTIC, list(FIXTURES["positive"])),
    }
    print(json.dumps(report, indent=2))
