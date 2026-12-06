import {
  test
} from 'node:test';
import assert from 'node:assert/strict';
import {
  overview,
  navigation,
  accountView,
  watchlistView,
  calculatorView,
  totalView
} from '../public/assets/views.js';
const state = {
  data: {
    accounts: [{
      id: 'a',
      name: '<账户>',
      availableCash: 100,
      pendingBuyOrders: [{
        amount: 50
      }],
      holdings: [{
        symbol: 'SH600036',
        name: '招商银行',
        shares: 10,
        costAmount: 80
      }]
    }],
    watchlist: [{
      symbol: 'SH600036',
      name: '招商银行',
      yearStartPrice: 8
    }],
    settings: {
      totalCost: 200,
      yesterdayAssets: 240
    },
    assetBreakdown: [],
    notes: ''
  },
  quotes: {
    SH600036: {
      name: '招商银行',
      price: 10,
      changePercent: 1
    }
  },
  history: [],
  tab: 'a',
  private: false
};
test('概览五列、原标签顺序和转义保留', () => {
  assert.equal((overview(state).match(/class="summary-card"/g) || []).length, 5);
  const html = navigation(state);
  assert.ok(html.indexOf('自选列表') < html.indexOf('数据计算'));
  assert.ok(html.indexOf('汇总') < html.indexOf('&lt;账户&gt;'));
  assert.ok(overview({
    ...state,
    private: true
  }).includes('******'));
});
test('当前合计显示无分隔符整数，汇总遵循扣减规则并保留隐私遮罩', () => {
  const sample = {
    ...state,
    data: {
      ...state.data,
      accounts: [{...state.data.accounts[0], availableCash: 1611400.20, pendingBuyOrders: [{amount: 10}]}],
      assetBreakdown: [{description: '调整', amount: 50}]
    }
  };
  assert.match(overview(sample), /data-copy-current[^>]*>1611510<\/span>/);
  const html = totalView(sample);
  assert.match(html, /合计金额:<\/span><span class="value">1,611,510\.20/);
  assert.match(html, /最终合计:<\/span><span class="value">1,611,460\.20/);
  assert.equal((totalView({...sample, private: true}).match(/\*\*\*\*\*\*/g) || []).length, 3);
});
test('账户沿用七列及独立现金/合计表，自选不包含插件控件', () => {
  const html = accountView(state, state.data.accounts[0]);
  assert.equal((html.match(/<th>/g) || []).length, 7);
  for (const name of ['holdings-table', 'cash-table', 'account-total-table', '未成交买单冻结']) assert.ok(html.includes(name));
  const watch = watchlistView(state);
  assert.ok(!watch.includes('提醒(上/下%)'));
  assert.ok(!watch.includes('showInPopup'));
  assert.ok(watch.includes('year-price'));
});
test('三组计算与原网格五档完整，总览不插入额外历史区域', () => {
  const html = calculatorView(state);
  for (const label of ['按金额计算占比', '按数量计算占比', '按占比计算', '价格网格']) assert.ok(html.includes(label));
  for (const value of [1, 2, 3, 5, 10]) assert.ok(html.includes(`value="${value}"`));
  assert.ok(!totalView(state).includes('history-details'));
});
