"""Serve TeleGlass and retrieve a single public preview for a validated link."""
import json
import os
import subprocess
import sys
from collections import OrderedDict, deque
from http.client import HTTPException
from pathlib import Path
from threading import BoundedSemaphore, Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from flask import Flask, Response, jsonify, request
from waitress import serve

from bot import BAD_LINK, NO_POST, parse_link

ROOT = Path(__file__).resolve().parent
app = Flask(__name__, static_folder="docs", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 4096
PAGES_ORIGIN = os.getenv("PAGES_ORIGIN", "https://nishikiken.github.io").rstrip("/")
MAX_BYTES = 512 * 1024
CACHE_TTL = 60
BUSY = "Много запросов. Подождите минуту и повторите."
UNAVAILABLE = "Не удалось получить ответ от Telegram. Попробуйте позже."
cache = OrderedDict()
recent = deque()
lock = Lock()
slots = BoundedSemaphore(3)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_preview(url):
    req = Request(url + "?embed=1", headers={
        "User-Agent": "TeleGlass/1.0 (public post preview)", "Accept": "text/html"
    })
    with build_opener(NoRedirect).open(req, timeout=8) as r:
        if r.status != 200 or r.headers.get_content_type() != "text/html":
            raise ValueError(NO_POST)
        data = r.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("Пост слишком большой для предпросмотра.")
        return data.decode("utf-8", errors="replace")


def run_worker(url, html):
    # No shell and no user-controlled command arguments. Don't propagate
    # provider credentials or network settings to the offline parser.
    result = subprocess.run(
        [sys.executable, "-I", "-B", str(ROOT / "bot.py")],
        input=json.dumps({"url": url, "html": html}, ensure_ascii=False).encode(),
        env={k: os.environ[k] for k in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LANG")
             if k in os.environ},
        capture_output=True, timeout=6, check=True, cwd=ROOT
    )
    data = json.loads(result.stdout)
    if "error" in data:
        raise ValueError(data["error"])
    return data


@app.after_request
def headers(r):
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["X-Frame-Options"] = "DENY"
    if request.path.startswith("/api/"):
        r.headers["Cache-Control"] = "no-store"
        if PAGES_ORIGIN and request.headers.get("Origin") == PAGES_ORIGIN:
            r.headers["Access-Control-Allow-Origin"] = PAGES_ORIGIN
            r.headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
            r.headers["Access-Control-Allow-Headers"] = "Content-Type"
            r.headers.add("Vary", "Origin")
    return r


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/runtime.js")
def runtime():
    return Response("window.TELEGLASS_API = location.origin;", mimetype="text/javascript",
                    headers={"Cache-Control": "no-store"})


@app.get("/api/health")
def health():
    return jsonify(ok=True, mode="preview")


@app.errorhandler(413)
def too_large(_):
    return jsonify(error=BAD_LINK), 413


@app.post("/api/post")
def post():
    body = request.get_json(silent=True)
    try:
        channel, number = parse_link(body.get("url") if isinstance(body, dict) else None)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    url = f"https://t.me/{channel}/{number}"
    with lock:
        now = monotonic()
        if url in cache and now - cache[url][0] < CACHE_TTL:
            return jsonify(cache[url][1])
        while recent and now - recent[0] >= 60:
            recent.popleft()
        if len(recent) >= 40 or not slots.acquire(blocking=False):
            return jsonify(error=BUSY), 429
        recent.append(now)
    try:
        data = run_worker(url, read_preview(url))
    except HTTPError as exc:
        exc.close()
        if exc.code == 429:
            return jsonify(error=BUSY), 429
        if exc.code < 500:
            return jsonify(error=NO_POST), 404
        return jsonify(error=UNAVAILABLE), 502
    except (URLError, HTTPException, TimeoutError, ConnectionError):
        return jsonify(error=UNAVAILABLE), 502
    except ValueError as exc:
        return jsonify(error=str(exc)), 404
    except (subprocess.SubprocessError, OSError):
        return jsonify(error="Не удалось обработать пост. Повторите попытку."), 503
    finally:
        slots.release()
    with lock:
        cache[url] = (monotonic(), data)
        cache.move_to_end(url)
        while len(cache) > 200:
            cache.popitem(last=False)
    return jsonify(data)


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8787"))
    print(f"TeleGlass   http://{host}:{port}", flush=True)
    serve(app, host=host, port=port, threads=6, max_request_body_size=16384,
          channel_timeout=35, expose_tracebacks=False)
