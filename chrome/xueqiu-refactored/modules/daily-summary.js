import { Calculator } from './calculator.js';
import { SecurityIdentifier } from './security.js';

/**
 * 盘后总结与持仓快照服务。
 */
export class DailySummaryService {
    static RETENTION_DAYS = 90;

    static getDateKey(date = new Date()) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    static parseDateKey(dateKey) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
        if (!match) return null;
        const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        return this.getDateKey(date) === dateKey ? date : null;
    }

    static aggregateHoldings(accounts, stockInfoCache = {}) {
        const holdingsBySymbol = new Map();
        (accounts || []).forEach(account => {
            (account.holdings || []).forEach(holding => {
                const security = SecurityIdentifier.normalizeSecurity(holding);
                if (!security) return;
                const shares = Number(holding.shares) || 0;
                const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security) || {};
                const existing = holdingsBySymbol.get(security.symbol) || {
                    code: security.code,
                    market: security.market,
                    symbol: security.symbol,
                    name: info.name || holding.name || security.name || security.code,
                    shares: 0
                };
                existing.shares += shares;
                if (info.name) existing.name = info.name;
                holdingsBySymbol.set(security.symbol, existing);
            });
        });
        return [...holdingsBySymbol.values()].filter(item => item.shares > 0);
    }

    static createSnapshot(appData, stockInfoCache, date = new Date()) {
        return {
            date: this.getDateKey(date),
            totalAssets: Calculator.calculateTotalAssets(appData.accounts || [], stockInfoCache || {}),
            holdings: this.aggregateHoldings(appData.accounts, stockInfoCache)
        };
    }

    static normalizeSnapshots(snapshots, now = new Date(), retentionDays = this.RETENTION_DAYS) {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const cutoff = new Date(today);
        cutoff.setDate(cutoff.getDate() - Math.max(0, retentionDays - 1));
        const byDate = new Map();

        (Array.isArray(snapshots) ? snapshots : []).forEach(snapshot => {
            const snapshotDate = this.parseDateKey(snapshot?.date);
            if (!snapshotDate || snapshotDate < cutoff || snapshotDate > today) return;
            const holdings = this.aggregateHoldings([{ holdings: snapshot.holdings || [] }]);
            byDate.set(snapshot.date, {
                date: snapshot.date,
                totalAssets: Number(snapshot.totalAssets) || 0,
                holdings
            });
        });

        return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    }

    static saveSnapshot(appData, stockInfoCache, date = new Date()) {
        const snapshots = this.normalizeSnapshots(appData.holdingSnapshots, date);
        const snapshot = this.createSnapshot(appData, stockInfoCache, date);
        const withoutToday = snapshots.filter(item => item.date !== snapshot.date);
        appData.holdingSnapshots = this.normalizeSnapshots([...withoutToday, snapshot], date);
        return snapshot;
    }

    static findPreviousSnapshot(snapshots, date = new Date()) {
        const todayKey = this.getDateKey(date);
        return (Array.isArray(snapshots) ? snapshots : [])
            .filter(snapshot => snapshot?.date && snapshot.date < todayKey)
            .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
    }

    static compareHoldings(currentHoldings, previousSnapshot) {
        if (!previousSnapshot) return { buys: [], sells: [] };
        const currentMap = new Map((currentHoldings || []).map(item => [item.symbol, item]));
        const previousMap = new Map((previousSnapshot.holdings || []).map(item => [item.symbol, item]));
        const symbols = new Set([...currentMap.keys(), ...previousMap.keys()]);
        const changes = [];

        symbols.forEach(symbol => {
            const current = currentMap.get(symbol);
            const previous = previousMap.get(symbol);
            const delta = (Number(current?.shares) || 0) - (Number(previous?.shares) || 0);
            if (Math.abs(delta) < 1e-9) return;
            changes.push({
                symbol,
                code: current?.code || previous?.code || '',
                name: current?.name || previous?.name || current?.code || previous?.code || symbol,
                delta
            });
        });

        const sortByQuantity = (a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name, 'zh-CN');
        return {
            buys: changes.filter(item => item.delta > 0).sort(sortByQuantity),
            sells: changes.filter(item => item.delta < 0).sort(sortByQuantity)
        };
    }

    static formatPercent(value, digits = 2, includeSign = false) {
        const number = Number(value) || 0;
        const sign = includeSign && number > 0 ? '+' : '';
        return `${sign}${number.toFixed(digits)}%`;
    }

    static formatQuantity(value) {
        return Math.abs(Number(value) || 0).toLocaleString('zh-CN', {
            maximumFractionDigits: 3
        });
    }

    static generateSummary(appData, stockInfoCache, date = new Date()) {
        const totalAssets = Calculator.calculateTotalAssets(appData.accounts || [], stockInfoCache || {});
        const holdings = this.aggregateHoldings(appData.accounts, stockInfoCache);
        const positions = holdings.map(item => {
            const info = SecurityIdentifier.getCacheEntry(stockInfoCache || {}, item) || {};
            const marketValue = item.shares * (Number(info.price) || 0);
            return {
                ...item,
                marketValue,
                position: Calculator.calculatePositionRatio(marketValue, totalAssets)
            };
        }).sort((a, b) => b.marketValue - a.marketValue || a.name.localeCompare(b.name, 'zh-CN'));
        const stockValue = positions.reduce((sum, item) => sum + item.marketValue, 0);
        const totalPosition = Calculator.calculatePositionRatio(stockValue, totalAssets);
        const todayRatio = Calculator.calculateProfit(totalAssets, Number(appData.settings?.yesterdayAssets) || 0).ratio;
        const annualRatio = Calculator.calculateProfit(totalAssets, Number(appData.settings?.totalCost) || 0).ratio;
        const previousSnapshot = this.findPreviousSnapshot(appData.holdingSnapshots, date);
        const { buys, sells } = this.compareHoldings(holdings, previousSnapshot);
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const separator = '============';
        const lines = [
            `${month}月${day}日`,
            separator,
            `今日${this.formatPercent(todayRatio, 2, true)}，仓位${this.formatPercent(totalPosition, 1)}，年${this.formatPercent(annualRatio, 2, true)}`,
            separator,
            '作业变更',
            separator,
            '实时仓位：'
        ];

        if (positions.length === 0) {
            lines.push('无持仓');
        } else {
            positions.forEach((item, index) => {
                lines.push(`${index + 1}.${item.name} ${this.formatPercent(item.position, 2)}`);
            });
        }

        lines.push(separator, '盘后总结：');
        if (!previousSnapshot || (buys.length === 0 && sells.length === 0)) {
            lines.push('今日无交易操作。');
            return lines.join('\n');
        }

        if (buys.length > 0) {
            lines.push('买入：');
            buys.forEach((item, index) => {
                lines.push(`${index + 1}.${item.name} +${this.formatQuantity(item.delta)}股`);
            });
        }
        if (sells.length > 0) {
            lines.push('卖出：');
            sells.forEach((item, index) => {
                lines.push(`${index + 1}.${item.name} -${this.formatQuantity(item.delta)}股`);
            });
        }
        return lines.join('\n');
    }
}
