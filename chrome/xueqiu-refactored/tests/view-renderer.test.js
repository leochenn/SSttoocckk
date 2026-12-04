/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { ViewRenderer } from '../modules/view-renderer.js';

describe('ViewRenderer market-aware rendering', () => {
    let appData;
    let stockInfoCache;
    let renderer;

    beforeEach(() => {
        document.body.innerHTML = `
            <button id="toggle-privacy-btn">隐藏</button>
            <div class="summary-card"><span class="value" id="summary-realtime-assets"></span></div>
            <div class="summary-card"><span class="value" id="summary-yesterday-assets"></span></div>
            <div class="summary-card"><span class="value" id="summary-today-pl"></span></div>
            <div class="summary-card"><span class="value" id="summary-ytd-pl"></span></div>
            <div class="summary-card"><span class="value" id="summary-total-cost"></span></div>
            <div class="net-asset-summary">
                <div class="summary-row"><span class="value" id="total-assets-display"></span></div>
                <div class="summary-row"><span class="value" id="total-deductions-display"></span></div>
                <div class="summary-row"><span class="value" id="personal-net-assets-display"></span></div>
            </div>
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
                availableCash: 1000,
                pendingBuyOrders: [
                    { id: 'order1', amount: 200 },
                    { id: 'order2', amount: 300 }
                ],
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
        expect([...document.querySelectorAll('#total tfoot tr')].map(row => row.children[1].textContent))
            .toEqual(['股票合计', '现金合计']);
        expect(document.querySelector('#total .total-stock-row').children[4].textContent).toBe('3624.00');
        expect(document.querySelector('#total .total-stock-row').children[5].textContent).toBe('70.726%');
        expect(document.querySelector('#total .total-cash-row').children[4].textContent).toBe('1500.00');
        expect(appData.accounts[0].holdings.map(holding => holding.symbol)).toEqual(storedOrder);
    });

    it('renders cash details in a separate table aligned with the holdings columns', () => {
        renderer.renderAccountContents('accounts');

        const holdingsTable = document.querySelector('#acc1 .holdings-table');
        const cashTable = document.querySelector('#acc1 .cash-table');
        const accountTotalTable = document.querySelector('#acc1 .account-total-table');
        expect(holdingsTable.querySelector('.available-cash-input')).toBeNull();
        expect(cashTable.querySelectorAll('colgroup col')).toHaveLength(7);
        expect([...cashTable.querySelectorAll('colgroup col')].map(col => col.className))
            .toEqual([...holdingsTable.querySelectorAll('colgroup col')].map(col => col.className));
        expect([...accountTotalTable.querySelectorAll('colgroup col')].map(col => col.className))
            .toEqual([...holdingsTable.querySelectorAll('colgroup col')].map(col => col.className));
        expect([...document.querySelectorAll('#acc1 > table')].map(table => table.className))
            .toEqual(['holdings-table', 'cash-table', 'account-total-table']);
        expect(document.querySelector('#acc1 .account-summary')).toBeNull();
        expect(holdingsTable.querySelector('.stock-total-value').textContent).toBe('3624.00');
        expect(holdingsTable.querySelector('.stock-total-position-ratio').textContent).toBe('70.726%');
        expect(cashTable.querySelector('.available-cash-input').value).toBe('1000');
        expect(cashTable.querySelector('.available-cash-position-ratio').textContent).toBe('19.516%');
        expect(cashTable.querySelectorAll('.pending-buy-input')).toHaveLength(2);
        expect(cashTable.querySelector('.pending-buy-summary-row .pending-buy-input').value).toBe('200');
        expect(cashTable.querySelectorAll('.pending-buy-position-ratio')).toHaveLength(2);
        expect(cashTable.querySelector('.cash-total-value').textContent).toBe('1500.00');
        expect(cashTable.querySelector('.cash-position-ratio').textContent).toBe('29.274%');
        expect(cashTable.querySelector('.account-total-row')).toBeNull();
        expect(accountTotalTable.querySelector('.account-total-value').textContent).toBe('5124.00');
        expect(accountTotalTable.querySelector('.account-total-position-ratio').textContent).toBe('100.000%');
    });

    it('keeps the primary pending-buy row editable when there are no pending orders', () => {
        appData.accounts[0].pendingBuyOrders = [];
        renderer.renderAccountContents('accounts');

        const primaryInput = document.querySelector('#acc1 .pending-buy-summary-row .pending-buy-input');
        expect(primaryInput).not.toBeNull();
        expect(primaryInput.value).toBe('0');
        expect(primaryInput.dataset.orderId).toBe('');
    });

    it('uses all accounts total assets as the denominator for account totals', () => {
        appData.accounts.push({
            id: 'acc2',
            name: '账户二',
            cash: 5124,
            availableCash: 5124,
            pendingBuyOrders: [],
            holdings: []
        });
        renderer.renderAccountContents('accounts');

        expect(document.querySelector('#acc1 .stock-total-position-ratio').textContent).toBe('35.363%');
        expect(document.querySelector('#acc1 .account-total-position-ratio').textContent).toBe('50.000%');
    });

    it('combines global and per-card privacy reveals without overriding each other', () => {
        appData.settings.isPrivacyMode = true;

        renderer.renderDashboard();
        expect(document.getElementById('summary-realtime-assets').innerText).toBe('******');
        expect(document.getElementById('summary-today-pl').innerText).toBe('******');
        expect(document.getElementById('toggle-privacy-btn').innerText).toBe('显示');

        renderer.renderDashboard({ revealedSummaryIds: new Set(['summary-realtime-assets']) });
        expect(document.getElementById('summary-realtime-assets').innerText).toBe('5,124.00');
        expect(document.getElementById('summary-today-pl').innerText).toBe('******');
        expect(document.getElementById('summary-realtime-assets').closest('.summary-card').classList.contains('privacy-revealed')).toBe(true);

        renderer.renderDashboard({
            revealAll: true,
            revealedSummaryIds: new Set(['summary-realtime-assets'])
        });
        expect(document.getElementById('summary-today-pl').innerText).toBe('5124.00 (0.00%)');
        expect(document.getElementById('toggle-privacy-btn').innerText).toBe('隐藏');
        expect(document.getElementById('toggle-privacy-btn').classList.contains('is-revealing')).toBe(true);
    });

    it('reveals only the hovered net-asset row unless the global reveal is active', () => {
        appData.settings.isPrivacyMode = true;

        renderer.updateNetAssetCalculation();
        expect(document.getElementById('total-assets-display').innerText).toBe('******');
        expect(document.getElementById('personal-net-assets-display').innerText).toBe('******');

        renderer.updateNetAssetCalculation({
            revealedNetAssetIds: new Set(['total-assets-display'])
        });
        expect(document.getElementById('total-assets-display').innerText).toBe('5,124.00');
        expect(document.getElementById('personal-net-assets-display').innerText).toBe('******');
        expect(document.getElementById('total-assets-display').closest('.summary-row').classList.contains('privacy-revealed')).toBe(true);

        renderer.updateNetAssetCalculation({ revealAll: true });
        expect(document.getElementById('personal-net-assets-display').innerText).toBe('5,124.00');
    });
});
