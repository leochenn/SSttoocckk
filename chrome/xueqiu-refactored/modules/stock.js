/**
 * 雪球监控助手 - 股票服务模块
 * Handles fetching and parsing stock data from Tencent API.
 */
import { CONFIG } from './config.js';
import { SecurityIdentifier } from './security.js';

export class StockService {
    /**
     * 获取带市场前缀的代码 (e.g., 000001 -> sz000001)
     */
    static getPrefixedCode(input, marketOverride = '') {
        const security = SecurityIdentifier.normalizeSecurity(input, marketOverride);
        return security ? security.symbol.toLowerCase() : '';
    }

    /**
     * 从腾讯接口批量获取股票数据
     * @param {string[]} codes - 股票代码数组 (e.g. ['000001', '600036'])
     * @returns {Promise<Object>} - Key为股票代码，Value为股票信息对象
     */
    static async fetchStockData(securities) {
        if (!securities || securities.length === 0) return {};

        const queryCodes = [...new Set(securities
            .map(item => this.getPrefixedCode(item))
            .filter(Boolean))]
            .join(',');
        if (!queryCodes) return {};
        const url = `${CONFIG.API.TENCENT_STOCK_BASE}${queryCodes}`;

        try {
            const response = await fetch(url);
            const blob = await response.blob();
            // 腾讯接口返回 GBK 编码，需解码
            const decoder = new TextDecoder('gbk');
            const text = await decoder.decode(await blob.arrayBuffer());
            return this._parseStockData(text);
        } catch (error) {
            console.error('获取股票数据失败:', error);
            return {};
        }
    }

    /**
     * 解析腾讯接口返回的原始文本
     */
    static _parseStockData(text) {
        const stockInfo = {};
        const lines = text.split('\n');
        
        lines.forEach(line => {
            if (line.trim() && line.includes('=')) {
                const [varName, dataStr] = line.split('=');
                const symbolMatch = varName.match(/^v_(sh|sz|bj)(\d{6})$/i);
                if (!symbolMatch) return;
                const market = symbolMatch[1].toUpperCase();
                const code = symbolMatch[2];
                const symbol = `${market}${code}`;
                const data = dataStr.replace(/"/g, '').replace(';', '');
                const fields = data.split('~');
                
                // 简单的校验，确保字段足够
                if (fields.length > 30) {
                    const price = parseFloat(fields[3]) || 0;
                    const rawType = fields.find(field => /^(?:GP|ZS|JJ|ZQ)(?:-|$)/.test(field)) || '';
                    const info = {
                        name: fields[1],
                        code: code,
                        market,
                        symbol,
                        rawType,
                        type: this._getSecurityType(rawType),
                        currentPrice: price,
                        price: price, // Alias for backward compatibility with dashboard.js
                        yesterdayPrice: parseFloat(fields[4]) || 0,
                        openPrice: parseFloat(fields[5]) || 0,
                        highPrice: parseFloat(fields[33]) || 0,
                        lowPrice: parseFloat(fields[34]) || 0,
                        change: parseFloat(fields[31]) || 0,
                        changePercent: parseFloat(fields[32]) || 0,
                        updateTime: fields[30]
                    };
                    stockInfo[symbol] = info;
                    // 兼容仍以六位代码读取缓存的旧调用；有同号证券时以首个结果为准。
                    if (!stockInfo[code]) stockInfo[code] = info;
                }
            }
        });
        
        return stockInfo;
    }

    static _getSecurityType(rawType) {
        if (rawType === 'ZQ-KZZ') return 'convertible_bond';
        if (rawType === 'ZS') return 'index';
        if (rawType.startsWith('GP')) return 'stock';
        if (rawType.startsWith('JJ')) return 'fund';
        if (rawType.startsWith('ZQ')) return 'bond';
        return 'unknown';
    }

    /**
     * 新增证券时自动解析市场。若多个市场均返回有效证券，则交给界面让用户选择。
     */
    static async resolveSecurity(input, selectedMarket = 'AUTO') {
        const parsed = SecurityIdentifier.parseInput(input);
        if (!parsed) {
            return { status: 'invalid', candidates: [] };
        }

        const manualMarket = SecurityIdentifier.normalizeMarket(selectedMarket);
        const markets = manualMarket
            ? [manualMarket]
            : (parsed.market ? [parsed.market] : SecurityIdentifier.getCandidateMarkets(parsed.code));
        const securities = markets.map(market => ({ code: parsed.code, market }));
        const data = await this.fetchStockData(securities);
        const candidates = securities
            .map(security => {
                const normalized = SecurityIdentifier.normalizeSecurity(security);
                const info = data[normalized.symbol];
                return info ? {
                    code: info.code,
                    market: info.market,
                    symbol: info.symbol,
                    name: info.name,
                    type: info.type,
                    info
                } : null;
            })
            .filter(Boolean);

        if (candidates.length === 0) return { status: 'not_found', candidates: [] };
        if (candidates.length > 1) return { status: 'ambiguous', candidates };
        return { status: 'resolved', security: candidates[0], candidates };
    }
}
