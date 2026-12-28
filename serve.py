#!/usr/bin/env python3
"""Local server for Névé Motion: the page, and byte ranges of the packs it ships with.

    python serve.py            # http://127.0.0.1:8780/

Everything else is read by the page itself from public Hugging Face datasets. Standard library only."""
from __future__ import annotations

import argparse
import json
import os
import re
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_RANGE = 32 * 1024 * 1024
ROOT = Path(__file__).resolve().parent / "web"


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    osm = None
    regions = None
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, status, body, ctype="application/json", **extra):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in extra.items():
            self.send_header(k.replace("_", "-"), v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def error(self, status, text):
        self.reply(status, json.dumps({"error": text}).encode())

    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]").lower()
        if host not in ("127.0.0.1", "localhost", "::1"):
            return self.error(403, "local address only")
        m = re.fullmatch(r"bytes=(\d+)-(\d+)", (self.headers.get("Range") or "").strip())
        span = (int(m[1]), int(m[2])) if m else None
        if span and not 0 <= span[1] - span[0] < MAX_RANGE:
            return self.error(416, "range too large")
        try:
            if self.regions and path.startswith("/regions/"):
                name = path[len("/regions/"):]
                if not re.fullmatch(r"index\.json|region-[a-z0-9-]{1,56}/(route\.json|osm\.json|ground\.bin)", name):
                    return self.error(404, "unknown regional file")
                f = (self.regions / name).resolve()
                if not f.is_relative_to(self.regions) or not f.is_file():
                    return self.error(404, "region missing")
                return self.reply(200, f.read_bytes(), self.guess_type(str(f)))
            if path == "/LICENSE":
                return self.reply(200, (ROOT.parent / "LICENSE").read_bytes(), "text/plain; charset=utf-8")
            if path == "/osm/england.pmtiles":
                return self.local(self.osm, span)
            if path.startswith("/data/") and span:
                f = (ROOT / path[1:]).resolve()
                return self.local(f if f.is_relative_to((ROOT / "data").resolve()) else None, span)
        except (BrokenPipeError, ConnectionResetError):
            return None
        return super().do_GET()

    do_HEAD = do_GET

    def local(self, f, span):
        if f is None or not f.is_file():
            return self.error(404, "not here")
        size = f.stat().st_size
        if not span or span[0] >= size:
            return self.error(416, "send a byte range")
        a, b = span[0], min(span[1], size - 1)
        with f.open("rb") as s:
            s.seek(a)
            body = s.read(b - a + 1)
        self.reply(206, body, "application/octet-stream", Content_Range=f"bytes {a}-{b}/{size}", ETag=f'"{size}"')


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--osm", type=Path, default=os.environ.get("NEVE_MOTION_OSM") or os.environ.get("NEVE_RIDE_OSM"),
                    help="a local map in PMTiles format, for when MAP.repo is null in web/js/io.js")
    ap.add_argument("--regions", type=Path, help="serve generated regional packs from this directory")
    a = ap.parse_args()
    Handler.regions = a.regions.resolve() if a.regions else None
    Handler.osm = Path(a.osm) if a.osm else None
    ThreadingHTTPServer.request_queue_size = 128
    ThreadingHTTPServer.daemon_threads = True
    print(f"Névé Motion: http://127.0.0.1:{a.port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
