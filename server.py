#!/usr/bin/env python3
import http.server, json, mimetypes, os, pathlib, signal, sys
from datetime import datetime, timezone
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
        if self.path == '/api/data':
            data = json.loads(DATA_FILE.read_text()) if DATA_FILE.exists() else EMPTY
            self._send_json({**data, 'breakHours': BREAK_HOURS})
            return

        rel = self.path.split('?', 1)[0].lstrip('/') or 'index.html'
        file_path = (BASE_DIR / rel).resolve()
        if BASE_DIR.resolve() not in (file_path, *file_path.parents) or not file_path.is_file():
            self.send_error(404)
            return

        content_type = mimetypes.guess_type(str(file_path))[0] or 'application/octet-stream'
        if content_type.startswith('text/') or content_type == 'application/javascript':
            content_type += '; charset=utf-8'
        self._send_file(file_path, content_type)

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
        elif self.path == '/api/note':
            # Notes annotate already-logged history, so they're not gated by work hours.
            length  = int(self.headers.get('Content-Length', 0))
            body    = self.rfile.read(length)
            try:
                payload = json.loads(body)
                data  = json.loads(DATA_FILE.read_text()) if DATA_FILE.exists() else dict(EMPTY)
                notes = data.setdefault('notes', {})
                key   = f"{payload['date']}_{payload['hour']}"
                text  = (payload.get('text') or '').strip()
                if text:
                    notes[key] = text
                else:
                    notes.pop(key, None)
                DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
                DATA_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False))
                self._send_json({'ok': True})
            except Exception as e:
                self.send_error(500, str(e))
        elif self.path == '/api/entry':
            # Sets/corrects the project for one hour slot — a retroactive fix,
            # so like notes, it isn't gated by work hours.
            length = int(self.headers.get('Content-Length', 0))
            body   = self.rfile.read(length)
            try:
                payload = json.loads(body)
                data    = json.loads(DATA_FILE.read_text()) if DATA_FILE.exists() else dict(EMPTY)
                entries = data.setdefault('entries', [])

                def brussels_date_hour(ts):
                    dt = datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone(BRUSSELS_TZ)
                    return dt.strftime('%Y-%m-%d'), dt.hour

                target = (payload['date'], int(payload['hour']))
                data['entries'] = [e for e in entries if brussels_date_hour(e['timestamp']) != target]

                project = (payload.get('project') or '').strip()
                if project:
                    y, m, d = map(int, payload['date'].split('-'))
                    dt = datetime(y, m, d, int(payload['hour']), 0, 0, tzinfo=BRUSSELS_TZ)
                    timestamp = dt.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')
                    data['entries'].append({'timestamp': timestamp, 'project': project})

                    match = next((p for p in data.get('projects', []) if p['name'] == project), None)
                    if match:
                        match['lastUsed'] = int(datetime.now(timezone.utc).timestamp() * 1000)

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
