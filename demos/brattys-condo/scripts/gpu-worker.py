#!/usr/bin/env python3
"""Bridge authenticated hosted demo questions to the 4090's private local API."""
import argparse
import fcntl
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


http = urllib.request.build_opener(NoRedirect())


def request(url, token=None, payload=None, timeout=10):
    headers = {"accept": "application/json"}
    if token:
        headers["authorization"] = f"Bearer {token}"
    data = None
    if payload is not None:
        headers["content-type"] = "application/json"
        data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with http.open(req, timeout=timeout) as res:
            raw = res.read(1_000_001)
            if len(raw) > 1_000_000:
                raise ValueError("response too large")
            return res.status, json.loads(raw) if raw and res.headers.get_content_type() == "application/json" else None
    except urllib.error.HTTPError as error:
        return error.code, None


def heartbeat(host, token, claim, stop):
    while not stop.wait(20):
        try:
            status, _ = request(f"{host}/api/gpu/heartbeat", token, claim, timeout=10)
            if status == 404:
                return
        except (OSError, ValueError):
            pass


def run(args):
    broker_token = args.broker_token.read_text().strip()
    local_token = args.local_token.read_text().strip()
    if not broker_token or not local_token:
        raise ValueError("Missing worker credentials")
    delay = 2
    while True:
        try:
            status, _ = request(f"{args.local}/health", timeout=5)
            if status != 200:
                raise RuntimeError("local API unavailable")
            status, work = request(f"{args.host}/api/gpu/work", broker_token, {}, timeout=30)
            if status == 204:
                delay = 2
                continue
            if status != 200 or not isinstance(work, dict):
                raise RuntimeError(f"broker status {status}")
            delay = 2
            print("Received demo request", flush=True)
            claim = {"job": work["job"], "claim": work["claim"]}
            stop = threading.Event()
            pulse = threading.Thread(target=heartbeat, args=(args.host, broker_token, claim, stop), daemon=True)
            pulse.start()
            try:
                route = {"grace": "/api/grace", "desk": "/api/desk", "read": "/api/read", "speech": "/api/speech"}[work["kind"]]
                status, answer = request(f"{args.local}{route}", local_token, work["payload"], timeout=450)
                if status != 200 or not isinstance(answer, dict):
                    raise RuntimeError("local model unavailable")
                reply = {"status": 200, "body": answer}
            except (OSError, ValueError, RuntimeError, KeyError):
                reply = {"status": 503, "body": {"error": "The private GPU did not answer. Please try again."}}
            result = {**claim, "reply": reply}
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                try:
                    status, _ = request(f"{args.host}/api/gpu/result", broker_token, result, timeout=15)
                    if status in (200, 404):
                        break
                except (OSError, ValueError):
                    pass
                time.sleep(2)
            stop.set()
            pulse.join(timeout=12)
            print(f"Demo request finished (local status {reply['status']})", flush=True)
        except (OSError, ValueError, RuntimeError, KeyError) as error:
            # Avoid including response contents, questions, documents, or credentials in logs.
            print(f"Worker reconnecting ({type(error).__name__})", flush=True)
            time.sleep(delay)
            delay = min(delay * 2, 30)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True)
    parser.add_argument("--local", default="http://127.0.0.1:8792")
    parser.add_argument("--broker-token", required=True, type=Path)
    parser.add_argument("--local-token", required=True, type=Path)
    parser.add_argument("--lock", required=True, type=Path)
    args = parser.parse_args()
    if not args.host.startswith("https://") or args.local != "http://127.0.0.1:8792":
        parser.error("Use hosted HTTPS and the loopback GPU proxy")
    os.umask(0o077)
    with args.lock.open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 1
        run(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
