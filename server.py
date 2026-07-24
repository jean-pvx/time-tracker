#!/usr/bin/env python3
import http.server, json, os, pathlib, signal, sys
from datetime import datetime
from zoneinfo import ZoneInfo

BRUSSELS_TZ = ZoneInfo('Europe/Brussels')

def is_work_hours():
    now = datetime.now(BRUSSELS_TZ)
    return 9 <= now.hour < 18

PORT        = 7734
BREAK_HOURS = 1
DATA_FILE   = pathlib.Path.home() / '.timetracker' / 'data.json'
BASE_DIR    = pathlib.Path(__file__).parent
EMPTY       = {'projects': [], 'entries': []}


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_): pass

    def do_GET(self):
        if self.path in ('/', '/index.html'):
            self._send_file(BASE_DIR / 'index.html', 'text/html; charset=utf-8')
        elif self.path == '/logs.html':
            self._send_file(BASE_DIR / 'logs.html', 'text/html; charset=utf-8')
        elif self.path == '/api/data':
            data = json.loads(DATA_FILE.read_text()) if DATA_FILE.exists() else EMPTY
            self._send_json({**data, 'breakHours': BREAK_HOURS})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path == '/api/data':
            if not is_work_hours():
                self.send_error(403, 'Outside working hours (9:00–18:00 Brussels time)')
                return
            length = int(self.headers.get('Content-Length', 0))
            body   = self.rfile.read(length)
            try:
                data = json.loads(body)
                DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
                DATA_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False))
                self._send_json({'ok': True})
            except Exception as e:
                self.send_error(500, str(e))
        else:
            self.send_error(404)

    def _send_file(self, path, content_type):
        try:
            content = path.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.end_headers()
            self.wfile.write(content)
        except FileNotFoundError:
            self.send_error(404)

    def _send_json(self, obj):
        body = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    server = http.server.HTTPServer(('127.0.0.1', PORT), Handler)
    signal.signal(signal.SIGTERM, lambda *_: (server.server_close(), sys.exit(0)))
    server.serve_forever()
