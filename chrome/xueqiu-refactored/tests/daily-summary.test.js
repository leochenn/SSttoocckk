import { describe, expect, it } from 'vitest';
import { DailySummaryService } from '../modules/daily-summary.js';

function createAppData() {
    return {
        settings: { yesterdayAssets: 1000, totalCost: 800 },
        holdingSnapshots: [],
        accounts: [
            {
                availableCash: 100,
                pendingBuyOrders: [],
                holdings: [
                    { code: '600001', market: 'SH', symbol: 'SH600001', name: '股票A', shares: 100 },
                    { code: '000002', market: 'SZ', symbol: 'SZ000002', name: '股票B', shares: 50 }
                ]
            },
            {
                availableCash: 200,
                pendingBuyOrders: [],
                holdings: [
                    { code: '600001', market: 'SH', symbol: 'SH600001', name: '股票A', shares: 20 }
                ]
            }
        ]
    };
}

const stockInfoCache = {
    SH600001: { name: '股票A', price: 10 },
    SZ000002: { name: '股票B', price: 20 },
    SH600003: { name: '股票C', price: 5 },
    SZ000004: { name: '股票D', price: 2 }
};

describe('DailySummaryService', () => {
    it('generates positions and no-trade text when no previous snapshot exists', () => {
        const summary = DailySummaryService.generateSummary(
            createAppData(),
            stockInfoCache,
            new Date(2026, 11, 4, 18, 0, 0)
        );

        expect(summary).toContain('12月04日');
        expect(summary).toContain('今日+150.00%，仓位88.0%，年+212.50%');
        expect(summary).toContain('1.股票A 48.00%');
        expect(summary).toContain('2.股票B 40.00%');
        expect(summary).toContain('盘后总结：\n今日无交易操作。');
    });

    it('compares quantity changes and sorts buys and sells independently', () => {
        const appData = createAppData();
        appData.accounts = [{
            availableCash: 0,
            pendingBuyOrders: [],
            holdings: [
                { code: '600001', market: 'SH', symbol: 'SH600001', name: '股票A', shares: 120 },
                { code: '000002', market: 'SZ', symbol: 'SZ000002', name: '股票B', shares: 80 },
                { code: '000004', market: 'SZ', symbol: 'SZ000004', name: '股票D', shares: 200 }
            ]
        }];
        appData.holdingSnapshots = [{
            date: '2026-12-03',
            totalAssets: 0,
            holdings: [
                { code: '600001', market: 'SH', symbol: 'SH600001', name: '股票A', shares: 100 },
                { code: '000002', market: 'SZ', symbol: 'SZ000002', name: '股票B', shares: 100 },
                { code: '600003', market: 'SH', symbol: 'SH600003', name: '股票C', shares: 50 }
            ]
        }];

        const summary = DailySummaryService.generateSummary(
            appData,
            stockInfoCache,
            new Date(2026, 11, 4, 18, 0, 0)
        );

        expect(summary).toContain('买入：\n1.股票D +200股\n2.股票A +20股');
        expect(summary).toContain('卖出：\n1.股票C -50股\n2.股票B -20股');
    });

    it('keeps only 90 days and overwrites snapshots from the same date', () => {
        const appData = createAppData();
        appData.holdingSnapshots = [
            { date: '2026-09-01', totalAssets: 1, holdings: [] },
            { date: '2026-12-03', totalAssets: 2, holdings: [] }
        ];
        const date = new Date(2026, 11, 4, 18, 0, 0);

        DailySummaryService.saveSnapshot(appData, stockInfoCache, date);
        expect(appData.holdingSnapshots.map(item => item.date)).toEqual(['2026-12-03', '2026-12-04']);

        appData.accounts[0].holdings[0].shares = 150;
        DailySummaryService.saveSnapshot(appData, stockInfoCache, date);
        expect(appData.holdingSnapshots).toHaveLength(2);
        const todaySnapshot = appData.holdingSnapshots.find(item => item.date === '2026-12-04');
        expect(todaySnapshot.holdings.find(item => item.symbol === 'SH600001').shares).toBe(170);
    });
});
