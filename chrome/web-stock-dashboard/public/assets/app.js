import {
  api
} from './api.js';
import {
  money,
  totals,
  cash,
  escape as e
} from './model.js';
import {
  overview,
  navigation,
  accountView,
  watchlistView,
  totalView,
  calculatorView
} from './views.js';

const $ = selector => document.querySelector(selector);
const state = {
  data: null,
  revision: 0,
  quotes: {},
  history: [],
  tab: null,
  dirty: false,
  busy: false,
  private: true
};
let editorSubmit, refreshing = false,
  revealTimer, dragIndex = null;

function message(text = '') {
  $('#message').textContent = text;
  $('#message').hidden = !text;
}

function status() {
  $('#save').disabled = !state.dirty || state.busy;
  $('#save-state').textContent = state.busy ? '正在处理…' : state.dirty ? '有未保存修改' : `已保存 · 版本 ${state.revision}`;
}

function dirty() {
  state.dirty = true;
  status();
}

function account(id) {
  return state.data.accounts.find(a => a.id === id);
}

function validNumber(value, min = -1e14) {
  const n = Number(String(value).replaceAll(',', '').trim());
  if (!Number.isFinite(n) || n < min || n > 1e14) throw Error('请输入有效数值');
  return n;
}

function renderOverview() {
  if (!state.data) return;
  $('#overview').innerHTML = overview(state);
  $('#toggle-privacy-btn').textContent = state.private ? '显示' : '隐藏';
}

function renderContent() {
  if (!state.data) return;
  const a = account(state.tab);
  $('#content').innerHTML = a ? accountView(state, a) : state.tab === 'watchlist' ? watchlistView(state) : state.tab === 'calculator' ? calculatorView(state) : totalView(state);
  if (state.tab === 'calculator') calculate();
}

function render() {
  if (!state.data) return;
  if (!account(state.tab) && !['watchlist', 'calculator', 'total'].includes(state.tab)) state.tab = state.data.accounts[0]?.id || 'watchlist';
  renderOverview();
  $('#tabs-container').innerHTML = navigation(state);
  renderContent();
  $('#notes-textarea').value = state.data.notes;
  status();
}

function confirmAction(text, {
  title = '确认操作',
  danger = false,
  confirmText = danger ? '确认删除' : '确认'
} = {}) {
  $('#confirm-title').textContent = title;
  $('#confirm-message').textContent = text;
  $('#confirm-dialog').classList.toggle('is-danger', danger);
  $('#confirm-modal-confirm').textContent = confirmText;
  $('#confirm-dialog').showModal();
  return new Promise(resolve => {
    const finish = result => {
      $('#confirm-dialog').close();
      resolve(result);
    };
    $('#confirm-modal-confirm').onclick = () => finish(true);
    $('#confirm-modal-cancel').onclick = () => finish(false);
    $('#confirm-dialog').oncancel = event => {
      event.preventDefault();
      finish(false);
    };
  });
}
async function run(task) {
  if (state.busy) return;
  state.busy = true;
  status();
  $('#content').inert = true;
  $('#notes-textarea').disabled = true;
  try {
    await task();
  } catch (error) {
    message(error.message);
  } finally {
    state.busy = false;
    $('#content').inert = false;
    $('#notes-textarea').disabled = false;
    status();
  }
}
async function save() {
  if (!state.dirty) return;
  const result = await api('portfolio', {
    method: 'PUT',
    body: {
      revision: state.revision,
      data: state.data
    }
  });
  state.revision = result.revision;
  state.dirty = false;
  status();
  message('修改已保存到服务器。');
}
async function load() {
  const [p, h] = await Promise.all([api('portfolio'), api('snapshots')]);
  state.data = p.data;
  state.revision = p.revision;
  state.history = h.snapshots;
  state.dirty = false;
  state.quotes = {};
  render();
  await refreshQuotes();
}

