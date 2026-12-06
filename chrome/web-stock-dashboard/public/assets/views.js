/* 纯视图函数：参考原版信息结构，不依赖插件、HTTP 或持久化。 */
import {
  escape as e,
  money,
  cash,
  totals,
  aggregate
} from './model.js';
const decimal = value => value == null ? '—' : Number(value).toFixed(2);
const quantity = value => Number(value).toLocaleString('zh-CN', {
  maximumFractionDigits: 3
});
const ratio = (part, total) => part == null || total == null ? '—' : `${total > 0 ? (part / total * 100).toFixed(3) : '0.000'}%`;
export const btn = (action, label, attrs = '') => `<button type="button" data-action="${action}" ${attrs}>${label}</button>`;
export const code = symbol => `${symbol.slice(2)}<span class="market-badge">${{SH:'沪',SZ:'深',BJ:'北'}[symbol.slice(0,2)]}</span>`;
const columns = '<colgroup>' + ['code', 'name', 'shares', 'price', 'amount', 'position', 'actions'].map(name => `<col class="account-col-${name}">`).join('') + '</colgroup>';

function table(headers, rows, className = '', footer = '', fixed = false) {
  return `<div class="table-scroll"><table class="${className}">${fixed?columns:''}${headers.length?`<thead><tr>${headers.map(title=>`<th>${title}</th>`).join('')}</tr></thead>`:''}<tbody>${rows}</tbody>${footer?`<tfoot>${footer}</tfoot>`:''}</table></div>`;
}
const totalRow = (label, value, total, cols = 7) => `<tr class="total-row"><td>--</td><td><b>${label}</b></td><td>--</td><td>--</td><td><b>${decimal(value)}</b></td><td><b>${ratio(value,total)}</b></td>${cols===7?'<td>--</td>':''}</tr>`;
const field = (name, value, attrs = '') => `<input name="${name}" value="${e(value)}" ${attrs}>`;
const options = (state) => state.data.watchlist.map(s => `<option value="${s.symbol}">${s.symbol.slice(2)} [${{SH:'沪',SZ:'深',BJ:'北'}[s.symbol.slice(0,2)]}] ${e(state.quotes[s.symbol]?.name||s.name)}</option>`).join('');

