/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { ViewRenderer } from '../modules/view-renderer.js';

describe('ViewRenderer market-aware rendering', () => {
    let appData;
    let stockInfoCache;
    let renderer;

    beforeEach(() => {
        document.body.innerHTML = `
            <div id="accounts"></div>
            <table id="watchlist"></table>
            <table id="total"></table>
        `;
        appData = {
            settings: { isPrivacyMode: false, yesterdayAssets: 0, totalCost: 0 },
            assetBreakdown: [],
            ytdData: {},
            watchlist: [
                { code: '000001', market: 'SH', symbol: 'SH000001', alertConfig: {}, showInPopup: false },
                { code: '000001', market: 'SZ', symbol: 'SZ000001', alertConfig: {}, showInPopup: false }
            ],
            accounts: [{
                id: 'acc1',
                name: '账户',
                cash: 0,
                holdings: [
                    { code: '000001', market: 'SZ', symbol: 'SZ000001', shares: 2 },
                    { code: '000001', market: 'SH', symbol: 'SH000001', shares: 1 }
                ]
            }]
        };
        stockInfoCache = {
            SH000001: { name: '上证指数', price: 3600 },
            SZ000001: { name: '平安银行', price: 12 }
        };
        renderer = new ViewRenderer({
            getAppData: () => appData,
            getStockInfoCache: () => stockInfoCache,
            getActiveTabId: () => 'acc1'
        });
    });

    it('keeps same-code securities separated in watchlist and holdings', () => {
        renderer.renderWatchlist('watchlist');
        renderer.renderAccountContents('accounts');
        renderer.renderTotalHoldings('total');

        expect(document.querySelectorAll('#watchlist tbody tr')).toHaveLength(2);
        expect(document.querySelector('#watchlist [data-symbol="SH000001"] .name-cell').textContent).toBe('上证指数');
        expect(document.querySelector('#watchlist [data-symbol="SZ000001"] .name-cell').textContent).toBe('平安银行');
        expect([...document.querySelectorAll('#acc1 .add-code-input option')].map(option => option.value))
            .toEqual(['', 'SH000001', 'SZ000001']);
        expect(document.querySelectorAll('#total tbody tr')).toHaveLength(2);
    });

    it('sorts account and total holdings by position descending without mutating stored order', () => {
        const storedOrder = appData.accounts[0].holdings.map(holding => holding.symbol);

        renderer.renderAccountContents('accounts');
        renderer.renderTotalHoldings('total');

        expect([...document.querySelectorAll('#acc1 .holding-row')].map(row => row.dataset.symbol))
            .toEqual(['SH000001', 'SZ000001']);
        expect([...document.querySelectorAll('#total tbody tr')].map(row => row.children[1].textContent))
            .toEqual(['上证指数', '平安银行']);
        expect(appData.accounts[0].holdings.map(holding => holding.symbol)).toEqual(storedOrder);
    });

    it('renders editable cash and cash position in a fixed account footer row', () => {
        renderer.renderAccountContents('accounts');

        const cashRow = document.querySelector('#acc1 .account-cash-row');
        expect(cashRow).not.toBeNull();
        expect(cashRow.querySelector('.cash-input').value).toBe('0');
        expect(cashRow.querySelector('.cash-position-ratio').textContent).toBe('0.000%');
        expect(document.querySelector('#acc1 .account-summary .cash-input')).toBeNull();
        expect(document.querySelector('#acc1 .account-summary .cash-position-ratio')).toBeNull();
    });
});
