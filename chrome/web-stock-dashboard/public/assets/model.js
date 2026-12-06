export const money = value => value == null ? '—' : Number(value).toLocaleString('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
export const percent = value => value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[char]);
export const change = (value, base) => value != null && base > 0 ? (value / base - 1) * 100 : null;
export function cash(account) {
  return account.availableCash + account.pendingBuyOrders.reduce((sum, row) => sum + row.amount, 0);
}
export function totals(data, quotes) {
  let stock = 0,
    cost = 0,
    complete = true;
  const rows = [];
  for (const account of data.accounts) {
    for (const holding of account.holdings) {
      const quote = quotes[holding.symbol];
      const value = holding.shares === 0 ? 0 : quote ? holding.shares * quote.price : null;
      if (value === null) complete = false;
      stock += value || 0;
      cost += holding.costAmount;
      rows.push({
        ...holding,
        accountId: account.id,
        accountName: account.name,
        quote,
        value
      });
    }
  }
  const cashTotal = data.accounts.reduce((sum, account) => sum + cash(account), 0);
  const assets = complete ? stock + cashTotal : null;
  return {
    rows,
    stock: complete ? stock : null,
    cash: cashTotal,
    cost,
    assets,
    net: assets === null ? null : assets - data.assetBreakdown.reduce((sum, row) => sum + row.amount, 0)
  };
}
export function aggregate(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const current = grouped.get(row.symbol) || {
      symbol: row.symbol,
      name: row.quote?.name || row.name,
      shares: 0,
      costAmount: 0,
      value: 0
    };
    current.shares += row.shares;
    current.costAmount += row.costAmount;
    current.value = current.value == null || row.value == null ? null : current.value + row.value;
    grouped.set(row.symbol, current);
  }
  return [...grouped.values()].sort((a, b) => (b.value || 0) - (a.value || 0));
}