export function overview(state) {
  const t = totals(state.data, state.quotes),
    s = state.data.settings;
  const profit = base => t.assets == null ? '—' : `${decimal(t.assets-base)} (${base>0?((t.assets/base-1)*100).toFixed(2):'0.00'}%)`;
  const cards = [
    ['当前合计', t.assets == null ? '—' : String(Math.round(t.assets)), ''],
    ['上期合计', money(s.yesterdayAssets), 'yesterdayAssets'],
    ['当日变化', profit(s.yesterdayAssets), ''],
    ['年度变化', profit(s.totalCost), ''],
    ['基准合计', money(s.totalCost), 'totalCost']
  ];
  return cards.map(([label, value, key]) => `<div class="summary-card"><span class="label">${label}</span><span class="value${key?' editable':''}" ${label==='当前合计'?'data-copy-current title="双击复制"':''} ${key?`contenteditable="${!state.private}" data-base="${key}" title="点击编辑"`:''}>${state.private?'******':value}</span></div>`).join('');
}
export function navigation(state) {
  const accounts = state.data.accounts.map(a => `<button class="tab-link account-tab${state.tab===a.id?' active':''}" data-tab="${e(a.id)}"><span class="tab-name" contenteditable="${state.tab===a.id}" data-account-name="${e(a.id)}">${e(a.name)}</span><span class="tab-delete-btn" role="button" tabindex="0" aria-label="删除${e(a.name)}" data-action="delete-account" data-account="${e(a.id)}">×</span></button>`).join('');
  return [
    ['watchlist', '自选列表'],
    ['calculator', '数据计算'],
    ['total', '汇总']
  ].map(([id, name]) => `<button class="tab-link${state.tab===id?' active':''}" data-tab="${id}">${name}</button>`).join('') + accounts + btn('add-account', '+', 'id="add-account-btn" title="添加新账户" aria-label="添加新账户"');
}
export function accountView(state, account) {
  const t = totals(state.data, state.quotes),
    rows = t.rows.filter(r => r.accountId === account.id).sort((a, b) => (b.value || 0) - (a.value || 0));
  const stock = rows.every(r => r.value != null) ? rows.reduce((s, r) => s + r.value, 0) : null;
  const attrs = `data-account="${e(account.id)}"`;
  const body = rows.map(r => `<tr><td>${code(r.symbol)}</td><td>${btn('edit-cost',e(r.quote?.name||r.name),`class="plain-name" title="编辑成本与查看盈亏" ${attrs} data-symbol="${r.symbol}"`)}</td><td class="editable-cell" contenteditable="true" data-shares="${r.symbol}" ${attrs}>${quantity(r.shares)}</td><td>${r.quote?Number(r.quote.price.toFixed(3)):'—'}</td><td>${decimal(r.value)}</td><td>${ratio(r.value,t.assets)}</td><td>${btn('delete-holding','删除',`class="delete-btn" ${attrs} data-symbol="${r.symbol}"`)}</td></tr>`).join('');
  const holdingTable = table(['代码', '名称', '数量', '当前值', '小计', '总占比', '操作'], body, 'holdings-table', totalRow('股票合计', stock, t.assets), true);
  const pending = account.pendingBuyOrders.length ? account.pendingBuyOrders : [{
    amount: 0
  }];
  const cashRows = `<tr><td>--</td><td>可用现金</td><td>--</td><td>--</td><td>${field('cash',account.availableCash,`type="number" min="0" step="0.01" aria-label="可用现金" data-cash="${e(account.id)}"`)}</td><td>${ratio(account.availableCash,t.assets)}</td><td>--</td></tr>` + pending.map((order, index) => `<tr><td>--</td><td>未成交买单冻结${index?' '+(index+1):''}</td><td>--</td><td>--</td><td>${field('pending',order.amount,`type="number" min="0" step="0.01" aria-label="未成交买单 ${index+1} 金额" ${attrs} data-pending="${index}"`)}</td><td>${ratio(order.amount,t.assets)}</td><td>${index===0?btn('add-pending','新增买单',attrs):btn('delete-pending','删除',`class="delete-btn" ${attrs} data-index="${index}"`)}</td></tr>`).join('') + totalRow('现金合计', cash(account), t.assets);
  return holdingTable + table([], cashRows, 'cash-table', '', true) + table([], totalRow('账户合计', stock == null ? null : stock + cash(account), t.assets), 'account-total-table', '', true) + `<form class="actions" id="holding-form" ${attrs}><select name="symbol" aria-label="添加持仓证券" required><option value="">请选择项目</option>${options(state)}</select>${field('shares','', 'type="number" min="0" step="any" placeholder="输入数量" aria-label="输入数量" required')}<button type="submit" class="add-holding-btn">添加记录</button></form>`;
}
export function watchlistView(state) {
  const rows = state.data.watchlist.map((r, index) => {
    const q = state.quotes[r.symbol],
      year = q && r.yearStartPrice > 0 ? (q.price / r.yearStartPrice - 1) * 100 : null;
    return `<tr class="watchlist-row" draggable="true" data-index="${index}"><td>${code(r.symbol)}</td><td>${e(q?.name||r.name)}</td><td>${q?Number(q.price.toFixed(3)):'—'}</td><td class="${q?.changePercent>0?'positive':q?.changePercent<0?'negative':''}">${q?q.changePercent.toFixed(2)+'%':'—'}</td><td>${field('yearPrice',r.yearStartPrice||'',`type="number" min="0" step="any" class="year-price" placeholder="手动输入" aria-label="${e(r.name)}年初值" data-year="${r.symbol}"`)}</td><td class="${year>0?'positive':year<0?'negative':''}">${year==null?'—':year.toFixed(2)+'%'}</td><td>${btn('delete-watch','删除',`class="delete-btn" data-symbol="${r.symbol}"`)}</td></tr>`;
  }).join('');
  return table(['代码', '名称', '当前值', '当日变化', '年初值', '年度变化', '操作'], rows, 'watchlist-table') + `<form id="watch-form" class="actions security-add-actions">${field('code','','type="text" maxlength="8" placeholder="输入代码或 SH110081" aria-label="证券代码" required')}<select name="market" class="market-select" aria-label="证券市场"><option value="AUTO">自动识别</option><option value="SH">沪市</option><option value="SZ">深市</option><option value="BJ">北交所</option></select><button type="submit">添加记录</button><div id="security-resolution" class="security-resolution" hidden></div></form>`;
}
export function totalView(state) {
  const t = totals(state.data, state.quotes),
    adjustment = state.data.assetBreakdown.reduce((sum, r) => sum + r.amount, 0);
  const rows = aggregate(t.rows).map(r => `<tr><td>${code(r.symbol)}</td><td>${e(r.name)}</td><td>${quantity(r.shares)}</td><td>${state.quotes[r.symbol]?Number(state.quotes[r.symbol].price.toFixed(3)):'—'}</td><td>${decimal(r.value)}</td><td>${ratio(r.value,t.assets)}</td></tr>`).join('');
  const breakdown = state.data.assetBreakdown.map((r, i) => `<tr><td contenteditable="true" class="editable-cell" data-adjust-description="${i}">${e(r.description)}</td><td contenteditable="true" class="editable-cell" data-adjust-amount="${i}">${money(r.amount)}</td><td>${btn('delete-adjustment','删除',`class="delete-btn" data-index="${i}"`)}</td></tr>`).join('');
  const val = n => state.private ? '******' : money(n);
  return `<div class="total-summary-toolbar">${btn('summary','生成盘后总结','id="generate-daily-summary-btn"')}</div>` + table(['代码', '名称', '总数量', '当前值', '合计金额', '占比'], rows, 'total-holdings-table', totalRow('股票合计', t.stock, t.assets, 6) + totalRow('现金合计', t.cash, t.assets, 6)) + `<section class="asset-breakdown-section"><h3>调整明细</h3>${table(['说明','调整值','操作'],breakdown)}<form id="adjustment-form" class="actions">${field('description','','type="text" placeholder="输入说明，如：其他项目" aria-label="调整说明" required')}${field('amount','','type="number" step="0.01" placeholder="输入数值，正数表示扣减" aria-label="调整值" required')}<button type="submit">添加项目</button></form><div class="net-asset-summary"><div class="summary-row"><span class="label">合计金额:</span><span class="value">${val(t.assets)}</span></div><div class="summary-row"><span class="label">调整项目合计:</span><span class="value">${val(adjustment)}</span></div><div class="summary-row net-asset-row"><span class="label">最终合计:</span><span class="value">${val(t.net)}</span></div></div></section>`;
}
export function calculatorView(state) {
  return `<div class="calculator-container"><div class="calc-section" id="calc-stock-selector"><label for="calc-stock-select">计算项目:</label><select id="calc-stock-select"><option value="">-- 请选择项目 --</option>${options(state)}</select><div class="price-display">当前值: <input type="number" id="calc-current-price" min="0" step="0.001" placeholder="0.00" aria-label="计算价格"> ${btn('reset-price','重置','title="重置为当前值"')}</div></div>` + [
      ['amount', '按金额计算占比', '金额', '目标金额', '对应数量', 'shares', '对应占比', 'position'],
      ['shares', '按数量计算占比', '数量', '目标数量', '对应金额', 'amount', '对应占比', 'position'],
      ['position', '按占比计算', '占比(%)', '目标占比，如 5.5', '对应金额', 'amount', '对应数量', 'shares']
    ].map(([key, title, label, placeholder, first, fkey, second, skey]) => `<section class="calc-section"><h4>${title}</h4><div class="calc-input-group"><label for="calc-by-${key}-input">${label}</label><input id="calc-by-${key}-input" type="number" min="0" step="any" placeholder="${placeholder}"></div><p>${first}: <strong id="calc-by-${key}-${fkey}">0</strong>${fkey==='amount'?' 元':''}</p><p>${second}: <strong id="calc-by-${key}-${skey}">0${skey==='position'?'.00%':''}</strong></p></section>`).join('') +
    `<section class="calc-section grid-calculator"><h4>价格网格</h4>${table(['上浮','目标值','下浮','目标值'],[1,2,3,5,10].map((pct,index)=>`<tr>${['up','down'].map(type=>`<td><input type="number" class="grid-percent-input" data-row="${index}" data-type="${type}" value="${type==='up'?pct:-pct}" step="0.1" aria-label="${type==='up'?'上浮':'下浮'}比例 ${index+1}">%</td><td><input type="number" class="grid-price-input" data-row="${index}" data-type="${type}" min="0" step="0.001" aria-label="${type==='up'?'上浮':'下浮'}目标值 ${index+1}"></td>`).join('')}</tr>`).join(''))}</section></div>`;
}
