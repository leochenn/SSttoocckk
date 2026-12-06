"""投资组合校验和计算；不依赖 HTTP、存储或插件代码。"""
import math
import re
from datetime import datetime
from zoneinfo import ZoneInfo


def today():
    return datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()


def number(value, minimum=-1e14):
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise ValueError('数值格式不正确')
    if not math.isfinite(result) or not minimum <= result <= 1e14:
        raise ValueError('数值超出允许范围')
    return result


def text(value, maximum=200):
    if not isinstance(value, str) or len(value) > maximum:
        raise ValueError('文本格式或长度不正确')
    return value


def items(value, maximum=2000):
    if not isinstance(value, list) or len(value) > maximum:
        raise ValueError('列表格式或数量不正确')
    if not all(isinstance(item, dict) for item in value):
        raise ValueError('列表中的记录必须是对象')
    return value


def security(raw):
    symbol = str(raw.get('symbol') or raw.get('code', '')).upper()
    if re.fullmatch(r'\d{6}', symbol):
        market = str(raw.get('market', '')).upper()
        if market not in ('SH', 'SZ', 'BJ'):
            # 六位代码有跨市场歧义，导入时要求明确市场。
            raise ValueError(f'{symbol} 缺少市场，请补充 SH / SZ / BJ')
        symbol = market + symbol
    if not re.fullmatch(r'(SH|SZ|BJ)\d{6}', symbol):
        raise ValueError('证券代码应为 SH600036、SZ000001 或 BJ920xxx 格式')
    return {'symbol': symbol, 'name': text(raw.get('name', symbol)),
            'yearStartPrice': number(raw.get('yearStartPrice', 0), 0)}


def empty_portfolio():
    return {'schemaVersion': 1, 'accounts': [{'id': 'initial', 'name': '初始账户', 'availableCash': 0, 'pendingBuyOrders': [], 'holdings': []}], 'watchlist': [],
            'settings': {'totalCost': 0, 'yesterdayAssets': 0},
            'assetBreakdown': [], 'notes': ''}


def normalize(raw):
    if not isinstance(raw, dict) or not isinstance(raw.get('settings'), dict):
        raise ValueError('投资组合格式不正确')
    result = empty_portfolio()
    result['accounts'] = []
    account_ids = set()
    for index, account in enumerate(items(raw.get('accounts', []), 100)):
        aid = text(account.get('id', f'account-{index}'), 100)
        if not aid or aid in account_ids:
            raise ValueError('账户 ID 不能为空或重复')
        account_ids.add(aid)
        holdings = []
        symbols = set()
        for holding in items(account.get('holdings', [])):
            entry = security(holding)
            if entry['symbol'] in symbols:
                raise ValueError('同一账户的证券不能重复，请合并数量')
            symbols.add(entry['symbol'])
            entry.update(shares=number(holding.get('shares', 0), 0),
                         costAmount=number(holding.get('costAmount', 0), 0))
            holdings.append(entry)
        result['accounts'].append({
            'id': aid, 'name': text(account.get('name', '账户')),
            'availableCash': number(account.get('availableCash', account.get('cash', 0)), 0),
            'pendingBuyOrders': [{'amount': number(order.get('amount', 0), 0)}
                                 for order in items(account.get('pendingBuyOrders', []), 100)],
            'holdings': holdings,
        })
    seen = set()
    ytd = raw.get('ytdData', {})
    if not isinstance(ytd, dict):
        raise ValueError('年初基准格式不正确')
    for watch in items(raw.get('watchlist', [])):
        entry = security(watch)
        if 'yearStartPrice' not in watch:
            entry['yearStartPrice'] = number(ytd.get(entry['symbol'], ytd.get(entry['symbol'][2:], 0)), 0)
        if entry['symbol'] not in seen:
            result['watchlist'].append(entry)
            seen.add(entry['symbol'])
    for key in ('totalCost', 'yesterdayAssets'):
        result['settings'][key] = number(raw['settings'].get(key, 0), 0)
    result['assetBreakdown'] = [{'description': text(item.get('description', '调整')),
                                 'amount': number(item.get('amount', 0))}
                                for item in items(raw.get('assetBreakdown', []), 200)]
    result['notes'] = text(raw.get('notes', ''), 20000)
    return result


