import { describe, it, expect } from 'vitest';
import { SecurityIdentifier } from '../modules/security.js';

describe('SecurityIdentifier', () => {
    it('parses optional market prefixes', () => {
        expect(SecurityIdentifier.parseInput('sh110081')).toEqual({
            code: '110081',
            market: 'SH',
            explicitMarket: true
        });
        expect(SecurityIdentifier.parseInput('110081')).toEqual({
            code: '110081',
            market: '',
            explicitMarket: false
        });
    });

    it('returns both markets for ambiguous zero-prefixed codes', () => {
        expect(SecurityIdentifier.getCandidateMarkets('000852')).toEqual(['SZ', 'SH']);
    });

    it('uses full market symbols as cache keys', () => {
        expect(SecurityIdentifier.getKey({ code: '000001', market: 'SZ' })).toBe('SZ000001');
        expect(SecurityIdentifier.getKey({ code: '000001', market: 'SH' })).toBe('SH000001');
    });
});
