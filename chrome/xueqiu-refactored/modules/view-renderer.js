/**
 * 雪球监控助手 - 视图渲染模块
 * 负责将数据转换为 HTML 并更新 DOM。
 */
import { Calculator } from './calculator.js';
import { SecurityIdentifier } from './security.js';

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
                <div class="account-summary">
                    <span>当前金额: <span class="market-value">0.00</span></span>
                    <span>合计金额: <span class="total-assets">0.00</span></span>
                    <span>仓位: <span class="position-ratio">0.000%</span></span>
                </div>
                <table class="holdings-table"></table>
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
        });
    }

    renderAccountTable(account, table, stockInfoCache) {
        const headers = `<thead><tr><th>代码</th><th>名称</th><th>数量</th><th>当前值</th><th>小计</th><th>总占比</th><th>操作</th></tr></thead>`;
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
        const cashRow = `
            <tfoot>
                <tr class="account-cash-row">
                    <td>--</td>
                    <td><b>现金</b></td>
                    <td>--</td>
                    <td>--</td>
                    <td><input type="number" class="cash-input" data-account-id="${account.id}" value="${account.cash}" aria-label="现金金额"></td>
                    <td><b class="cash-position-ratio">0.000%</b></td>
                    <td>--</td>
                </tr>
            </tfoot>`;
        table.innerHTML = headers + `<tbody>${rows}</tbody>` + cashRow;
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
            totalCash += acc.cash;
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
    
        const cashPositionRatio = `${Calculator.calculatePositionRatio(totalCash, totalAssets).toFixed(3)}%`;
        const footer = `<tfoot><tr><td>--</td><td><b>可用额合计</b></td><td>--</td><td>--</td><td><b>${totalCash.toFixed(2)}</b></td><td><b>${cashPositionRatio}</b></td></tr></tfoot>`;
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

    renderDashboard() {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const isPrivacy = appData.settings.isPrivacyMode;
        const privacyText = '******';
        
        const privacyBtn = document.getElementById('toggle-privacy-btn');
        if (privacyBtn) privacyBtn.innerText = isPrivacy ? '显示' : '隐藏';

        const realtimeAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
        const yesterdayAssets = appData.settings.yesterdayAssets;
        const todayPl = Calculator.calculateProfit(realtimeAssets, yesterdayAssets);
        const totalCost = appData.settings.totalCost;
        const ytdPl = Calculator.calculateProfit(realtimeAssets, totalCost);

        this.updateText('summary-realtime-assets', isPrivacy ? privacyText : realtimeAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        
        const yesterdayAssetsEl = document.getElementById('summary-yesterday-assets');
        if (document.activeElement !== yesterdayAssetsEl) {
            this.updateText('summary-yesterday-assets', isPrivacy ? privacyText : yesterdayAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        }
        
        const totalCostEl = document.getElementById('summary-total-cost');
        if (document.activeElement !== totalCostEl) {
            this.updateText('summary-total-cost', isPrivacy ? privacyText : totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        }
        
        this.updateValueAndClass('summary-today-pl', todayPl, isPrivacy);
        this.updateValueAndClass('summary-ytd-pl', ytdPl, isPrivacy);
    }

    updateNetAssetCalculation() {
        const appData = this.getAppData();
        const stockInfoCache = this.getStockInfoCache();
        const totalAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
        const totalDeductions = appData.assetBreakdown.reduce((sum, item) => sum + item.amount, 0);
        const personalNetAssets = totalAssets - totalDeductions;
        const isPrivacy = appData.settings.isPrivacyMode;
        const privacyText = '******';
        
        this.updateText('total-assets-display', isPrivacy ? privacyText : totalAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        this.updateText('total-deductions-display', isPrivacy ? privacyText : totalDeductions.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        
        const netAssetEl = document.getElementById('personal-net-assets-display');
        if (netAssetEl) {
            netAssetEl.innerText = isPrivacy ? privacyText : personalNetAssets.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            netAssetEl.className = `value ${personalNetAssets > 0 ? 'positive' : (personalNetAssets < 0 ? 'negative' : '')}`;
        }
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

