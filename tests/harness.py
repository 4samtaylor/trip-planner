"""Shared pieces for the browser tests: the local fake backend, a fake Google, and page helpers.
Nothing here reaches supabase.co or Google. The built site in dist/ is served by tests/fake/server.mjs."""
import atexit, copy, json, os, subprocess, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('TP_PORT', '4174'))
BASE = f'http://127.0.0.1:{PORT}'
APP = BASE + '/trip-planner/'
KEY = 'test-trip-key-0123456789abcdef'      # 31 chars
SAM = 'u_HIT9b_bCdteN1AVYKIJlrw'
ALEX = 'u_alex'
SEED = json.load(open(os.path.join(ROOT, 'seed-export.json')))
GOOGLE_JS = open(os.path.join(ROOT, 'tests/fake/google.js')).read()
_server = None


def start_server():
    global _server
    if _server:
        return
    _server = subprocess.Popen(['node', os.path.join(ROOT, 'tests/fake/server.mjs'), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    atexit.register(lambda: _server and _server.terminate())
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + '/__test/log', timeout=0.5)
            return
        except Exception:
            time.sleep(0.1)
    raise RuntimeError('fake backend did not start: ' + (_server.stderr.read().decode() if _server.poll() is not None else 'timeout'))


def _post(path, body=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body or {}).encode(), headers={'content-type': 'application/json'}, method='POST')
    return json.loads(urllib.request.urlopen(req, timeout=5).read() or b'{}')


def seed(maps=True, alex=False, extra=None, drop=()):
    """The real trip data, plus a Maps key (so the fake Google loads) and optionally a second person."""
    d = copy.deepcopy(SEED)
    if maps:
        d['config/maps'] = {'apiKey': 'test-maps-key'}
    if alex:
        d['people/' + ALEX] = {'name': 'Alex', 'color': 'vermilion'}
    for k in drop:
        d.pop(k, None)
    for k, v in (extra or {}).items():
        if v is None:
            d.pop(k, None)
        elif k in d and isinstance(v, dict):
            d[k] = {**d[k], **v}
        else:
            d[k] = v
    return d


def reset(docs=None, key=KEY, trips=None, create_limit=20, no_before=False):
    _post('/__test/reset', {'trips': trips if trips is not None else {key: docs if docs is not None else seed()}, 'createLimit': create_limit, 'noBefore': no_before})


def docs(key=KEY):
    return json.loads(urllib.request.urlopen(BASE + '/__test/docs?key=' + key, timeout=5).read())


def rpc(fn, path=None, data=None, mode='update', by=ALEX, key=KEY, ago_min=None):
    """A write made by someone else, straight on the fake database. It broadcasts like the real one.
    `ago_min` backdates the activity row, so tests can spread changes over time."""
    args = {'p_key': key}
    if path:
        args['p_path'] = path
    if fn == 'put_doc':
        args.update({'p_data': data, 'p_mode': mode, 'p_by': by})
    if fn == 'delete_doc':
        args.update({'p_by': by})
    body = {'fn': fn, 'args': args}
    if ago_min is not None:
        body['at'] = int(time.time() * 1000) - int(ago_min * 60000)
    return _post('/__test/rpc', body)


def subs(key=KEY):
    return json.loads(urllib.request.urlopen(BASE + '/__test/subs?key=' + key, timeout=5).read())


def trips():
    return json.loads(urllib.request.urlopen(BASE + '/__test/trips', timeout=5).read())


def stamp(by=ALEX, kind='edit', ago_ms=0):
    return {'updatedBy': by, 'updatedAt': int(time.time() * 1000) - ago_ms, 'updatedKind': kind}


def offline(on=True):
    _post('/__test/offline', {'on': on})


def log():
    return json.loads(urllib.request.urlopen(BASE + '/__test/log', timeout=5).read())


def open_page(browser, width=1200, height=None, me=SAM, key=KEY, google=True, url=None, dark=False, hash_='', init=None, reduced=False, ua=None):
    """A fresh browser context. With `me` set, this device already knows who you are (no "Who are you?")."""
    ctx = browser.new_context(viewport={'width': width, 'height': height or (844 if width < 700 else 900)}, device_scale_factor=1,
                              has_touch=width < 700, is_mobile=width < 700, color_scheme='dark' if dark else 'light',
                              reduced_motion='reduce' if reduced else 'no-preference', **({'user_agent': ua} if ua else {}))
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    ctx.add_init_script(f"window.__TP_FAKE_BACKEND__ = {{ url: '{BASE}' }};")
    if google:
        ctx.add_init_script(GOOGLE_JS)
    for js in init or []:
        ctx.add_init_script(js)
    if me:
        ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ sessionStorage.setItem('seeded', '1'); localStorage.setItem('tp:key', '{key}'); localStorage.setItem('tp:me', '{me}') }} }} catch (e) {{}}")
    # The sandbox has no route to Google Fonts. Fail fast so pages don't wait on it.
    ctx.route('**/*', lambda r: r.abort() if ('fonts.googleapis.com' in r.request.url or 'fonts.gstatic.com' in r.request.url) else r.continue_())
    pg = ctx.new_page()
    pg.errors = []
    pg.external = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    pg.on('console', lambda m: pg.errors.append('console: ' + m.text) if m.type == 'error' and 'fonts.g' not in m.text and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text and 'WebSocket' not in m.text and 'ERR_CONNECTION' not in m.text and 'ERR_EMPTY' not in m.text else None)
    pg.on('request', lambda r: pg.external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith('data:') and 'fonts.g' not in r.url and not r.url.startswith('ws://127.0.0.1') else None)
    pg.goto(url or (APP + hash_ if me else APP + '?t=' + key + hash_))
    return pg
