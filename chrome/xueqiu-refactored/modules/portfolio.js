import { SecurityIdentifier } from './security.js';
import { Calculator } from './calculator.js';

/**
 * 雪球监控助手 - 投资组合领域逻辑
 * 负责管理账户、持仓、自选股的数据结构变更。
 */

export class Portfolio {
    /**
     * 初始化默认数据
     */
    static createDefaultData() {
        return {
            accounts: [{
                id: 'acc' + Date.now(),
                name: '初始账户',
                cash: 0,
                availableCash: 0,
                pendingBuyOrders: [],
                holdings: []
            }],
            watchlist: [],
            settings: {
                totalCost: 0,
                yesterdayAssets: 0,
                isPrivacyMode: false
            },
            ytdData: {},
            assetBreakdown: [],
            holdingSnapshots: [],
            notes: ""
        };
    }

    /**
     * 添加账户
     */
    static addAccount(data, name) {
        const newAccount = {
            id: 'acc' + Date.now() + Math.random().toString(36).substr(2, 5),
            name: name || `账户${data.accounts.length + 1}`,
            cash: 0,
            availableCash: 0,
            pendingBuyOrders: [],
            holdings: []
        };
        data.accounts.push(newAccount);
        return newAccount;
    }

    /**
     * 删除账户
     */
    static deleteAccount(data, accountId) {
        data.accounts = data.accounts.filter(acc => acc.id !== accountId);
    }

    /**
     * 添加持仓
     */
    static addHolding(data, accountId, holding) {
        const account = data.accounts.find(a => a.id === accountId);
        const security = SecurityIdentifier.normalizeSecurity(holding);
        if (account && security) {
            // 如果已存在相同代码，则合并份额（可选逻辑，目前保持追加）
            account.holdings.push({
                code: security.code,
                market: security.market,
                symbol: security.symbol,
                name: holding.name,
                type: holding.type,
                shares: Number(holding.shares),
                costAmount: Number(holding.costAmount)
            });
            return true;
        }
        return false;
    }

    /**
     * 删除持仓
     */
    static deleteHolding(data, accountId, identifier) {
        const account = data.accounts.find(a => a.id === accountId);
        if (account) {
            const key = SecurityIdentifier.getKey(identifier);
            account.holdings = account.holdings.filter(h => SecurityIdentifier.getKey(h) !== key);
        }
    }

    static syncAccountCash(account) {
        if (account) account.cash = Calculator.calculateAccountCash(account);
    }

    static addPendingBuyOrder(data, accountId) {
        const account = data.accounts.find(a => a.id === accountId);
        if (!account) return null;
        if (!Array.isArray(account.pendingBuyOrders)) account.pendingBuyOrders = [];
        const order = {
            id: `pendingBuy${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
            amount: 0
        };
        account.pendingBuyOrders.push(order);
        this.syncAccountCash(account);
        return order;
    }

    static updatePendingBuyOrder(data, accountId, orderId, amount) {
        const account = data.accounts.find(a => a.id === accountId);
        const order = account?.pendingBuyOrders?.find(item => item.id === orderId);
        if (!order) return false;
        order.amount = Math.max(0, Number(amount) || 0);
        this.syncAccountCash(account);
        return true;
    }

    static deletePendingBuyOrder(data, accountId, orderId) {
        const account = data.accounts.find(a => a.id === accountId);
        if (!account || !Array.isArray(account.pendingBuyOrders)) return;
        account.pendingBuyOrders = account.pendingBuyOrders.filter(item => item.id !== orderId);
        this.syncAccountCash(account);
    }

    /**
     * 管理自选股
     */
    static addToWatchlist(data, input) {
        const security = SecurityIdentifier.normalizeSecurity(input);
        if (!security) return false;
        const exists = data.watchlist.some(item => SecurityIdentifier.getKey(item) === security.symbol);
        if (!exists) {
            data.watchlist.push({ 
                code: security.code,
                market: security.market,
                symbol: security.symbol,
                name: security.name,
                type: security.type,
                showInPopup: false,
                alertConfig: {
                    upperPercent: 0,
                    lowerPercent: 0,
                    enabled: false
                },
                alertState: {
                    lastAlertTime: 0,
                    lastAlertPrice: 0
                }
            });
            return true;
        }
        return false;
    }

    static removeFromWatchlist(data, identifier) {
        const key = SecurityIdentifier.getKey(identifier);
        data.watchlist = data.watchlist.filter(item => SecurityIdentifier.getKey(item) !== key);
    }

    /**
     * 重新排序自选股
     */
    static reorderWatchlist(data, fromIndex, toIndex) {
        const newWatchlist = [...data.watchlist];
        const [movedItem] = newWatchlist.splice(fromIndex, 1);
        newWatchlist.splice(toIndex, 0, movedItem);
        data.watchlist = newWatchlist;
    }
}
