/**
 * 雪球监控助手 - 视图渲染模块
 * 负责将数据转换为 HTML 并更新 DOM。
 */
import { Calculator } from './calculator.js';
import { SecurityIdentifier } from './security.js';

const ACCOUNT_TABLE_COLGROUP = `
    <colgroup>
        <col class="account-col-code">
        <col class="account-col-name">
        <col class="account-col-shares">
        <col class="account-col-price">
        <col class="account-col-amount">
        <col class="account-col-position">
        <col class="account-col-actions">
    </colgroup>`;

const ACCOUNT_TABLE_HEADERS = '<thead><tr><th>代码</th><th>名称</th><th>数量</th><th>当前值</th><th>小计</th><th>总占比</th><th>操作</th></tr></thead>';

export class ViewRenderer {
    constructor(options) {
        this.getAppData = options.getAppData;
        this.getStockInfoCache = options.getStockInfoCache;
        this.getActiveTabId = options.getActiveTabId;
    }

    renderTabs(containerId) {
        const appData = this.getAppData();
        const container = document.getElementById(containerId);
        if (!container) return;
        
        container.querySelectorAll('.account-tab').forEach(tab => tab.remove());
        const staticTabs = container.querySelector('#add-account-btn');
        
        appData.accounts.forEach(account => {
            const tab = document.createElement('button');
            tab.className = 'tab-link account-tab';
            tab.dataset.tab = account.id;
            
            const tabName = document.createElement('span');
            tabName.className = 'tab-name';
            tabName.innerText = account.name;
            tabName.dataset.accountId = account.id;

            const deleteBtn = document.createElement('span');
            deleteBtn.className = 'tab-delete-btn';
            deleteBtn.dataset.accountId = account.id;
            deleteBtn.dataset.name = account.name;
            
            tab.appendChild(tabName);
            tab.appendChild(deleteBtn);
            container.insertBefore(tab, staticTabs);
        });
    }

