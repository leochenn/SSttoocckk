import { describe, it, expect, beforeEach } from 'vitest';
import { Portfolio } from '../modules/portfolio.js';

describe('Portfolio', () => {
    let data;

    beforeEach(() => {
        data = Portfolio.createDefaultData();
    });

    it('should initialize holding snapshot history', () => {
        expect(data.holdingSnapshots).toEqual([]);
    });

    it('should add a new account', () => {
        Portfolio.addAccount(data, 'Test Account');
        expect(data.accounts).toHaveLength(2);
        expect(data.accounts[1].name).toBe('Test Account');
        expect(data.accounts[1].availableCash).toBe(0);
        expect(data.accounts[1].pendingBuyOrders).toEqual([]);
    });

    it('should add, update and remove pending buy orders', () => {
        const account = data.accounts[0];
        account.availableCash = 1000;
        const order = Portfolio.addPendingBuyOrder(data, account.id);

        expect(order).not.toBeNull();
        expect(Portfolio.updatePendingBuyOrder(data, account.id, order.id, 250)).toBe(true);
        expect(account.cash).toBe(1250);

        Portfolio.deletePendingBuyOrder(data, account.id, order.id);
        expect(account.pendingBuyOrders).toEqual([]);
        expect(account.cash).toBe(1000);
    });

    it('should delete an account', () => {
        const acc = Portfolio.addAccount(data, 'To Delete');
        Portfolio.deleteAccount(data, acc.id);
        expect(data.accounts).toHaveLength(1);
    });

    it('should add holding to specific account', () => {
        const accId = data.accounts[0].id;
        Portfolio.addHolding(data, accId, { code: '000001', shares: 100, costAmount: 1000 });
        expect(data.accounts[0].holdings).toHaveLength(1);
        expect(data.accounts[0].holdings[0].code).toBe('000001');
    });

    it('should add to watchlist without duplicates', () => {
        Portfolio.addToWatchlist(data, '600036');
        Portfolio.addToWatchlist(data, '600036');
        expect(data.watchlist).toHaveLength(1);
    });

    it('should reorder watchlist correctly', () => {
        Portfolio.addToWatchlist(data, '600036');
        Portfolio.addToWatchlist(data, '000651');
        Portfolio.reorderWatchlist(data, 0, 1);
        expect(data.watchlist[0].code).toBe('000651');
        expect(data.watchlist[1].code).toBe('600036');
    });

    it('should keep same numeric code from different markets separate', () => {
        Portfolio.addToWatchlist(data, { code: '000001', market: 'SH' });
        Portfolio.addToWatchlist(data, { code: '000001', market: 'SZ' });
        expect(data.watchlist).toHaveLength(2);
        expect(data.watchlist.map(item => item.symbol)).toEqual(['SH000001', 'SZ000001']);
    });
});
