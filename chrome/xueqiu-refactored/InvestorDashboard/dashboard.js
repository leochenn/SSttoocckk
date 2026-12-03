import { StockService } from '../modules/stock.js';
import { Calculator } from '../modules/calculator.js';
import { Portfolio } from '../modules/portfolio.js';
import { DragDropManager } from '../modules/drag-drop-manager.js';
import { UIAnimator } from '../modules/ui-animator.js';
import { DataService } from '../modules/data-service.js';
import { DashboardCalculator } from '../modules/dashboard-calculator.js';
import { ViewRenderer } from '../modules/view-renderer.js';
import { SecurityIdentifier } from '../modules/security.js';

document.addEventListener('DOMContentLoaded', function() {
    
    const getDefaultData = () => Portfolio.createDefaultData();

    let appData = getDefaultData();
    let stockInfoCache = {};
    let activeTabId = null;
    let refreshInterval;
    let manualPrice = null;
    let pendingSecurityCandidates = [];

    const uiAnimator = new UIAnimator();
    const dragDropManager = new DragDropManager({
        selector: '.watchlist-row',
        onReorder: (from, to) => reorderWatchlist(from, to)
    });
    const dashboardCalculator = new DashboardCalculator({
        getAppData: () => appData,
        getStockInfoCache: () => stockInfoCache,
        getManualPrice: () => manualPrice
    });
    const viewRenderer = new ViewRenderer({
        getAppData: () => appData,
        getStockInfoCache: () => stockInfoCache,
        getActiveTabId: () => activeTabId
    });

    async function init() {
        loadDataFromLocalStorage();
        setupEventListeners();
        await fetchAllStockDataAndUpdateUI(); 
        renderAll();
        if (refreshInterval) clearInterval(refreshInterval);
        refreshInterval = setInterval(fetchAllStockDataAndUpdateUI, 1500);
    }

    function saveDataToLocalStorage() {
        DataService.save(appData);
    }

    function loadDataFromLocalStorage() {
        appData = DataService.load(getDefaultData());
        activeTabId = appData.accounts.length > 0 ? appData.accounts[0].id : 'tab-watchlist';
    }

    function setupEventListeners() {
        document.body.addEventListener('click', handleGlobalClick);
        document.body.addEventListener('change', handleGlobalChange);
        document.body.addEventListener('blur', handleGlobalBlur, true);
        
        const calculatorTab = document.getElementById('tab-calculator');
        if (calculatorTab) {
            calculatorTab.addEventListener('input', function(e) {
                if (e.target.id === 'calc-current-price') {
                    const inputValue = parseFloat(e.target.value);
                    manualPrice = !isNaN(inputValue) && inputValue > 0 ? inputValue : null;
                }
                performCalculations();
            });
            calculatorTab.addEventListener('change', performCalculations);
        }

        const watchlistInput = document.getElementById('add-code-watchlist');
        if (watchlistInput) {
            watchlistInput.addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    document.getElementById('add-btn-watchlist')?.click();
                }
            });
        }

        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
            chrome.runtime.onMessage.addListener((message) => {
                if (message.type === 'PORTFOLIO_UPDATED') {
                    appData = DataService.normalize(message.data);
                    updateDynamicValues();
                }
            });
        }
    }

    async function fetchStockData(securities) {
        if (securities.length === 0) return true;
        try {
            const data = await StockService.fetchStockData(securities);
            Object.assign(stockInfoCache, data);
            return true;
        } catch (error) {
            console.error('获取股票数据失败:', error);
            return false;
        }
    }

    async function fetchAllStockDataAndUpdateUI() {
        const allSecurities = new Map();
        appData.watchlist.forEach(item => {
            const security = SecurityIdentifier.normalizeSecurity(item);
            if (security) allSecurities.set(security.symbol, security);
        });
        appData.accounts.forEach(acc => acc.holdings.forEach(holding => {
            const security = SecurityIdentifier.normalizeSecurity(holding);
            if (security) allSecurities.set(security.symbol, security);
        }));
        
        const success = await fetchStockData(Array.from(allSecurities.values()));
        if (success) {
            const now = new Date();
            const timeText = `${now.getHours().toString().padStart(2, '0')}时${now.getMinutes().toString().padStart(2, '0')}分${now.getSeconds().toString().padStart(2, '0')}秒`;
            uiAnimator.updateTimeWithAnimation(timeText);
        }
        updateDynamicValues();
    }
    
    function updateDynamicValues() {
        const totalAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);

        appData.accounts.forEach(account => {
            account.holdings.forEach(h => {
                const security = SecurityIdentifier.normalizeSecurity(h);
                if (!security) return;
                const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security) || { price: 0 };
                const marketValue = h.shares * info.price;
                const row = document.querySelector(`#${account.id} .holding-row[data-symbol="${security.symbol}"]`);
                if (row) {
                    updateCell(row, '.name-cell', info.name || '...');
                    updateCell(row, '.price-cell', (Math.round(info.price * 1000) / 1000).toString());
                    updateCell(row, '.market-value-cell', marketValue.toFixed(2));
                    updateCell(row, '.total-position-cell', `${Calculator.calculatePositionRatio(marketValue, totalAssets).toFixed(3)}%`);
                }
            });
            updateAccountSummary(account.id, totalAssets);
        });

        appData.watchlist.forEach(item => {
            const security = SecurityIdentifier.normalizeSecurity(item);
            if (!security) return;
            const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security) || { name: security.name || '...', price: 0, changePercent: 0 };
            const ytdPrice = appData.ytdData[security.symbol] ?? appData.ytdData[security.code];
            const ytdChange = ytdPrice && info.price > 0 ? (info.price - ytdPrice) / ytdPrice * 100 : 'N/A';
            const row = document.querySelector(`#watchlist-table .watchlist-row[data-symbol="${security.symbol}"]`);
            if(row) {
                updateCell(row, '.name-cell', info.name || '...');
                updateCell(row, '.price-cell', (Math.round(info.price * 1000) / 1000).toString(), info.changePercent);
                updateCell(row, '.change-percent-cell', `${info.changePercent.toFixed(2)}%`, info.changePercent);
                updateCell(row, '.ytd-change-cell', typeof ytdChange === 'number' ? `${ytdChange.toFixed(2)}%` : 'N/A', ytdChange);
            }
        });
        
        viewRenderer.renderTotalHoldings('total-holdings-table');
        viewRenderer.updateNetAssetCalculation();
        viewRenderer.renderDashboard();
    }

    function renderAll() {
        viewRenderer.renderTabs('tabs-container');
        viewRenderer.renderAccountContents('accounts-content-container');
        viewRenderer.renderWatchlist('watchlist-table');
        setupWatchlistDragEvents();
        viewRenderer.renderTotalHoldings('total-holdings-table');
        viewRenderer.renderAssetBreakdown('asset-breakdown-table');
        document.getElementById('notes-textarea').value = appData.notes || '';
        renderCalculator();
        viewRenderer.setActiveTab();
        updateDynamicValues();
    }

    function setupWatchlistDragEvents() {
        dragDropManager.init();
    }

    function reorderWatchlist(fromIndex, toIndex) {
        Portfolio.reorderWatchlist(appData, fromIndex, toIndex);
        saveDataToLocalStorage();
        viewRenderer.renderWatchlist('watchlist-table');
        setupWatchlistDragEvents();
        renderCalculator();
    }

    function updateCell(row, selector, value, numericValueForClass) {
        const cell = row.querySelector(selector);
        if(cell) {
            cell.innerText = value;
            if (numericValueForClass !== undefined) {
                cell.className = `${selector.substring(1)} ${numericValueForClass > 0 ? 'positive' : (numericValueForClass < 0 ? 'negative' : '')}`;
            }
        }
    }

    function findWatchlistItem(identifier) {
        const key = SecurityIdentifier.getKey(identifier);
        return appData.watchlist.find(item => SecurityIdentifier.getKey(item) === key);
    }

    function setSecurityResolution(message, state = 'info') {
        const container = document.getElementById('security-resolution');
        if (!container) return;
        container.replaceChildren();
        container.hidden = !message;
        container.className = `security-resolution ${state}`;
        if (message) container.textContent = message;
    }

    function renderSecurityCandidates(candidates) {
        const container = document.getElementById('security-resolution');
        if (!container) return;
        pendingSecurityCandidates = candidates;
        container.replaceChildren();
        container.hidden = false;
        container.className = 'security-resolution warning';

        const label = document.createElement('span');
        label.textContent = '检测到同号证券，请选择：';
        container.appendChild(label);
        const typeLabels = {
            stock: '股票',
            index: '指数',
            fund: '基金',
            bond: '债券',
            convertible_bond: '可转债',
            unknown: '证券'
        };
        candidates.forEach(candidate => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'security-choice-btn';
            button.dataset.symbol = candidate.symbol;
            button.textContent = `${SecurityIdentifier.MARKET_LABELS[candidate.market]}市 · ${candidate.name} · ${typeLabels[candidate.type] || '证券'}`;
            container.appendChild(button);
        });
    }

    function addResolvedSecurity(candidate) {
        if (!candidate) return;
        if (!Portfolio.addToWatchlist(appData, candidate)) {
            setSecurityResolution('该项目已在自选列表中。', 'warning');
            return;
        }

        if (candidate.info) {
            stockInfoCache[candidate.symbol] = candidate.info;
            if (!stockInfoCache[candidate.code]) stockInfoCache[candidate.code] = candidate.info;
        }
        document.getElementById('add-code-watchlist').value = '';
        pendingSecurityCandidates = [];
        setSecurityResolution(`${candidate.name}（${candidate.symbol}）已添加。`, 'success');
        saveDataToLocalStorage();
        renderAll();
    }

    async function handleGlobalClick(e) {
        const target = e.target;
        if (target.matches('.security-choice-btn')) {
            const candidate = pendingSecurityCandidates.find(item => item.symbol === target.dataset.symbol);
            addResolvedSecurity(candidate);
            return;
        }
        if (target.matches('.tab-delete-btn')) {
            const accountName = target.dataset.name || '当前账户';
            if (confirm(`确定删除“${accountName}”吗？`)) {
                Portfolio.deleteAccount(appData, target.dataset.accountId);
                if (activeTabId === target.dataset.accountId) activeTabId = 'tab-total';
                saveDataToLocalStorage();
                renderAll();
            }
            return;
        }
        if (target.matches('.tab-name') && target.isContentEditable) return;
        if (target.closest('.tab-link')) {
            activeTabId = target.closest('.tab-link').dataset.tab;
            viewRenderer.setActiveTab();
            return;
        }
        if (target.id === 'toggle-privacy-btn') {
            appData.settings.isPrivacyMode = !appData.settings.isPrivacyMode;
            saveDataToLocalStorage();
            viewRenderer.renderDashboard();
            return;
        }
        if (target.id === 'add-account-btn') {
            const name = prompt("请输入新账户的名称：", `账户${appData.accounts.length + 1}`);
            if (name) {
                const newAccount = Portfolio.addAccount(appData, name);
                activeTabId = newAccount.id;
                saveDataToLocalStorage();
                renderAll();
            }
        }
        if (target.id === 'settle-btn') {
            if (confirm("确定要更新当前基准吗？")) {
                appData.settings.yesterdayAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
                saveDataToLocalStorage(); 
                renderAll(); 
                alert('基准已更新！');
            }
        }
        if (target.id === 'export-data-btn') DataService.export(appData);
        if (target.id === 'import-data-btn') document.getElementById('import-file-input').click();
        if (target.id === 'add-btn-watchlist') {
            const input = document.getElementById('add-code-watchlist');
            const marketSelect = document.getElementById('add-market-watchlist');
            const originalText = target.textContent;
            target.disabled = true;
            target.textContent = '识别中...';
            pendingSecurityCandidates = [];
            setSecurityResolution('');
            try {
                const result = await StockService.resolveSecurity(input.value, marketSelect?.value || 'AUTO');
                if (result.status === 'resolved') {
                    addResolvedSecurity(result.security);
                } else if (result.status === 'ambiguous') {
                    renderSecurityCandidates(result.candidates);
                } else if (result.status === 'invalid') {
                    setSecurityResolution('请输入六位代码，或输入 SH/SZ/BJ 加六位代码。', 'error');
                } else {
                    setSecurityResolution('未找到该证券，请检查代码或手动指定市场。', 'error');
                }
            } finally {
                target.disabled = false;
                target.textContent = originalText;
            }
        }
        if (target.matches('.add-holding-btn')) {
            const accountId = target.dataset.account;
            const container = document.getElementById(accountId);
            const symbol = container.querySelector('.add-code-input').value;
            const shares = parseInt(container.querySelector('.add-shares-input').value);
            if (!symbol || isNaN(shares) || shares <= 0) { alert('请输入有效信息。'); return; }
            const security = findWatchlistItem(symbol);
            const info = SecurityIdentifier.getCacheEntry(stockInfoCache, security || symbol);
            if (!info || !info.price) { alert('无法获取价格信息。'); return; }
            if (Portfolio.addHolding(appData, accountId, { ...security, shares, costAmount: shares * info.price })) {
                saveDataToLocalStorage();
                await fetchAllStockDataAndUpdateUI();
                renderAll();
            }
        }
        if (target.id === 'calc-reset-price-btn') { manualPrice = null; performCalculations(); }
        if (target.id === 'add-breakdown-btn') {
            const descInput = document.getElementById('add-breakdown-description');
            const amountInput = document.getElementById('add-breakdown-amount');
            const amount = parseFloat(amountInput.value);
            if (descInput.value && !isNaN(amount)) {
                appData.assetBreakdown.push({ id: 'breakdown' + Date.now(), description: descInput.value.trim(), amount });
                descInput.value = ''; amountInput.value = '';
                saveDataToLocalStorage();
                renderAll();
            }
        }
        if (target.matches('.delete-btn')) {
            if (confirm('确定要删除吗？')) {
                if (target.matches('.delete-holding-btn')) Portfolio.deleteHolding(appData, target.dataset.accountId, target.dataset.symbol || target.dataset.code);
                if (target.matches('.delete-watchlist-btn')) Portfolio.removeFromWatchlist(appData, target.dataset.symbol || target.dataset.code);
                if (target.matches('.delete-breakdown-btn')) appData.assetBreakdown = appData.assetBreakdown.filter(item => item.id !== target.dataset.breakdownId);
                saveDataToLocalStorage();
                renderAll();
            }
        }
    }

    function handleGlobalChange(e) {
        const target = e.target;
        if (target.matches('.cash-input')) {
            const account = appData.accounts.find(a => a.id === target.dataset.accountId);
            if(account) { account.cash = parseFloat(target.value) || 0; saveDataToLocalStorage(); updateDynamicValues(); }
        }
        if (target.matches('.ytd-price-input-watchlist')) {
            appData.ytdData[target.dataset.symbol || target.dataset.code] = parseFloat(target.value) || 0;
            saveDataToLocalStorage(); updateDynamicValues();
        }
        if (target.id === 'import-file-input') {
            const file = e.target.files[0];
            if (!file) return;
            DataService.import(file).then(importedData => {
                if (confirm("导入新数据将覆盖当前所有数据，确定要继续吗？")) {
                    appData = importedData;
                    activeTabId = appData.accounts.length > 0 ? appData.accounts[0].id : 'tab-total';
                    saveDataToLocalStorage();
                    fetchAllStockDataAndUpdateUI().then(() => renderAll());
                    alert('数据导入成功！');
                }
            }).catch(err => alert(err.message)).finally(() => e.target.value = '');
        }
        if (target.id === 'notes-textarea') { appData.notes = target.value; saveDataToLocalStorage(); }
        if (target.matches('.grid-percent-input')) dashboardCalculator.calculateTargetPriceFromPercent(target, getCurrentPrice());
        if (target.matches('.grid-price-input')) dashboardCalculator.calculatePercentFromTargetPrice(target, getCurrentPrice());
        if (target.matches('.show-in-popup-checkbox')) {
            const item = findWatchlistItem(target.dataset.symbol || target.dataset.code);
            if (item) {
                item.showInPopup = target.checked;
                saveDataToLocalStorage();
            }
        }
        if (target.matches('.alert-enabled-checkbox')) {
            const item = findWatchlistItem(target.dataset.symbol || target.dataset.code);
            if (item) {
                if (!item.alertConfig) item.alertConfig = { upperPercent: 0, lowerPercent: 0, enabled: false };
                item.alertConfig.enabled = target.checked;
                saveDataToLocalStorage();
            }
        }
        if (target.matches('.alert-upper-input')) {
            const item = findWatchlistItem(target.dataset.symbol || target.dataset.code);
            if (item) {
                if (!item.alertConfig) item.alertConfig = { upperPercent: 0, lowerPercent: 0, enabled: false };
                item.alertConfig.upperPercent = parseFloat(target.value) || 0;
                saveDataToLocalStorage();
            }
        }
        if (target.matches('.alert-lower-input')) {
            const item = findWatchlistItem(target.dataset.symbol || target.dataset.code);
            if (item) {
                if (!item.alertConfig) item.alertConfig = { upperPercent: 0, lowerPercent: 0, enabled: false };
                item.alertConfig.lowerPercent = parseFloat(target.value) || 0;
                saveDataToLocalStorage();
            }
        }
    }
    
    function handleGlobalBlur(e) {
        const target = e.target;
        if (target.matches('.tab-name')) {
            const account = appData.accounts.find(a => a.id === target.dataset.accountId);
            if (account && account.name !== target.innerText) { account.name = target.innerText; saveDataToLocalStorage(); renderAll(); }
        }
        if (target.id === 'summary-total-cost') {
            const val = parseFloat(target.innerText.replace(/,/g, ''));
            if (!isNaN(val)) { appData.settings.totalCost = val; saveDataToLocalStorage(); updateDynamicValues(); }
        }
        if (target.id === 'summary-yesterday-assets') {
            const val = parseFloat(target.innerText.replace(/,/g, ''));
            if (!isNaN(val)) { appData.settings.yesterdayAssets = val; saveDataToLocalStorage(); updateDynamicValues(); }
        }
        if (target.matches('.editable-shares')) {
            const { accountId, code, symbol } = target.dataset;
            const account = appData.accounts.find(a => a.id === accountId);
            const holding = account?.holdings.find(h => SecurityIdentifier.getKey(h) === (symbol || code));
            const newShares = parseInt(target.innerText.replace(/,/g, ''), 10);
            if (holding && !isNaN(newShares) && newShares >= 0) {
                holding.shares = newShares;
                holding.costAmount = newShares * (SecurityIdentifier.getCacheEntry(stockInfoCache, holding)?.price || 0);
                saveDataToLocalStorage();
                viewRenderer.renderAccountContents('accounts-content-container');
                viewRenderer.setActiveTab();
                updateDynamicValues();
            }
            if (holding) target.innerText = holding.shares.toLocaleString();
        }
        if (target.matches('.editable-breakdown-description')) {
            const item = appData.assetBreakdown.find(b => b.id === target.dataset.breakdownId);
            if (item) { item.description = target.innerText; saveDataToLocalStorage(); }
        }
        if (target.matches('.editable-breakdown-amount')) {
            const item = appData.assetBreakdown.find(b => b.id === target.dataset.breakdownId);
            const newAmount = parseFloat(target.innerText.replace(/,/g, ''));
            if (item && !isNaN(newAmount)) { item.amount = newAmount; saveDataToLocalStorage(); updateDynamicValues(); }
            if (item) target.innerText = item.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
    }

    function renderCalculator() { dashboardCalculator.performCalculations(); }
    function performCalculations() { dashboardCalculator.performCalculations(); }
    function getCurrentPrice() {
        const selectedCode = document.getElementById('calc-stock-select').value;
        return manualPrice !== null && manualPrice > 0 ? manualPrice : (stockInfoCache[selectedCode]?.price || 0);
    }

    function updateAccountSummary(accountId, totalAssets) {
        const account = appData.accounts.find(a => a.id === accountId);
        if (!account) return;
        const marketValue = Calculator.calculateMarketValue(account.holdings, stockInfoCache);
        const accountContent = document.getElementById(accountId);
        const summary = accountContent?.querySelector('.account-summary');
        if(summary) {
            summary.querySelector('.market-value').innerText = marketValue.toFixed(2);
            summary.querySelector('.total-assets').innerText = (marketValue + account.cash).toFixed(2);
            summary.querySelector('.position-ratio').innerText = `${Calculator.calculatePositionRatio(marketValue, totalAssets).toFixed(3)}%`;
        }
        const cashPosition = accountContent?.querySelector('.cash-position-ratio');
        if (cashPosition) cashPosition.innerText = `${Calculator.calculatePositionRatio(account.cash, totalAssets).toFixed(3)}%`;
    }

    init();
});