    renderAccountContents(containerId) {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const container = document.getElementById(containerId);
        if (!container) return;
        
        container.innerHTML = '';
        appData.accounts.forEach(account => {
            const content = document.createElement('div');
            content.id = account.id;
            content.dataset.tabId = account.id;
            content.className = 'tab-content';
            content.innerHTML = `
                <table class="holdings-table"></table>
                <table class="cash-table" aria-label="${account.name}现金明细"></table>
                <table class="account-total-table" aria-label="${account.name}账户合计"></table>
                <div class="actions">
                     <select class="add-code-input"></select>
                     <input type="number" class="add-shares-input" placeholder="输入数量">
                     <button class="add-holding-btn" data-account="${account.id}">添加记录</button>
                </div>`;
            container.appendChild(content);
            
            const selectEl = content.querySelector('.add-code-input');
            selectEl.innerHTML = '<option value="">请选择项目</option>';
            appData.watchlist.forEach(item => {
                const security = SecurityIdentifier.normalizeSecurity(item);
                if (!security) return;
                const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security) || { name: security.name || '...' };
                const option = document.createElement('option');
                option.value = security.symbol;
                option.innerText = `${security.code} [${SecurityIdentifier.getMarketLabel(security)}] ${info.name}`;
                selectEl.appendChild(option);
            });

            this.renderAccountTable(account, content.querySelector('.holdings-table'), stockInfoCache);
            this.renderCashTable(account, content.querySelector('.cash-table'));
            this.renderAccountTotal(account, content.querySelector('.account-total-table'));
        });
    }

    renderAccountTable(account, table, stockInfoCache) {
        const sortedHoldings = account.holdings.map((h, originalIndex) => {
            const security = SecurityIdentifier.normalizeSecurity(h);
            if (!security) return null;
            const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security) || {};
            const marketValue = (Number(h.shares) || 0) * (Number(info.price) || 0);
            return { h, security, info, marketValue, originalIndex };
        }).filter(Boolean).sort((a, b) => {
            return b.marketValue - a.marketValue || a.originalIndex - b.originalIndex;
        });

        const rows = sortedHoldings.map(({ h, security, info }) => {
            const name = info.name || security.name || '...';
            const marketLabel = SecurityIdentifier.getMarketLabel(security);
            return `
            <tr class="holding-row" data-code="${security.code}" data-symbol="${security.symbol}">
                <td class="code-cell">${security.code}<span class="market-badge">${marketLabel}</span></td>
                <td class="name-cell">${name}</td>
                <td class="shares-cell editable-shares" contenteditable="true" data-account-id="${account.id}" data-code="${security.code}" data-symbol="${security.symbol}">${h.shares.toLocaleString()}</td>
                <td class="price-cell">...</td>
                <td class="market-value-cell">...</td>
                <td class="total-position-cell">...</td>
                <td><button class="delete-btn delete-holding-btn" data-account-id="${account.id}" data-code="${security.code}" data-symbol="${security.symbol}">删除</button></td>
            </tr>`;
        }).join('');
        const stockTotal = Calculator.calculateMarketValue(account.holdings, stockInfoCache);
        const totalAssets = Calculator.calculateTotalAssets(this.getAppData().accounts, stockInfoCache);
        const stockTotalPosition = Calculator.calculatePositionRatio(stockTotal, totalAssets);
        const stockTotalRow = `
            <tfoot>
                <tr class="stock-total-row">
                    <td>--</td>
                    <td><b>股票合计</b></td>
                    <td>--</td>
                    <td>--</td>
                    <td><b class="stock-total-value">${stockTotal.toFixed(2)}</b></td>
                    <td><b class="stock-total-position-ratio">${stockTotalPosition.toFixed(3)}%</b></td>
                    <td>--</td>
                </tr>
            </tfoot>`;
        table.innerHTML = ACCOUNT_TABLE_COLGROUP + ACCOUNT_TABLE_HEADERS + `<tbody>${rows}</tbody>` + stockTotalRow;
    }

    renderCashTable(account, table) {
        const availableCash = account.availableCash === undefined
            ? Number(account.cash) || 0
            : Number(account.availableCash) || 0;
        const pendingBuyOrders = Array.isArray(account.pendingBuyOrders) ? account.pendingBuyOrders : [];
        const cashTotal = Calculator.calculateAccountCash(account);
        const totalAssets = Calculator.calculateTotalAssets(this.getAppData().accounts, this.getStockInfoCache());
        const primaryPendingBuy = pendingBuyOrders[0];
        const pendingRows = pendingBuyOrders.slice(1).map((order, index) => `
            <tr class="pending-buy-row">
                <td>--</td>
                <td>未成交买单冻结 ${index + 2}</td>
                <td>--</td>
                <td>--</td>
                <td><input type="number" class="pending-buy-input" data-account-id="${account.id}" data-order-id="${order.id}" value="${Number(order.amount) || 0}" min="0" step="0.01" aria-label="未成交买单 ${index + 2} 金额"></td>
                <td><span class="pending-buy-position-ratio" data-order-id="${order.id}">${Calculator.calculatePositionRatio(Number(order.amount) || 0, totalAssets).toFixed(3)}%</span></td>
                <td><button type="button" class="delete-btn delete-pending-buy-btn" data-account-id="${account.id}" data-order-id="${order.id}">删除</button></td>
            </tr>`).join('');

        table.innerHTML = ACCOUNT_TABLE_COLGROUP + `
            <tbody>
                <tr class="available-cash-row">
                    <td>--</td>
                    <td>可用现金</td>
                    <td>--</td>
                    <td>--</td>
                    <td><input type="number" class="available-cash-input" data-account-id="${account.id}" value="${availableCash}" step="0.01" aria-label="可用现金"></td>
                    <td><span class="available-cash-position-ratio">${Calculator.calculatePositionRatio(availableCash, totalAssets).toFixed(3)}%</span></td>
                    <td>--</td>
                </tr>
                <tr class="pending-buy-summary-row">
                    <td>--</td>
                    <td>未成交买单冻结</td>
                    <td>--</td>
                    <td>--</td>
                    <td><input type="number" class="pending-buy-input" data-account-id="${account.id}" data-order-id="${primaryPendingBuy?.id || ''}" value="${Number(primaryPendingBuy?.amount) || 0}" min="0" step="0.01" aria-label="未成交买单 1 金额"></td>
                    <td><span class="pending-buy-position-ratio" data-order-id="${primaryPendingBuy?.id || ''}">${Calculator.calculatePositionRatio(Number(primaryPendingBuy?.amount) || 0, totalAssets).toFixed(3)}%</span></td>
                    <td><button type="button" class="add-pending-buy-btn" data-account-id="${account.id}">新增买单</button></td>
                </tr>
                ${pendingRows}
                <tr class="cash-total-row">
                    <td>--</td>
                    <td><b>现金合计</b></td>
                    <td>--</td>
                    <td>--</td>
                    <td><b class="cash-total-value">${cashTotal.toFixed(2)}</b></td>
                    <td><b class="cash-position-ratio">${Calculator.calculatePositionRatio(cashTotal, totalAssets).toFixed(3)}%</b></td>
                    <td>--</td>
                </tr>
            </tbody>`;
    }

    renderAccountTotal(account, table) {
        const stockTotal = Calculator.calculateMarketValue(account.holdings, this.getStockInfoCache());
        const accountTotal = stockTotal + Calculator.calculateAccountCash(account);
        const totalAssets = Calculator.calculateTotalAssets(this.getAppData().accounts, this.getStockInfoCache());
        table.innerHTML = ACCOUNT_TABLE_COLGROUP + `
            <tbody>
                <tr class="account-total-row">
                    <td>--</td>
                    <td><b>账户合计</b></td>
                    <td>--</td>
                    <td>--</td>
                    <td><b class="account-total-value">${accountTotal.toFixed(2)}</b></td>
                    <td><b class="account-total-position-ratio">${Calculator.calculatePositionRatio(accountTotal, totalAssets).toFixed(3)}%</b></td>
                    <td>--</td>
                </tr>
            </tbody>`;
    }

    renderWatchlist(containerId) {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const table = document.getElementById(containerId);
        if (!table) return;

        const headers = `<thead><tr><th>代码</th><th>名称</th><th>当前值</th><th>当日变化</th><th>年初值</th><th>年度变化</th><th>提醒(上/下%)</th><th>显示</th><th>操作</th></tr></thead>`;
        const rows = appData.watchlist.map((item, index) => {
            const security = SecurityIdentifier.normalizeSecurity(item);
            if (!security) return '';
            const code = security.code;
            const symbol = security.symbol;
            const showInPopup = typeof item === 'string' ? false : item.showInPopup;
            const ytdPrice = appData.ytdData[symbol] ?? appData.ytdData[code] ?? '';
            const name = SecurityIdentifier.getCacheEntry(stockInfoCache, security)?.name || security.name || '...';
            const marketLabel = SecurityIdentifier.getMarketLabel(security);
            
            const alertConfig = typeof item === 'object' && item.alertConfig
                ? item.alertConfig
                : { enabled: false, upperPercent: 0, lowerPercent: 0 };
            const isAlertEnabled = alertConfig.enabled;

            return `
            <tr class="watchlist-row" data-code="${code}" data-symbol="${symbol}" data-index="${index}">
                <td class="code-cell">
                    <div class="drag-hint">拖动排序</div>
                    ${code}<span class="market-badge">${marketLabel}</span>
                </td>
                <td class="name-cell">${name}</td>
                <td class="price-cell">...</td>
                <td class="change-percent-cell">...</td>
                <td><input type="number" class="ytd-price-input-watchlist" data-code="${code}" data-symbol="${symbol}" value="${ytdPrice}" placeholder="手动输入"></td>
                <td class="ytd-change-cell">...</td>
                <td class="alert-config-cell">
                    <div class="alert-config-controls">
                        <input type="checkbox" class="alert-enabled-checkbox" data-code="${code}" data-symbol="${symbol}" ${isAlertEnabled ? 'checked' : ''}>
                        <input type="number" class="alert-upper-input" data-code="${code}" data-symbol="${symbol}" value="${alertConfig.upperPercent}" placeholder="涨%" step="0.1" style="width: 50px;">
                        <input type="number" class="alert-lower-input" data-code="${code}" data-symbol="${symbol}" value="${alertConfig.lowerPercent}" placeholder="跌%" step="0.1" style="width: 50px;">
                    </div>
                </td>
                <td><input type="checkbox" class="show-in-popup-checkbox" data-code="${code}" data-symbol="${symbol}" ${showInPopup ? 'checked' : ''}></td>
                <td><button class="delete-btn delete-watchlist-btn" data-code="${code}" data-symbol="${symbol}">删除</button></td>
            </tr>`;
        }).join('');
        table.innerHTML = headers + `<tbody>${rows}</tbody>`;
    }

    renderTotalHoldings(tableId) {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const table = document.getElementById(tableId);
        if (!table) return;

        const allHoldings = {};
        let totalCash = 0;
        appData.accounts.forEach(acc => {
            totalCash += Calculator.calculateAccountCash(acc);
            acc.holdings.forEach(h => {
                const security = SecurityIdentifier.normalizeSecurity(h);
                if (!security) return;
                if (!allHoldings[security.symbol]) allHoldings[security.symbol] = { ...security, shares: 0 };
                allHoldings[security.symbol].shares += Number(h.shares) || 0;
            });
        });
    
        const totalAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
        const headers = `<thead><tr><th>代码</th><th>名称</th><th>总数量</th><th>当前值</th><th>合计金额</th><th>占比</th></tr></thead>`;
    
        const sortedHoldings = Object.values(allHoldings).map((h, originalIndex) => {
            const info = SecurityIdentifier.getCacheEntry(stockInfoCache, h) || { name: h.name || '...', price: 0 };
            const marketValue = h.shares * info.price;
            return { h, info, marketValue, originalIndex };
        }).sort((a, b) => {
            return b.marketValue - a.marketValue || a.originalIndex - b.originalIndex;
        });

        const rows = sortedHoldings.map(({ h, info, marketValue }) => {
            const positionRatio = `${Calculator.calculatePositionRatio(marketValue, totalAssets).toFixed(3)}%`;
            return `<tr><td>${h.code}<span class="market-badge">${SecurityIdentifier.getMarketLabel(h)}</span></td><td>${info.name}</td><td>${h.shares.toLocaleString()}</td><td>${(Math.round(info.price * 1000) / 1000).toString()}</td><td>${marketValue.toFixed(2)}</td><td>${positionRatio}</td></tr>`;
        }).join('');
    
        const totalStockValue = sortedHoldings.reduce((sum, item) => sum + item.marketValue, 0);
        const stockPositionRatio = `${Calculator.calculatePositionRatio(totalStockValue, totalAssets).toFixed(3)}%`;
        const cashPositionRatio = `${Calculator.calculatePositionRatio(totalCash, totalAssets).toFixed(3)}%`;
        const footer = `
            <tfoot>
                <tr class="total-summary-row total-stock-row">
                    <td>--</td><td><b>股票合计</b></td><td>--</td><td>--</td><td><b>${totalStockValue.toFixed(2)}</b></td><td><b>${stockPositionRatio}</b></td>
                </tr>
                <tr class="total-summary-row total-cash-row">
                    <td>--</td><td><b>现金合计</b></td><td>--</td><td>--</td><td><b>${totalCash.toFixed(2)}</b></td><td><b>${cashPositionRatio}</b></td>
                </tr>
            </tfoot>`;
        table.innerHTML = headers + `<tbody>${rows}</tbody>` + footer;
    }

    renderAssetBreakdown(tableId) {
        const appData = this.getAppData();
        const table = document.getElementById(tableId);
        if (!table) return;
        const tbody = table.querySelector('tbody');
        
        const rows = appData.assetBreakdown.map(item => {
            return `
            <tr>
                <td class="editable-breakdown-description" contenteditable="true" data-breakdown-id="${item.id}">${item.description}</td>
                <td class="editable-breakdown-amount" contenteditable="true" data-breakdown-id="${item.id}">${item.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td><button class="delete-btn delete-breakdown-btn" data-breakdown-id="${item.id}">删除</button></td>
            </tr>`;
        }).join('');
        tbody.innerHTML = rows;
    }

    setActiveTab() {
        const activeTabId = this.getActiveTabId();
        document.querySelectorAll('.tab-link').forEach(tab => {
            const isActive = tab.dataset.tab === activeTabId;
            tab.classList.toggle('active', isActive);
            if (tab.classList.contains('account-tab')) {
                const tabName = tab.querySelector('.tab-name');
                if (tabName) tabName.contentEditable = isActive;
            }
        }); 
        document.querySelectorAll('.tab-content').forEach(content => content.classList.toggle('active', content.id === activeTabId || content.dataset.tabId === activeTabId));
    }

    renderDashboard(privacyState = {}) {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const isPrivacyEnabled = appData.settings.isPrivacyMode;
        const revealAll = Boolean(privacyState.revealAll);
        const revealedSummaryIds = privacyState.revealedSummaryIds instanceof Set
            ? privacyState.revealedSummaryIds
            : new Set(privacyState.revealedSummaryIds || []);
        const isMasked = id => isPrivacyEnabled && !revealAll && !revealedSummaryIds.has(id);
        const privacyText = '******';
        
        const privacyBtn = document.getElementById('toggle-privacy-btn');
        if (privacyBtn) {
            const isAllVisible = !isPrivacyEnabled || revealAll;
            privacyBtn.innerText = isAllVisible ? '隐藏' : '显示';
            privacyBtn.classList.toggle('is-revealing', isPrivacyEnabled && revealAll);
            privacyBtn.setAttribute('aria-label', isAllVisible ? '立即隐藏隐私数据' : '临时显示全部隐私数据');
        }

        const realtimeAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
        const yesterdayAssets = appData.settings.yesterdayAssets;
        const todayPl = Calculator.calculateProfit(realtimeAssets, yesterdayAssets);
        const totalCost = appData.settings.totalCost;
        const ytdPl = Calculator.calculateProfit(realtimeAssets, totalCost);

        this.updateText('summary-realtime-assets', isMasked('summary-realtime-assets') ? privacyText : realtimeAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        
        const yesterdayAssetsEl = document.getElementById('summary-yesterday-assets');
        if (document.activeElement !== yesterdayAssetsEl) {
            this.updateText('summary-yesterday-assets', isMasked('summary-yesterday-assets') ? privacyText : yesterdayAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        }
        
        const totalCostEl = document.getElementById('summary-total-cost');
        if (document.activeElement !== totalCostEl) {
            this.updateText('summary-total-cost', isMasked('summary-total-cost') ? privacyText : totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        }
        
        this.updateValueAndClass('summary-today-pl', todayPl, isMasked('summary-today-pl'));
        this.updateValueAndClass('summary-ytd-pl', ytdPl, isMasked('summary-ytd-pl'));

        [
            'summary-realtime-assets',
            'summary-yesterday-assets',
            'summary-today-pl',
            'summary-ytd-pl',
            'summary-total-cost'
        ].forEach(id => {
            const card = document.getElementById(id)?.closest('.summary-card');
            if (card) card.classList.toggle('privacy-revealed', isPrivacyEnabled && !isMasked(id));
        });
    }

    updateNetAssetCalculation(privacyState = {}) {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const totalAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
        const totalDeductions = appData.assetBreakdown.reduce((sum, item) => sum + item.amount, 0);
        const personalNetAssets = totalAssets - totalDeductions;
        const isPrivacyEnabled = appData.settings.isPrivacyMode;
        const revealAll = Boolean(privacyState.revealAll);
        const revealedNetAssetIds = privacyState.revealedNetAssetIds instanceof Set
            ? privacyState.revealedNetAssetIds
            : new Set(privacyState.revealedNetAssetIds || []);
        const isMasked = id => isPrivacyEnabled && !revealAll && !revealedNetAssetIds.has(id);
        const privacyText = '******';
        
        this.updateText('total-assets-display', isMasked('total-assets-display') ? privacyText : totalAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        this.updateText('total-deductions-display', isMasked('total-deductions-display') ? privacyText : totalDeductions.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        
        const netAssetEl = document.getElementById('personal-net-assets-display');
        if (netAssetEl) {
            netAssetEl.innerText = isMasked('personal-net-assets-display') ? privacyText : personalNetAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            netAssetEl.className = `value ${personalNetAssets > 0 ? 'positive' : (personalNetAssets < 0 ? 'negative' : '')}`;
        }

        ['total-assets-display', 'total-deductions-display', 'personal-net-assets-display'].forEach(id => {
            const row = document.getElementById(id)?.closest('.summary-row');
            if (row) row.classList.toggle('privacy-revealed', isPrivacyEnabled && !isMasked(id));
        });
    }

    updateText(id, text) {
        const el = document.getElementById(id);
        if (el) el.innerText = text;
    }

    updateValueAndClass(id, plObj, isPrivacy) {
        const el = document.getElementById(id);
        if (!el) return;
        const privacyText = '******';
        el.innerText = isPrivacy ? privacyText : `${plObj.profit.toFixed(2)} (${plObj.ratio.toFixed(2)}%)`;
        el.className = `value ${plObj.profit > 0 ? 'positive' : (plObj.profit < 0 ? 'negative' : '')}`;
    }
}

