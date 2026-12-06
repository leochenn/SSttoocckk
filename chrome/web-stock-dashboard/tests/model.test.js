import {
  test
} from 'node:test';
import assert from 'node:assert/strict';
import {
  cash,
  totals,
  escape,
  change,
  aggregate
} from '../public/assets/model.js';
const data = {
  accounts: [{
    id: 'a',
    name: '测试',
    availableCash: 100,
    pendingBuyOrders: [{
      amount: 50
    }],
    holdings: [{
      symbol: 'SH600036',
      shares: 10,
      costAmount: 80
    }]
  }],
  assetBreakdown: [{
    amount: 20
  }]
};
test('现金含冻结资金，调整不改变总资产与仓位分母', () => {
  assert.equal(cash(data.accounts[0]), 150);
  const result = totals(data, {
    SH600036: {
      price: 12
    }
  });
  assert.equal(result.assets, 270);
  assert.equal(result.net, 250);
  assert.equal(result.cost, 80);
  assert.equal(totals({...data, assetBreakdown: [{amount: -20}]}, {SH600036: {price: 12}}).net, 290);
});
test('行情缺失使资产不可计算，不能默认为零', () => {
  const result = totals(data, {});
  assert.equal(result.assets, null);
  assert.equal(result.stock, null);
  assert.equal(result.cash, 150);
});
test('基准未设置时不展示虚构收益率，文本输出转义', () => {
  assert.equal(change(100, 0), null);
  assert.equal(change(null, 100), null);
  assert.equal(change(110, 100).toFixed(2), '10.00');
  assert.equal(escape('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
});
test('跨账户合并同一证券，缺失价格不能伪装成完整市值', () => {
  const rows = [{
    symbol: 'SH600036',
    shares: 100,
    costAmount: 1000,
    value: 1200
  }, {
    symbol: 'SH600036',
    shares: 200,
    costAmount: 2000,
    value: 2400
  }];
  const [result] = aggregate(rows);
  assert.equal(result.shares, 300);
  assert.equal(result.value, 3600);
  assert.equal(result.costAmount, 3000);
  assert.equal(aggregate([...rows, {
    ...rows[0],
    value: null
  }])[0].value, null);
});
