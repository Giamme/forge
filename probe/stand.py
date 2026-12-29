"""stand.py MADE CTL: npm's registry and GitHub's downloads, for a trial. What it does goes by files in CTL:
newest (0.51.0), stall-npm / stall-app (how many bytes come before nothing more does), no-app (404 for a release's files)."""
import base64, hashlib, http.server, io, json, pathlib, ssl, sys, tarfile, time
made, ctl = (pathlib.Path(a) for a in sys.argv[1:3])
packed = {}
for f in sorted((made / 'npm').glob('*.tgz')):
    words = f.read_bytes()
    with tarfile.open(fileobj=io.BytesIO(words)) as t: manifest = json.load(t.extractfile('package/package.json'))
    v = manifest['version']
    manifest['dist'] = {'tarball': f'https://registry.npmjs.org/@giamme/forge/-/forge-{v}.tgz', 'shasum': hashlib.sha1(words).hexdigest(), 'integrity': 'sha512-' + base64.b64encode(hashlib.sha512(words).digest()).decode()}
    packed[v] = (words, manifest)
def said(name, otherwise=''):
    try: return (ctl / name).read_text().strip()
    except OSError: return otherwise
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        host, path = self.headers.get('Host', '').split(':')[0], self.path.split('?')[0]
        newest, code, kind, words, stall, more = said('newest', '0.50.0'), 200, 'application/json', b'{}', '', []
        low = path.lower().replace('%2f', '/')
        if host == 'registry.npmjs.org':
            if low.endswith('.tgz'): words, kind, stall = packed[low.rsplit('forge-', 1)[1][:-4]][0], 'application/octet-stream', said('stall-npm')
            elif low == '/@giamme/forge/latest': words = json.dumps(packed[newest][1]).encode()
            elif low == '/@giamme/forge': words = json.dumps({'name': '@giamme/forge', 'dist-tags': {'latest': newest}, 'versions': {v: m for v, (_, m) in packed.items()}}).encode()
            else: code = 404
        elif host == 'github.com' and '/releases/download/' in path:
            code, more = 302, [('Location', 'https://release-assets.githubusercontent.com' + path)]
        elif host == 'release-assets.githubusercontent.com':
            file = made / 'releases' / '/'.join(path.split('/')[-2:]); kind = 'application/octet-stream'
            if said('no-app') or not file.is_file(): code = 404
            else: words, stall = file.read_bytes(), said('stall-app') if not path.endswith('.txt') else ''
        else: code = 404
        print(time.strftime('%T'), host, path, code, flush=True)
        self.send_response(code); [self.send_header(*one) for one in more]
        self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(words))); self.end_headers()
        if stall:
            self.wfile.write(words[:int(stall)]); self.wfile.flush(); print('stalled', path, flush=True); time.sleep(3600)
        self.wfile.write(words)
    def do_POST(self): self.send_response(404); self.send_header('Content-Length', '0'); self.end_headers()
    def log_message(self, *_): pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', 443), H); server.daemon_threads = True
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); context.load_cert_chain(made / 'ca/leaf.pem', made / 'ca/leaf.key')
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
