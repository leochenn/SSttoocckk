import copy
import tempfile
import unittest
from pathlib import Path
from werkzeug.security import generate_password_hash
from server.app import create_app
from server.domain import empty_portfolio, today

ORIGIN = 'https://zenglei.site'
HEADERS = {'Origin': ORIGIN, 'X-Stock-Request': '1'}


class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.password_hash = generate_password_hash('test-only-password')

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.app = create_app({'TESTING': True, 'DATABASE': str(Path(self.temp.name) / 'test.db'),
                               'PUBLIC_ORIGIN': ORIGIN, 'COOKIE_SECURE': True})
        self.repo = self.app.extensions['repo']
        with self.repo.connect() as db:
            db.execute('INSERT INTO credentials VALUES (1,?,?)', ('owner', self.password_hash))
        self.client = self.app.test_client()
        self.data = empty_portfolio()
        self.data['accounts'] = [{'id': 'a', 'name': '账户', 'availableCash': 1000,
                                  'pendingBuyOrders': [{'amount': 200}], 'holdings': [
                                      {'symbol': 'SH600036', 'name': '招商银行', 'shares': 100, 'costAmount': 800}]}]
        self.data['settings'] = {'totalCost': 2000, 'yesterdayAssets': 2100}
        self.app.extensions['quotes'].fetch = lambda symbols: {'SH600036': {'name': '招商银行', 'price': 10, 'changePercent': 0}}

    def tearDown(self):
        self.temp.cleanup()

    def send(self, method, path, body=None, headers=None):
        return self.client.open('/stock/api/' + path, method=method, json=body,
                                base_url=ORIGIN, headers=HEADERS if headers is None else headers)

    def login(self):
        response = self.send('POST', 'login', {'username': 'owner', 'password': 'test-only-password'})
        self.assertEqual(response.status_code, 200)
        return response

    def save(self):
        return self.send('PUT', 'portfolio', {'revision': 0, 'data': self.data})

    def test_unauthenticated_routes_and_static(self):
        self.assertEqual(self.send('GET', 'portfolio').status_code, 401)
        self.assertEqual(self.client.get('/stock/dashboard', base_url=ORIGIN).status_code, 302)
        response = self.client.get('/stock/login', base_url=ORIGIN)
        self.assertEqual(response.status_code, 200)
        response.close()
        for asset in ('style.css', 'app.js', 'api.js', 'model.js', 'views.js', 'login.js'):
            response = self.client.get('/stock/assets/' + asset, base_url=ORIGIN)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, 'text/css' if asset.endswith('.css') else 'text/javascript')
            response.close()

    def test_persistent_cookie_hash_and_logout(self):
        response = self.login()
        cookie = response.headers['Set-Cookie']
        for flag in ('HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=31536000', 'Path=/stock'):
            self.assertIn(flag, cookie)
        with self.repo.connect() as db:
            token_hash = db.execute('SELECT token_hash FROM sessions').fetchone()[0]
        token = self.client.get_cookie('stock_device', domain='zenglei.site', path='/stock').value
        self.assertNotEqual(token_hash, token)
        # 模拟另一浏览器会话携带持久 cookie，服务重建后仍有效。
        app2 = create_app(self.app.config)
        client2 = app2.test_client()
        client2.set_cookie('stock_device', token, domain='zenglei.site', path='/stock')
        self.assertTrue(client2.get('/stock/api/session', base_url=ORIGIN).json['authenticated'])
        self.assertEqual(self.send('POST', 'logout', {}).status_code, 200)
        self.assertEqual(client2.get('/stock/api/portfolio', base_url=ORIGIN).status_code, 401)

    def test_csrf_and_auth_failure(self):
        self.assertEqual(self.send('POST', 'login', {}, headers={}).status_code, 403)
        self.login()
        self.assertEqual(self.send('PUT', 'portfolio', {}, headers={'Origin': 'https://evil.test', 'X-Stock-Request': '1'}).status_code, 403)

    def test_rate_limit(self):
        for _ in range(10):
            self.assertEqual(self.send('POST', 'login', {'username': 'owner', 'password': 'wrong'}).status_code, 401)
        self.assertEqual(self.send('POST', 'login', {}).status_code, 429)

    def test_save_load_and_stale_write(self):
        self.login()
        self.assertEqual(self.save().json['revision'], 1)
        self.assertEqual(self.send('GET', 'portfolio').json['data']['accounts'][0]['holdings'][0]['shares'], 100)
        self.assertEqual(self.save().status_code, 409)

    def test_validation_is_transactional(self):
        self.login()
        self.data['accounts'][0]['holdings'][0]['shares'] = -1
        self.assertEqual(self.save().status_code, 400)
        self.assertEqual(self.repo.load()['revision'], 0)
        self.assertEqual(self.send('PUT', 'portfolio', {'revision': False, 'data': empty_portfolio()}).status_code, 400)

    def test_snapshot_summary_and_repeat_settle(self):
        self.login()
        self.data['assetBreakdown'] = [{'description': '调整', 'amount': 50}]
        self.save()
        first = self.send('POST', 'settle', {'revision': 1})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json['snapshot']['totalAssets'], 2200)
        self.assertEqual(first.json['snapshot']['netAssets'], 2150)
        self.assertEqual(first.json['data']['settings']['yesterdayAssets'], 2200)
        second = self.send('POST', 'settle', {'revision': 2})
        self.assertEqual(second.status_code, 200)
        snapshots = self.send('GET', 'snapshots').json['snapshots']
        self.assertEqual(len(snapshots), 1)
        self.assertEqual(snapshots[0]['dayBase'], 2100)
        text = self.send('GET', 'summary').json['text']
        self.assertIn('+4.76%', text)
        self.assertIn('无法判断交易变化', text)

    def test_missing_quotes_do_not_corrupt_baseline(self):
        self.login()
        self.save()
        self.app.extensions['quotes'].fetch = lambda symbols: {}
        self.assertEqual(self.send('POST', 'settle', {'revision': 1}).status_code, 400)
        self.assertEqual(self.repo.load()['revision'], 1)
        self.assertEqual(self.repo.snapshots(), [])

    def test_export_import_preserves_history(self):
        self.login()
        self.save()
        self.send('POST', 'settle', {'revision': 1})
        exported = self.send('GET', 'export').json
        self.assertEqual(self.send('POST', 'import', {'revision': 2, 'document': exported}).status_code, 200)
        self.assertEqual(self.repo.snapshots()[0]['date'], today())
        self.assertEqual(self.repo.load()['data'], exported['data'])
        invalid = copy.deepcopy(exported)
        invalid['snapshots'][0]['date'] = '2026-99-99'
        self.assertEqual(self.send('POST', 'import', {'revision': 3, 'document': invalid}).status_code, 400)
        self.assertEqual(self.repo.load()['revision'], 3)

    def test_legacy_import_cleans_extension_fields(self):
        self.login()
        self.data['watchlist'] = [{'code': '600036', 'market': 'SH', 'name': '招商银行', 'showInPopup': True}]
        self.data['ytdData'] = {'SH600036': 30}
        self.data['holdingSnapshots'] = [{'date': '2020-01-01', 'totalAssets': 1000, 'holdings': []}]
        response = self.send('POST', 'import', {'revision': 0, 'document': self.data})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('showInPopup', response.json['data']['watchlist'][0])
        self.assertEqual(response.json['data']['watchlist'][0]['yearStartPrice'], 30)
        self.assertEqual(self.repo.snapshots()[0]['date'], '2020-01-01')


if __name__ == '__main__':
    unittest.main()
