import { describe, it, expect } from 'vitest';
import { DataService } from '../modules/data-service.js';

describe('DataService market migration', () => {
    it('adds canonical symbols to legacy convertible bonds and holdings', () => {
        const data = {
            settings: {},
            watchlist: [{ code: '110081', showInPopup: true }],
            accounts: [{ holdings: [{ code: '123183', shares: 10, costAmount: 1000 }] }],
            ytdData: {}
        };

        const normalized = DataService.normalize(data);
        expect(normalized.watchlist[0].symbol).toBe('SH110081');
        expect(normalized.accounts[0].holdings[0].symbol).toBe('SZ123183');
    });

    it('preserves the legacy index interpretation for existing ambiguous codes', () => {
        const data = {
            settings: {},
            watchlist: ['000852'],
            accounts: [],
            ytdData: {}
        };

        expect(DataService.normalize(data).watchlist[0].symbol).toBe('SH000852');
        expect(data.holdingSnapshots).toEqual([]);
    });

    it('migrates legacy cash to available cash and normalizes pending buy orders', () => {
        const data = {
            settings: {},
            watchlist: [],
            accounts: [{ id: 'acc1', cash: 1000, holdings: [] }],
            ytdData: {}
        };

        const account = DataService.normalize(data).accounts[0];
        expect(account.availableCash).toBe(1000);
        expect(account.pendingBuyOrders).toEqual([]);
        expect(account.cash).toBe(1000);

        account.pendingBuyOrders = [200, { id: 'order2', amount: 300 }];
        DataService.normalize(data);
        expect(account.pendingBuyOrders).toEqual([
            { id: 'pendingBuy-acc1-0', amount: 200 },
            { id: 'order2', amount: 300 }
        ]);
        expect(account.cash).toBe(1500);
    });
});