function timeDisplay() {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai'
  }).format(new Date()).split(':');
  $('#last-update-time').innerHTML = parts.map((part, i) => `<span class="time-digit-group">${part.split('').map(digit=>`<span class="time-digit">${digit}</span>`).join('')}</span>${['时','分','秒'][i]}`).join(' ');
}
async function refreshQuotes() {
  if (!state.data || refreshing) return;
  refreshing = true;
  try {
    const symbols = [...new Set([...state.data.watchlist, ...state.data.accounts.flatMap(a => a.holdings)].map(s => s.symbol))];
    const result = await api(`quotes?symbols=${symbols.join(',')}`);
    state.quotes = result.quotes;
    $('#quote-state').textContent = result.missing.length ? `行情缺失：${result.missing.join('、')}` : '';
    timeDisplay();
  } catch (error) {
    state.quotes = {};
    $('#quote-state').textContent = `行情不可用：${error.message}`;
  } finally {
    refreshing = false;
    const active = document.activeElement;
    const editing = active?.matches('input,select,textarea,[contenteditable=true]');
    if (!editing && !$('dialog[open]')) {
      renderOverview();
      if (state.tab !== 'calculator') renderContent();
    }
  }
}

function edit(title, fields, submit) {
  $('#editor-title').textContent = title;
  $('#editor-fields').innerHTML = fields;
  $('#editor-error').textContent = '';
  editorSubmit = submit;
  $('#editor').showModal();
}
const input = (name, label, value = '', type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" value="${e(value)}" required ${extra}></label>`;

function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({
    format: 'web-stock-dashboard',
    data: state.data,
    snapshots: state.history
  }, null, 2)], {
    type: 'application/json'
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `stock-backup-${new Date().toISOString().slice(0,10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// 只更新数字，保留用户当前焦点和输入控件，避免行内编辑触发表格重建。
function syncAccountValues() {
  const a = account(state.tab);
  if (!a) return;
  const t = totals(state.data, state.quotes),
    rows = t.rows.filter(r => r.accountId === a.id);
  const fixed = n => n == null ? '—' : n.toFixed(2),
    ratio = n => n == null || t.assets == null ? '—' : `${t.assets>0?(n/t.assets*100).toFixed(3):'0.000'}%`;
  document.querySelectorAll('.holdings-table tbody tr').forEach(row => {
    const symbol = row.querySelector('[data-shares]')?.dataset.shares;
    const holding = rows.find(r => r.symbol === symbol);
    if (holding) {
      row.cells[4].textContent = fixed(holding.value);
      row.cells[5].textContent = ratio(holding.value);
    }
  });
  const stock = rows.every(r => r.value != null) ? rows.reduce((sum, r) => sum + r.value, 0) : null;
  const stockRow = $('.holdings-table tfoot tr');
  if (stockRow) {
    stockRow.cells[4].innerHTML = `<b>${fixed(stock)}</b>`;
    stockRow.cells[5].innerHTML = `<b>${ratio(stock)}</b>`;
  }
  document.querySelectorAll('.cash-table tbody tr').forEach((row, index, list) => {
    const value = index === 0 ? a.availableCash : index === list.length - 1 ? cash(a) : a.pendingBuyOrders[index - 1]?.amount || 0;
    row.cells[5].textContent = ratio(value);
    if (index === list.length - 1) {
      row.cells[4].innerHTML = `<b>${fixed(value)}</b>`;
      row.cells[5].innerHTML = `<b>${ratio(value)}</b>`;
    }
  });
  const totalRow = $('.account-total-table tr');
  if (totalRow) {
    const value = stock == null ? null : stock + cash(a);
    totalRow.cells[4].innerHTML = `<b>${fixed(value)}</b>`;
    totalRow.cells[5].innerHTML = `<b>${ratio(value)}</b>`;
  }
}

function syncNetValues() {
  const t = totals(state.data, state.quotes),
    adjustment = state.data.assetBreakdown.reduce((sum, row) => sum + row.amount, 0);
  document.querySelectorAll('.net-asset-summary .value').forEach((node, index) => {
    node.textContent = state.private && !node.closest('.summary-row').classList.contains('privacy-revealed') ? '******' : money([t.assets, adjustment, t.net][index]);
  });
}

function calculate(changed) {
  const priceInput = $('#calc-current-price');
  if (!priceInput) return;
  const price = Number(priceInput.value),
    total = totals(state.data, state.quotes).assets;
  const val = id => Number($(id).value) || 0;
  const set = (id, value) => {
    $(id).textContent = value;
  };
  const amount = val('#calc-by-amount-input'),
    shares = val('#calc-by-shares-input'),
    position = val('#calc-by-position-input');
  set('#calc-by-amount-shares', price > 0 ? Math.floor(amount / price).toLocaleString() : '0');
  set('#calc-by-amount-position', total > 0 ? (amount / total * 100).toFixed(2) + '%' : '0.00%');
  set('#calc-by-shares-amount', money(shares * price));
  set('#calc-by-shares-position', total > 0 ? (shares * price / total * 100).toFixed(2) + '%' : '0.00%');
  set('#calc-by-position-amount', total == null ? '—' : money(total * position / 100));
  set('#calc-by-position-shares', total != null && price > 0 ? Math.floor(total * position / 100 / price).toLocaleString() : '0');
  if (changed?.classList.contains('grid-price-input')) {
    const sibling = $(`.grid-percent-input[data-row="${changed.dataset.row}"][data-type="${changed.dataset.type}"]`);
    sibling.value = price > 0 ? ((Number(changed.value) / price - 1) * 100).toFixed(2) : '';
    return;
  }
  document.querySelectorAll('.grid-percent-input').forEach(node => {
    $(`.grid-price-input[data-row="${node.dataset.row}"][data-type="${node.dataset.type}"]`).value = price > 0 ? (price * (1 + Number(node.value) / 100)).toFixed(3) : '';
  });
}
const actions = {
  export: exportData,
  import() {
    $('#import-file').click();
  },
  async reload() {
    if (!state.dirty || await confirmAction('丢弃尚未保存的修改并重新加载服务器数据？')) {
      await load();
      message();
    }
  },
  async logout() {
    if (state.dirty && !await confirmAction('尚有未保存修改，确定退出？')) return;
    await api('logout', {
      method: 'POST',
      body: {}
    });
    state.dirty = false;
    location.assign('/stock/login');
  },
  privacy() {
    clearTimeout(revealTimer);
    if (state.private) {
      state.private = false;
      renderOverview();
      if (state.tab === 'total') renderContent();
      revealTimer = setTimeout(() => {
        state.private = true;
        renderOverview();
        if (state.tab === 'total') renderContent();
      }, 2000);
    } else {
      state.private = true;
      renderOverview();
      if (state.tab === 'total') renderContent();
    }
  },
  async settle() {
    if (!await confirmAction('确定要更新当前基准吗？同时会保存今日持仓快照。', {
        title: '更新当前基准',
        confirmText: '确认更新'
      })) return;
    await save();
    const result = await api('settle', {
      method: 'POST',
      body: {
        revision: state.revision
      }
    });
    state.data = result.data;
    state.revision = result.revision;
    state.history = (await api('snapshots')).snapshots;
    render();
    message('基准和今日快照已保存。');
  },
  'add-account'() {
    edit('添加新账户', input('name', '账户名称', '', 'text', 'maxlength="200"'), values => {
      if (!values.name.trim()) throw Error('请输入账户名称');
      const a = {
        id: crypto.randomUUID(),
        name: values.name.trim(),
        availableCash: 0,
        pendingBuyOrders: [],
        holdings: []
      };
      state.data.accounts.push(a);
      state.tab = a.id;
    });
  },
  async 'delete-account'(node) {
    const a = account(node.dataset.account);
    if (a && await confirmAction(`确定删除账户“${a.name}”吗？该账户的持仓和现金数据也会一并删除。`, {
        title: '删除账户',
        danger: true
      })) {
      state.data.accounts = state.data.accounts.filter(row => row.id !== a.id);
      state.tab = null;
      dirty();
      render();
    }
  },
  async 'delete-holding'(node) {
    if (await confirmAction('确定删除这条持仓记录吗？', {
        title: '删除持仓',
        danger: true
      })) {
      const a = account(node.dataset.account);
      a.holdings = a.holdings.filter(h => h.symbol !== node.dataset.symbol);
      dirty();
      render();
    }
  },
  'edit-cost'(node) {
    const h = account(node.dataset.account).holdings.find(h => h.symbol === node.dataset.symbol);
    const q = state.quotes[h.symbol];
    edit('持仓成本', input('costAmount', '总成本金额', h.costAmount, 'number', 'min="0" step="0.01"') + `<p class="hint">浮动盈亏：${q?money(h.shares*q.price-h.costAmount):'行情缺失'} 元</p>`, values => {
      h.costAmount = validNumber(values.costAmount, 0);
    });
  },
  'add-pending'(node) {
    const a = account(node.dataset.account);
    if (!a.pendingBuyOrders.length) a.pendingBuyOrders.push({
      amount: 0
    });
    a.pendingBuyOrders.push({
      amount: 0
    });
    dirty();
    renderContent();
  },
  'delete-pending'(node) {
    account(node.dataset.account).pendingBuyOrders.splice(Number(node.dataset.index), 1);
    dirty();
    renderContent();
  },
  async 'delete-watch'(node) {
    if (await confirmAction('确定从自选列表中删除这个项目吗？', {
        title: '删除自选项目',
        danger: true
      })) {
      state.data.watchlist = state.data.watchlist.filter(w => w.symbol !== node.dataset.symbol);
      dirty();
      renderContent();
    }
  },
  async 'delete-adjustment'(node) {
    if (await confirmAction('确定删除这条调整明细吗？', {
        title: '删除调整项',
        danger: true
      })) {
      state.data.assetBreakdown.splice(Number(node.dataset.index), 1);
      dirty();
      renderContent();
    }
  },
  'reset-price'() {
    const symbol = $('#calc-stock-select').value;
    $('#calc-current-price').value = state.quotes[symbol]?.price || '';
    calculate();
  },
  'close-dialog'() {
    $('#editor').close();
  },
  'close-summary'() {
    $('#summary-dialog').close();
  },
  history() {
    $('#summary-dialog h3').textContent = '历史快照';
    $('#daily-summary-output').value = state.history.length ? state.history.map(row => `${row.date}\n总资产：${money(row.totalAssets)}\n${row.holdings.map(h=>`${h.symbol} ${h.name} ${h.shares} 股`).join('\n')}`).join('\n\n') : '暂无历史快照。请在收盘后更新基准。';
    $('#daily-summary-copy-status').textContent = '';
    $('#summary-dialog').showModal();
  },
  async summary() {
    $('#summary-dialog h3').textContent = '每日盘后总结';
    await save();
    const result = await api('summary');
    $('#daily-summary-output').value = result.text;
    $('#daily-summary-copy-status').textContent = '';
    $('#summary-dialog').showModal();
  },
  async 'copy-summary'() {
    await navigator.clipboard.writeText($('#daily-summary-output').value);
    $('#daily-summary-copy-status').textContent = '已复制';
  },
  'choose-security'(node) {
    addWatch(node.dataset.symbol, node.dataset.name);
  },
};

function addWatch(symbol, name) {
  if (state.data.watchlist.some(w => w.symbol === symbol)) throw Error('此证券已在自选列表中');
  state.data.watchlist.push({
    symbol,
    name,
    yearStartPrice: 0
  });
  dirty();
  renderContent();
}
async function submitForm(form) {
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'holding-form') {
    const a = account(form.dataset.account),
      shares = validNumber(values.shares, 0),
      symbol = values.symbol;
    if (!symbol || shares <= 0) throw Error('请选择证券并填写大于零的数量');
    const existing = a.holdings.find(h => h.symbol === symbol),
      q = state.quotes[symbol],
      security = state.data.watchlist.find(w => w.symbol === symbol) || a.holdings.find(h => h.symbol === symbol) || {
        name: symbol
      };
    if (existing) {
      existing.shares += shares;
      existing.costAmount += shares * (q?.price || 0);
    } else a.holdings.push({
      symbol,
      name: security.name,
      shares,
      costAmount: shares * (q?.price || 0),
      yearStartPrice: 0
    });
    dirty();
    render();
  } else if (form.id === 'watch-form') {
    let code = values.code.trim().toUpperCase(),
      symbols = [];
    if (/^(SH|SZ|BJ)\d{6}$/.test(code)) symbols = [code];
    else if (/^\d{6}$/.test(code)) symbols = (values.market === 'AUTO' ? ['SH', 'SZ', 'BJ'] : [values.market]).map(m => m + code);
    else throw Error('请输入六位代码或带 SH/SZ/BJ 前缀的完整代码');
    const result = await api(`quotes?symbols=${symbols.join(',')}`);
    Object.assign(state.quotes, result.quotes);
    const candidates = Object.entries(result.quotes);
    if (!candidates.length) throw Error('未找到有效证券，请核对代码和市场');
    if (candidates.length === 1) addWatch(candidates[0][0], candidates[0][1].name);
    else {
      const box = $('#security-resolution');
      box.hidden = false;
      box.innerHTML = '请选择市场： ' + candidates.map(([symbol, q]) => `<button type="button" data-action="choose-security" data-symbol="${symbol}" data-name="${e(q.name)}">${symbol} ${e(q.name)}</button>`).join('');
    }
  } else if (form.id === 'adjustment-form') {
    state.data.assetBreakdown.push({
      description: values.description,
      amount: validNumber(values.amount)
    });
    dirty();
    renderContent();
  }
}
$('#save').addEventListener('click', () => run(save));
document.addEventListener('click', event => {
  const node = event.target.closest('[data-action],[data-tab]');
  if (!node || state.busy || !state.data) return;
  if (node.dataset.action && actions[node.dataset.action]) {
    event.stopPropagation();
    run(() => actions[node.dataset.action](node));
  } else if (node.dataset.tab && node.dataset.tab !== state.tab) {
    state.tab = node.dataset.tab;
    render();
  }
});
document.addEventListener('keydown', event => {
  if (event.target.matches('.tab-delete-btn') && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    event.target.click();
  }
  if (event.target.isContentEditable && event.key === 'Enter') {
    event.preventDefault();
    event.target.blur();
  }
});
$('#editor-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    editorSubmit(Object.fromEntries(new FormData(event.target)));
    dirty();
    $('#editor').close();
    render();
    refreshQuotes();
  } catch (error) {
    $('#editor-error').textContent = error.message;
  }
});
$('#content').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  run(() => submitForm(form));
});
$('#notes-textarea').addEventListener('input', event => {
  if (state.data) {
    state.data.notes = event.target.value;
    dirty();
  }
});
$('#overview').addEventListener('pointerover', event => {
  const card = event.target.closest('.summary-card');
  if (!state.private || !card || card.contains(event.relatedTarget)) return;
  const template = document.createElement('template');
  template.innerHTML = overview({
    ...state,
    private: false
  });
  const index = [...$('#overview').children].indexOf(card);
  card.querySelector('.value').textContent = template.content.children[index].querySelector('.value').textContent;
  card.classList.add('privacy-revealed');
});
$('#overview').addEventListener('pointerout', event => {
  const card = event.target.closest('.summary-card');
  if (state.private && card && !card.contains(event.relatedTarget)) {
    card.querySelector('.value').textContent = '******';
    card.classList.remove('privacy-revealed');
  }
});
$('#overview').addEventListener('dblclick', async event => {
  const node = event.target.closest('[data-copy-current]');
  if (!node || node.textContent === '******') return;
  const value = totals(state.data, state.quotes).assets;
  if (value == null) return;
  try {
    await navigator.clipboard.writeText(String(Math.round(value)));
    message('当前合计已复制');
  } catch {
    message('复制失败，请手动复制数值');
  }
});
$('#content').addEventListener('pointerover', event => {
  const row = event.target.closest('.net-asset-summary .summary-row');
  if (!state.private || !row || row.contains(event.relatedTarget)) return;
  row.classList.add('privacy-revealed');
  syncNetValues();
});
$('#content').addEventListener('pointerout', event => {
  const row = event.target.closest('.net-asset-summary .summary-row');
  if (!state.private || !row || row.contains(event.relatedTarget)) return;
  row.classList.remove('privacy-revealed');
  syncNetValues();
});
window.addEventListener('blur', () => {
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
    state.private = true;
    renderOverview();
    syncNetValues();
  }
});
document.addEventListener('focusout', event => {
  const node = event.target;
  if (!state.data || state.busy) return;
  try {
    if (node.dataset.base) {
      state.data.settings[node.dataset.base] = validNumber(node.textContent, 0);
      dirty();
      renderOverview();
    }
    if (node.dataset.accountName) {
      const a = account(node.dataset.accountName),
        name = node.textContent.trim().slice(0, 200);
      if (name && name !== a.name) {
        a.name = name;
        dirty();
      } else node.textContent = a.name;
    }
    if (node.dataset.shares) {
      const h = account(node.dataset.account).holdings.find(h => h.symbol === node.dataset.shares);
      const shares = validNumber(node.textContent, 0);
      if (h.shares !== shares) {
        h.shares = shares;
        dirty();
        renderOverview();
        syncAccountValues();
      }
      node.textContent = h.shares.toLocaleString('zh-CN', {
        maximumFractionDigits: 3
      });
    }
    if (node.dataset.adjustDescription !== undefined) {
      state.data.assetBreakdown[Number(node.dataset.adjustDescription)].description = node.textContent.slice(0, 200);
      dirty();
    }
    if (node.dataset.adjustAmount !== undefined) {
      state.data.assetBreakdown[Number(node.dataset.adjustAmount)].amount = validNumber(node.textContent);
      node.textContent = money(state.data.assetBreakdown[Number(node.dataset.adjustAmount)].amount);
      dirty();
      syncNetValues();
    }
  } catch (error) {
    message(error.message);
    render();
  }
});

function handleNumericChange(event) {
  const node = event.target;
  try {
    if (node.dataset.cash) {
      account(node.dataset.cash).availableCash = validNumber(node.value, 0);
      dirty();
      renderOverview();
      syncAccountValues();
    }
    if (node.dataset.pending !== undefined) {
      const a = account(node.dataset.account),
        index = Number(node.dataset.pending);
      if (!a.pendingBuyOrders[index]) a.pendingBuyOrders[index] = {
        amount: 0
      };
      a.pendingBuyOrders[index].amount = validNumber(node.value, 0);
      dirty();
      renderOverview();
      syncAccountValues();
    }
    if (node.dataset.year) {
      const base = validNumber(node.value, 0);
      state.data.watchlist.find(w => w.symbol === node.dataset.year).yearStartPrice = base;
      const price = state.quotes[node.dataset.year]?.price,
        cell = node.closest('tr').cells[5],
        pct = price && base ? (price / base - 1) * 100 : null;
      cell.textContent = pct == null ? '—' : pct.toFixed(2) + '%';
      cell.className = pct > 0 ? 'positive' : pct < 0 ? 'negative' : '';
      dirty();
    }
    if (node.id === 'calc-stock-select') {
      $('#calc-current-price').value = state.quotes[node.value]?.price || '';
      calculate();
    }
  } catch (error) {
    message(error.message);
    render();
  }
}
$('#content').addEventListener('change', handleNumericChange);
$('#content').addEventListener('input', event => {
  if (state.tab === 'calculator') calculate(event.target);
  else if (event.target.matches('[data-cash],[data-pending],[data-year]')) handleNumericChange(event);
});
$('#content').addEventListener('dragstart', event => {
  const row = event.target.closest('.watchlist-row');
  if (!row || event.target.closest('input,button')) {
    event.preventDefault();
    return;
  }
  dragIndex = Number(row.dataset.index);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(dragIndex));
  row.classList.add('dragging');
});
$('#content').addEventListener('dragover', event => {
  if (event.target.closest('.watchlist-row')) event.preventDefault();
});
$('#content').addEventListener('drop', event => {
  const row = event.target.closest('.watchlist-row');
  if (!row || dragIndex == null) return;
  event.preventDefault();
  const [entry] = state.data.watchlist.splice(dragIndex, 1);
  state.data.watchlist.splice(Number(row.dataset.index), 0, entry);
  dragIndex = null;
  dirty();
  renderContent();
});
$('#content').addEventListener('dragend', () => {
  dragIndex = null;
  document.querySelectorAll('.dragging').forEach(n => n.classList.remove('dragging'));
});
$('#import-file').addEventListener('change', event => {
  const file = event.target.files[0];
  run(async () => {
    try {
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) throw Error('文件不能超过 4MB');
      const document = JSON.parse(await file.text());
      if (!await confirmAction('导入会替换当前组合与全部历史快照，请先导出备份。继续？', {
          title: '导入数据',
          danger: true
        })) return;
      const result = await api('import', {
        method: 'POST',
        body: {
          revision: state.revision,
          document
        }
      });
      state.data = result.data;
      state.revision = result.revision;
      state.dirty = false;
      state.quotes = {};
      state.tab = null;
      state.history = (await api('snapshots')).snapshots;
      render();
      await refreshQuotes();
      message('导入并保存成功。');
    } finally {
      event.target.value = '';
    }
  });
});
window.addEventListener('beforeunload', event => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshQuotes();
});
setInterval(() => {
  if (!document.hidden && !state.busy) refreshQuotes();
}, 15000);
load().catch(error => {
  message(error.message);
  $('#save-state').textContent = '加载失败，请重新加载';
});
