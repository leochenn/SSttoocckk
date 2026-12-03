/**
 * 证券标识工具。
 * 使用“市场 + 六位代码”作为内部唯一标识，避免沪深同号证券互相覆盖。
 */
export class SecurityIdentifier {
    static MARKET_LABELS = {
        SH: '沪',
        SZ: '深',
        BJ: '北'
    };

    static normalizeMarket(market) {
        const normalized = String(market || '').trim().toUpperCase();
        return ['SH', 'SZ', 'BJ'].includes(normalized) ? normalized : '';
    }

    static parseInput(input) {
        const value = String(input || '').trim().toUpperCase();
        const match = value.match(/^(?:(SH|SZ|BJ))?(\d{6})$/);
        if (!match) return null;
        return {
            code: match[2],
            market: this.normalizeMarket(match[1]),
            explicitMarket: Boolean(match[1])
        };
    }

    /**
     * 旧数据没有市场字段时沿用原有意图，同时补齐当前可转债和北交所代码段。
     */
    static inferLegacyMarket(code) {
        const normalizedCode = String(code || '').trim();
        if (!/^\d{6}$/.test(normalizedCode)) return '';

        if (['000001', '000905', '000852'].includes(normalizedCode)) return 'SH';
        if (/^(110|111|113|118|132)/.test(normalizedCode)) return 'SH';
        if (/^(123|127|128)/.test(normalizedCode)) return 'SZ';
        if (/^920/.test(normalizedCode) || /^[48]/.test(normalizedCode)) return 'BJ';
        if (/^[659]/.test(normalizedCode)) return 'SH';
        return 'SZ';
    }

    /**
     * 新增证券时返回需要实际查询的候选市场。只有确有歧义的代码才查多个市场。
     */
    static getCandidateMarkets(code) {
        const normalizedCode = String(code || '').trim();
        if (!/^\d{6}$/.test(normalizedCode)) return [];

        if (/^(110|111|113|118|132)/.test(normalizedCode)) return ['SH'];
        if (/^(123|127|128)/.test(normalizedCode)) return ['SZ'];
        if (/^920/.test(normalizedCode) || /^[48]/.test(normalizedCode)) return ['BJ'];
        if (/^[659]/.test(normalizedCode)) return ['SH'];
        if (/^[03]/.test(normalizedCode)) return ['SZ', 'SH'];
        if (/^1/.test(normalizedCode)) return ['SZ', 'SH'];
        return ['SZ'];
    }

    static normalizeSecurity(input, marketOverride = '') {
        const source = typeof input === 'object' && input !== null ? input : { code: input };
        const parsed = this.parseInput(source.symbol || source.code);
        if (!parsed) return null;

        const market = this.normalizeMarket(marketOverride)
            || parsed.market
            || this.normalizeMarket(source.market)
            || this.inferLegacyMarket(parsed.code);
        if (!market) return null;

        return {
            ...source,
            code: parsed.code,
            market,
            symbol: `${market}${parsed.code}`
        };
    }

    static getKey(input) {
        const security = this.normalizeSecurity(input);
        return security?.symbol || String(input?.code || input || '');
    }

    static getCacheEntry(cache, input) {
        if (!cache) return undefined;
        const security = this.normalizeSecurity(input);
        if (!security) return cache[String(input?.code || input || '')];
        return cache[security.symbol] || cache[security.code];
    }

    static getMarketLabel(input) {
        const security = this.normalizeSecurity(input);
        return security ? this.MARKET_LABELS[security.market] : '';
    }
}
