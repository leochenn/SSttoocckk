"""仅本机 UI 验证，独立临时数据库和虚构数据，不用于部署。"""
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from werkzeug.security import generate_password_hash
from waitress import serve
from server.app import create_app
from server.domain import empty_portfolio

with tempfile.TemporaryDirectory(prefix='stock-preview-') as directory:
    app = create_app({'DATABASE': str(Path(directory) / 'preview.db'), 'COOKIE_SECURE': False,
                      'PUBLIC_ORIGIN': 'http://127.0.0.1:8765'})
    repo = app.extensions['repo']
    with repo.connect() as db:
        db.execute('INSERT INTO credentials VALUES (1,?,?)', ('preview', generate_password_hash('local-preview-only')))
    data = empty_portfolio()
    data['accounts'] = [{'id': 'demo', 'name': '示例账户（虚构数据）', 'availableCash': 50000,
                         'pendingBuyOrders': [{'amount': 10000}], 'holdings': [
                             {'symbol': 'SH600036', 'name': '招商银行', 'shares': 1000, 'costAmount': 30000},
                             {'symbol': 'SZ000001', 'name': '平安银行', 'shares': 2000, 'costAmount': 22000}]}]
    data['watchlist'] = [{'symbol': 'SH600036', 'name': '招商银行', 'yearStartPrice': 32}]
    data['settings'] = {'totalCost': 100000, 'yesterdayAssets': 115000}
    data['notes'] = '这是本机验证用虚构数据，不会上传服务器。'
    repo.save(data, 0)
    app.extensions['quotes'].fetch = lambda symbols: {symbol: quote for symbol, quote in {
        'SH600036': {'name': '招商银行', 'price': 36, 'changePercent': 1.23, 'quoteTime': '模拟行情'},
        'SZ000001': {'name': '平安银行', 'price': 12, 'changePercent': -0.42, 'quoteTime': '模拟行情'},
    }.items() if symbol in symbols}
    print('UI 验证：http://127.0.0.1:8765/stock/dashboard （虚构数据）', flush=True)
    serve(app, host='127.0.0.1', port=8765)
