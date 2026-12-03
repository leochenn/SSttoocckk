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
    });
});
