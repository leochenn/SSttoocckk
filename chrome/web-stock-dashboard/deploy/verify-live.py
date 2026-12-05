"""正式 HTTPS 只读验收：密码隐藏输入，会话仅保留在内存，不写 cookie 文件。"""
import getpass
import http.cookiejar
import json
import urllib.error
import urllib.request
from http.cookies import SimpleCookie

ORIGIN = 'https://zenglei.site'


def client():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def request(opener, path, body=None):
    headers = {'Origin': ORIGIN, 'X-Stock-Request': '1', 'Content-Type': 'application/json'}
    req = urllib.request.Request(ORIGIN + '/stock/api/' + path,
                                 data=None if body is None else json.dumps(body).encode(), headers=headers)
    response = opener.open(req, timeout=35)
    return json.load(response), response.headers


def unauthorized(opener):
    try:
        request(opener, 'portfolio')
    except urllib.error.HTTPError as error:
        assert error.code == 401, error.code
        return
    raise AssertionError('未登录读取组合未被拒绝')


username = input('用户名: ').strip()
password = getpass.getpass('密码: ')
first, second = client(), client()
unauthorized(first)
_, headers = request(first, 'login', {'username': username, 'password': password})
cookie = SimpleCookie()
cookie.load(headers['Set-Cookie'])
device = cookie['stock_device']
assert device['secure'] and device['httponly'] and device['samesite'] == 'Strict'
assert device['max-age'] == '31536000' and device['path'] == '/stock'
print('PASS HTTPS login; Secure/HttpOnly/SameSite/1-year cookie verified')
portfolio, _ = request(first, 'portfolio')
assert 'data' in portfolio and isinstance(portfolio['revision'], int)
print('PASS authenticated portfolio read')
quotes, _ = request(first, 'quotes?symbols=SH600036')
assert quotes['quotes']['SH600036']['price'] > 0 and not quotes['missing']
print('PASS real quote upstream through authenticated HTTPS API')
request(first, 'summary')
request(first, 'snapshots')
exported, _ = request(first, 'export')
assert exported['format'] == 'web-stock-dashboard'
print('PASS summary, snapshots and export endpoints')
request(second, 'login', {'username': username, 'password': password})
assert request(second, 'session')[0]['authenticated']
assert request(second, 'portfolio')[0]['revision'] >= portfolio['revision']
print('PASS independent second-device session and shared server data')
request(first, 'logout', {})
unauthorized(first)
assert request(second, 'session')[0]['authenticated']
request(second, 'logout', {})
print('PASS independent logout and session revocation; audit sessions removed')