def valuation(data, quotes):
    cash = sum(a['availableCash'] + sum(o['amount'] for o in a['pendingBuyOrders']) for a in data['accounts'])
    grouped = {}
    for account in data['accounts']:
        for holding in account['holdings']:
            if holding['shares'] <= 0:
                continue
            symbol = holding['symbol']
            quote = quotes.get(symbol)
            if not quote or quote['price'] <= 0:
                raise ValueError(f'{symbol} 行情缺失，不能生成准确快照，请稍后重试')
            row = grouped.setdefault(symbol, {'symbol': symbol, 'name': quote['name'],
                                              'shares': 0, 'costAmount': 0, 'price': quote['price']})
            row['shares'] += holding['shares']
            row['costAmount'] += holding['costAmount']
    holdings = list(grouped.values())
    for row in holdings:
        row['marketValue'] = round(row['shares'] * row['price'], 2)
    stock = sum(h['marketValue'] for h in holdings)
    adjustments = sum(x['amount'] for x in data['assetBreakdown'])
    return {'totalAssets': round(cash + stock, 2), 'cash': round(cash, 2),
            'stockValue': round(stock, 2), 'netAssets': round(cash + stock - adjustments, 2),
            'holdings': sorted(holdings, key=lambda h: -h['marketValue'])}


def normalize_snapshot(raw):
    day = text(raw.get('date', ''), 10)
    if datetime.strptime(day, '%Y-%m-%d').date().isoformat() != day or day > today():
        raise ValueError('历史日期无效')
    holdings = []
    for row in items(raw.get('holdings', [])):
        entry = security(row)
        entry['shares'] = number(row.get('shares', 0), 0)
        for key in ('price', 'costAmount', 'marketValue'):
            if key in row:
                entry[key] = number(row[key], 0)
        holdings.append(entry)
    result = {'date': day, 'totalAssets': number(raw.get('totalAssets', 0), 0), 'holdings': holdings}
    for key in ('cash', 'stockValue', 'netAssets', 'dayBase', 'yearBase'):
        if key in raw:
            result[key] = number(raw[key])
    return result


def summary(value, settings, previous):
    total = value['totalAssets']
    def change(base):
        return f'{(total / base - 1) * 100:+.2f}%' if base > 0 else '未设置基准'
    day = today()
    separator = '============'
    lines = [f'{day[5:7]}月{day[8:10]}日', separator,
             f'今日{change(settings["yesterdayAssets"])}，仓位{value["stockValue"] / total * 100 if total else 0:.1f}%，年{change(settings["totalCost"])}',
             separator, '作业变更', separator, '实时仓位：']
    for index, row in enumerate(value['holdings'], 1):
        lines.append(f'{index}.{row["name"]} {row["marketValue"] / total * 100 if total else 0:.2f}%')
    if not value['holdings']:
        lines.append('无持仓')
    lines += [separator, '盘后总结：']
    if previous is None:
        lines.append('暂无此前快照，无法判断交易变化。')
    else:
        old = {r['symbol']: r for r in previous['holdings']}
        current = {r['symbol']: r for r in value['holdings']}
        changes = []
        for symbol in sorted(old.keys() | current.keys()):
            delta = current.get(symbol, {}).get('shares', 0) - old.get(symbol, {}).get('shares', 0)
            if delta:
                name = current.get(symbol, old.get(symbol))['name']
                changes.append(f'{name}：{"增加" if delta > 0 else "减少"} {abs(delta):g} 股')
        lines.extend(changes or ['持仓数量无变化。'])
        lines.append(f'对比基准：{previous["date"]}（数量变化不等同于成交记录）')
    return '\n'.join(lines)
