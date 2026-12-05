"""HTTP 层：长期设备会话、同源 API、静态入口。"""
import hashlib
import os
import secrets
import time
import urllib.error
from pathlib import Path
from flask import Flask, g, jsonify, redirect, request, send_from_directory
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash
from .domain import normalize, normalize_snapshot, items, summary, today, valuation
from .repository import Conflict, Repository
from .quotes import QuoteService

ROOT = Path(__file__).resolve().parent.parent
COOKIE = 'stock_device'
YEAR = 365 * 86400


def create_app(config=None):
    app = Flask(__name__, static_folder=None)
    app.config.update(DATABASE=os.environ.get('STOCK_DATABASE', str(ROOT / 'data/dashboard.db')),
                      PUBLIC_ORIGIN=os.environ.get('STOCK_PUBLIC_ORIGIN', 'http://127.0.0.1:8765'),
                      COOKIE_SECURE=os.environ.get('STOCK_COOKIE_SECURE', '1') == '1',
                      MAX_CONTENT_LENGTH=4 * 1024 * 1024)
    if config:
        app.config.update(config)
    if os.environ.get('STOCK_TRUST_PROXY') == '1':
        # 仅供绑定 127.0.0.1 且 Nginx 覆写转发头的生产部署使用。
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)
    repo = Repository(app.config['DATABASE'])
    quotes = QuoteService()
    app.extensions['repo'] = repo
    app.extensions['quotes'] = quotes
    dummy_hash = generate_password_hash(secrets.token_urlsafe(32))

    def token_hash(token):
        return hashlib.sha256(token.encode()).hexdigest()

    def set_cookie(response, token):
        response.set_cookie(COOKIE, token, max_age=YEAR, httponly=True,
                            secure=app.config['COOKIE_SECURE'], samesite='Strict', path='/stock')

    @app.before_request
    def security_boundary():
        g.device_token = None
        g.renew = False
        if request.path.startswith('/stock/api/') and request.method in ('POST', 'PUT', 'DELETE'):
            if (request.headers.get('X-Stock-Request') != '1'
                    or request.headers.get('Origin') != app.config['PUBLIC_ORIGIN']
                    or not request.is_json):
                return jsonify(error='请通过同源看板页面发起请求'), 403
        token = request.cookies.get(COOKIE, '')
        if token and len(token) < 200:
            with repo.connect() as db:
                session = db.execute('SELECT expires FROM sessions WHERE token_hash=?', (token_hash(token),)).fetchone()
                if session and session['expires'] > time.time():
                    g.device_token = token
                    if session['expires'] < time.time() + YEAR - 86400:
                        db.execute('UPDATE sessions SET expires=? WHERE token_hash=?', (time.time() + YEAR, token_hash(token)))
                        g.renew = True
        public_api = request.path in ('/stock/api/login', '/stock/api/session')
        if request.path.startswith('/stock/api/') and not public_api and not g.device_token:
            return jsonify(error='请先登录'), 401

    @app.after_request
    def headers(response):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'same-origin'
        response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        if g.get('renew') and g.get('device_token'):
            set_cookie(response, g.device_token)
        return response

    @app.errorhandler(Exception)
    def handle_error(error):
        if isinstance(error, Conflict):
            return jsonify(error=str(error)), 409
        if isinstance(error, ValueError):
            return jsonify(error=str(error)), 400
        if isinstance(error, HTTPException):
            return jsonify(error=error.name), error.code
        if isinstance(error, (urllib.error.URLError, TimeoutError, OSError)):
            app.logger.warning('Upstream/storage failure: %s', type(error).__name__)
            return jsonify(error='行情或存储服务暂不可用，请稍后重试'), 503
        app.logger.exception('Unhandled request failure')
        return jsonify(error='服务器处理失败，请稍后重试'), 500

    def payload():
        body = request.get_json()
        if not isinstance(body, dict):
            raise ValueError('请求必须是对象')
        return body

    def revision(body):
        value = body.get('revision')
        if type(value) is not int or value < 0:
            raise ValueError('数据版本无效')
        return value

    @app.get('/stock/api/session')
    def session_status():
        with repo.connect() as db:
            user = db.execute('SELECT username FROM credentials WHERE id=1').fetchone()
        return jsonify(authenticated=bool(g.device_token), configured=bool(user),
                       username=user['username'] if user and g.device_token else None)

    @app.post('/stock/api/login')
    def login():
        body = payload()
        username, password = body.get('username', ''), body.get('password', '')
        if not isinstance(username, str) or not isinstance(password, str) or len(password) > 1024:
            raise ValueError('登录参数无效')
        ip = request.remote_addr or 'unknown'
        now = time.time()
        with repo.connect() as db:
            # 事务内预占尝试次数，避免并行请求绕过限速。
            db.execute('DELETE FROM login_attempts WHERE expires<?', (now,))
            db.execute('DELETE FROM sessions WHERE expires<?', (now,))
            db.execute('INSERT INTO login_attempts VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET count=count+1', (ip, now + 900))
            attempts = db.execute('SELECT count FROM login_attempts WHERE ip=?', (ip,)).fetchone()[0]
            user = db.execute('SELECT * FROM credentials WHERE id=1').fetchone()
        if attempts > 10:
            return jsonify(error='尝试次数过多，请 15 分钟后重试'), 429
        valid = check_password_hash(user['password_hash'] if user else dummy_hash, password)
        if not user or not valid or username != user['username']:
            return jsonify(error='用户名或密码不正确'), 401
        token = secrets.token_urlsafe(48)
        with repo.connect() as db:
            db.execute('DELETE FROM login_attempts WHERE ip=?', (ip,))
            db.execute('INSERT INTO sessions VALUES (?,?)', (token_hash(token), now + YEAR))
        response = jsonify(ok=True)
        set_cookie(response, token)
        return response

    @app.post('/stock/api/logout')
    def logout():
        with repo.connect() as db:
            db.execute('DELETE FROM sessions WHERE token_hash=?', (token_hash(g.device_token),))
        g.renew = False
        response = jsonify(ok=True)
        response.delete_cookie(COOKIE, path='/stock', secure=app.config['COOKIE_SECURE'], httponly=True, samesite='Strict')
        return response

    @app.get('/stock/api/portfolio')
    def get_portfolio():
        return jsonify(repo.load())

    @app.put('/stock/api/portfolio')
    def save_portfolio():
        body = payload()
        data = normalize(body.get('data'))
        return jsonify(revision=repo.save(data, revision(body)))

    @app.get('/stock/api/quotes')
    def get_quotes():
        symbols = [s for s in request.args.get('symbols', '').split(',') if s]
        result = quotes.fetch(symbols)
        return jsonify(quotes=result, missing=[s for s in symbols if s not in result])

    @app.get('/stock/api/snapshots')
    def get_snapshots():
        return jsonify(snapshots=repo.snapshots())

    def current_value(data):
        symbols = [h['symbol'] for a in data['accounts'] for h in a['holdings'] if h['shares'] > 0]
        return valuation(data, quotes.fetch(symbols))

    @app.post('/stock/api/settle')
    def settle():
        body = payload()
        current = repo.load()
        if revision(body) != current['revision']:
            raise Conflict('数据已更新，请重新加载')
        data = current['data']
        value = current_value(data)
        snapshot = {**value, 'date': today(), 'dayBase': data['settings']['yesterdayAssets'],
                    'yearBase': data['settings']['totalCost']}
        # 当日重复结算只覆盖当日快照，不把上期基准改成当日第一次结算值。
        existing = next((s for s in repo.snapshots() if s['date'] == today()), None)
        if existing and 'dayBase' in existing:
            snapshot['dayBase'] = existing['dayBase']
        data['settings']['yesterdayAssets'] = value['totalAssets']
        new_revision = repo.save(data, current['revision'], [snapshot])
        return jsonify(revision=new_revision, data=data, snapshot=snapshot)

    @app.get('/stock/api/summary')
    def get_summary():
        data = repo.load()['data']
        history = repo.snapshots()
        previous = next((s for s in history if s['date'] < today()), None)
        same_day = next((s for s in history if s['date'] == today()), None)
        settings = dict(data['settings'])
        if same_day and 'dayBase' in same_day:
            settings['yesterdayAssets'] = same_day['dayBase']
        return jsonify(text=summary(current_value(data), settings, previous))

    @app.get('/stock/api/export')
    def export_data():
        return jsonify(format='web-stock-dashboard', **repo.load(), snapshots=repo.snapshots())

    @app.post('/stock/api/import')
    def import_data():
        body = payload()
        document = body.get('document')
        if not isinstance(document, dict):
            raise ValueError('导入文档格式不正确')
        raw = document.get('data', document)
        data = normalize(raw)
        history = document.get('snapshots', raw.get('holdingSnapshots', []))
        snapshots = [normalize_snapshot(s) for s in items(history, 20000)]
        # 导入为显式整体替换，保证备份可往返恢复。
        new_revision = repo.save(data, revision(body), snapshots, replace_history=True)
        return jsonify(revision=new_revision, data=data)

    @app.get('/stock')
    @app.get('/stock/')
    def entry():
        return redirect('/stock/dashboard')

    @app.get('/stock/dashboard')
    @app.get('/stock/dashboard/')
    def dashboard():
        return send_from_directory(ROOT / 'public', 'index.html') if g.device_token else redirect('/stock/login')

    @app.get('/stock/login')
    def login_page():
        return redirect('/stock/dashboard') if g.device_token else send_from_directory(ROOT / 'public', 'login.html')

    @app.get('/stock/assets/<path:name>')
    def assets(name):
        # Windows 注册表可能将 .js 映射到 text/plain，模块脚本必须明确 MIME。
        mime = {'.js': 'text/javascript', '.css': 'text/css'}.get(Path(name).suffix)
        return send_from_directory(ROOT / 'public/assets', name, mimetype=mime)

    return app
