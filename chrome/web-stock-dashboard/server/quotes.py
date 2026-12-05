"""固定上游行情代理，有界请求和短缓存，不接受任意 URL。"""
import re
import time
import threading
import math
import urllib.request


class QuoteService:
    def __init__(self):
        self.cache = {}
        self.lock = threading.Lock()

    def fetch(self, symbols):
        symbols = sorted(set(symbols))
        if len(symbols) > 500 or any(not re.fullmatch(r'(SH|SZ|BJ)\d{6}', s) for s in symbols):
            raise ValueError('证券代码无效或超过 500 个')
        with self.lock:
            result = {}
            missing = []
            for symbol in symbols:
                cached = self.cache.get(symbol)
                if cached and time.time() - cached[0] < 10:
                    result[symbol] = cached[1]
                else:
                    missing.append(symbol)
            for offset in range(0, len(missing), 100):
                batch = missing[offset:offset + 100]
                request = urllib.request.Request('https://qt.gtimg.cn/q=' + ','.join(s.lower() for s in batch),
                                                 headers={'User-Agent': 'StockDashboard/1.0'})
                with urllib.request.urlopen(request, timeout=8) as response:
                    body = response.read(2_000_000).decode('gbk', errors='replace')
                for match in re.finditer(r'v_((?:sh|sz|bj)\d{6})="([^"]*)"', body):
                    fields = match[2].split('~')
                    if len(fields) < 33:
                        continue
                    try:
                        price = float(fields[3])
                        change = float(fields[32])
                        if not math.isfinite(price) or not math.isfinite(change) or price <= 0:
                            continue
                        quote = {'name': fields[1], 'price': price, 'changePercent': change,
                                 'quoteTime': fields[30]}
                    except ValueError:
                        continue
                    symbol = match[1].upper()
                    result[symbol] = quote
                    self.cache[symbol] = (time.time(), quote)
            if len(self.cache) > 3000:
                self.cache = {k: v for k, v in self.cache.items() if time.time() - v[0] < 60}
            return result
