"""Outbound-only authenticated relay. Never receives website credentials."""
import json
import os
import socket
import time
import urllib.error
import urllib.request
import re
from pathlib import Path

ENDPOINT = "https://channel-desk-61xl.vercel.app/api/oracle-browser"
SOCKET = "/run/channeldesk-browser/public.sock"
MAX_RESULT = 1300000
IDLE_POLL_SECONDS = 60
BUSY_POLL_SECONDS = 5
MAX_BACKOFF_SECONDS = 300
SOCKET_TIMEOUT_SECONDS = 90
HTTP_TIMEOUT_SECONDS = 15
PATHS = {"/", "/login", "/groups", "/planner", "/connections"}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def post(token, payload):
    request = urllib.request.Request(ENDPOINT, data=json.dumps(payload).encode(),
        headers={"Authorization": "Bearer "+token, "Content-Type": "application/json"}, method="POST")
    with urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect()).open(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
        raw = response.read(MAX_RESULT + 1)
        if len(raw) > MAX_RESULT:
            raise ValueError("oversize response")
        return json.loads(raw)

def run_job(request):
    if not isinstance(request,dict) or set(request)!={"path","viewport","scrollY"}:
        raise ValueError("invalid inspection")
    if request["path"] not in PATHS or request["viewport"] not in {"desktop","mobile"} or type(request["scrollY"]) is not int or not 0<=request["scrollY"]<=4000:
        raise ValueError("invalid inspection")
    message={"action":"public_inspect","url":"https://channel-desk-61xl.vercel.app"+request["path"],"viewport":request["viewport"],"scrollY":request["scrollY"]}
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(SOCKET_TIMEOUT_SECONDS)
        conn.connect(SOCKET)
        conn.sendall(json.dumps(message).encode()+b"\n")
        with conn.makefile("rb") as reader:
            raw=reader.readline(MAX_RESULT+1)
            if len(raw)>MAX_RESULT or not raw.endswith(b"\n"):
                return {"ok":False,"error":"response_too_large"}
            result=json.loads(raw)
    if len(result.get("screenshotJpegBase64",""))>1200000:
        return {"ok":False,"error":"response_too_large"}
    return result

def main():
    credential_dir=os.environ.get("CREDENTIALS_DIRECTORY","")
    if not credential_dir:
        raise SystemExit("Relay credential not configured")
    token=(Path(credential_dir)/"relay-token").read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}",token):
        raise SystemExit("Relay token not configured")
    delay = IDLE_POLL_SECONDS
    failures = 0
    while True:
        try:
            job=post(token,{"action":"claim"}).get("job")
            if job:
                try:
                    result=run_job(job["request"])
                except Exception:
                    result={"ok":False,"error":"relay_failed"}
                post(token,{"action":"finish","id":job["id"],"leaseToken":job["leaseToken"],"result":result})
            failures = 0
            delay = BUSY_POLL_SECONDS if job else IDLE_POLL_SECONDS
        except Exception:
            # No raw URLs, secrets, results, or request bodies in logs.
            failures = min(failures + 1, 8)
            delay = min(MAX_BACKOFF_SECONDS, IDLE_POLL_SECONDS * 2 ** (failures - 1))
            print("Relay operation unavailable; will retry polling",flush=True)
        time.sleep(delay)

if __name__=="__main__":
    main()
