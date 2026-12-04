import { StockService } from '../modules/stock.js';
import { Calculator } from '../modules/calculator.js';
import { Portfolio } from '../modules/portfolio.js';
import { DragDropManager } from '../modules/drag-drop-manager.js';
import { UIAnimator } from '../modules/ui-animator.js';
import { DataService } from '../modules/data-service.js';
import { DashboardCalculator } from '../modules/dashboard-calculator.js';
import { ViewRenderer } from '../modules/view-renderer.js';
import { SecurityIdentifier } from '../modules/security.js';
import { DailySummaryService } from '../modules/daily-summary.js';

document.addEventListener('DOMContentLoaded', function() {
    
    const getDefaultData = () => Portfolio.createDefaultData();

    let appData = getDefaultData();
    let stockInfoCache = {};
    let activeTabId = null;
    let refreshInterval;
    let manualPrice = null;
    let pendingSecurityCandidates = [];
    let privacyRevealTimer = null;
    let isPrivacyRevealAll = false;
    const hoveredPrivacyValueIds = new Set();
    const PRIVACY_REVEAL_DURATION = 2000;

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

        document.querySelectorAll('.summary-card, .net-asset-summary .summary-row').forEach(item => {
            const valueId = item.querySelector('.value')?.id;
            if (!valueId) return;
            item.addEventListener('mouseenter', () => {
                hoveredPrivacyValueIds.add(valueId);
                renderPrivacySensitiveValues();
            });
            item.addEventListener('mouseleave', () => {
                hoveredPrivacyValueIds.delete(valueId);
                renderPrivacySensitiveValues();
            });
        });
        window.addEventListener('blur', concealTemporaryPrivacyReveals);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) concealTemporaryPrivacyReveals();
        });
        document.addEventListener('keydown', event => {
            const modal = document.getElementById('daily-summary-modal');
            if (event.key === 'Escape' && modal && !modal.hidden) closeDailySummaryDialog();
        });

        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
            chrome.runtime.onMessage.addListener((message) => {
                if (message.type === 'PORTFOLIO_UPDATED') {
                    appData = DataService.normalize(message.data);
                    updateDynamicValues();
                }
            });
        }
    }

    function renderDashboardWithPrivacy() {
        viewRenderer.renderDashboard({
            revealAll: isPrivacyRevealAll,
            revealedSummaryIds: hoveredPrivacyValueIds
        });
    }

    function renderPrivacySensitiveValues() {
        renderDashboardWithPrivacy();
        viewRenderer.updateNetAssetCalculation({
            revealAll: isPrivacyRevealAll,
            revealedNetAssetIds: hoveredPrivacyValueIds
        });
    }

    function stopPrivacyReveal() {
        if (privacyRevealTimer) clearTimeout(privacyRevealTimer);
        privacyRevealTimer = null;
        isPrivacyRevealAll = false;
    }

    function concealTemporaryPrivacyReveals() {
        const hadTemporaryReveal = isPrivacyRevealAll || hoveredPrivacyValueIds.size > 0;
        stopPrivacyReveal();
        hoveredPrivacyValueIds.clear();
        const activeElement = document.activeElement;
        if (activeElement instanceof HTMLElement && activeElement.closest('.summary-card, .net-asset-summary .summary-row')) {
            activeElement.blur();
        }
        if (hadTemporaryReveal && appData.settings.isPrivacyMode) {
            renderPrivacySensitiveValues();
        }
    }

    function startPrivacyReveal() {
        stopPrivacyReveal();
        isPrivacyRevealAll = true;
        renderPrivacySensitiveValues();
        privacyRevealTimer = setTimeout(() => {
            privacyRevealTimer = null;
            isPrivacyRevealAll = false;
            renderPrivacySensitiveValues();
        }, PRIVACY_REVEAL_DURATION);
    }

    function showConfirmation(message, options = {}) {
        const {
            title = '请确认',
            confirmText = '确认',
            danger = false
        } = options;
        const modal = document.getElementById('confirm-modal');
        const titleElement = document.getElementById('confirm-modal-title');
        const messageElement = document.getElementById('confirm-modal-message');
        const cancelButton = document.getElementById('confirm-modal-cancel');
        const confirmButton = document.getElementById('confirm-modal-confirm');
        if (!modal || !titleElement || !messageElement || !cancelButton || !confirmButton) {
            return Promise.resolve(false);
        }

        titleElement.textContent = title;
        messageElement.textContent = message;
        confirmButton.textContent = confirmText;
        modal.classList.toggle('is-danger', danger);
        modal.hidden = false;
        document.body.classList.add('confirm-modal-open');
        const previousFocus = document.activeElement;

        return new Promise(resolve => {
            const close = result => {
                modal.hidden = true;
                document.body.classList.remove('confirm-modal-open');
                cancelButton.removeEventListener('click', handleCancel);
                confirmButton.removeEventListener('click', handleConfirm);
                modal.removeEventListener('click', handleBackdropClick);
                document.removeEventListener('keydown', handleKeydown);
                if (previousFocus instanceof HTMLElement) previousFocus.focus();
                resolve(result);
            };
            const handleCancel = () => close(false);
            const handleConfirm = () => close(true);
            const handleBackdropClick = event => {
                if (event.target === modal) close(false);
            };
            const handleKeydown = event => {
                if (event.key === 'Escape') close(false);
            };

            cancelButton.addEventListener('click', handleCancel);
            confirmButton.addEventListener('click', handleConfirm);
            modal.addEventListener('click', handleBackdropClick);
            document.addEventListener('keydown', handleKeydown);
            confirmButton.focus();
        });
    }

    function openDailySummaryDialog() {
        const modal = document.getElementById('daily-summary-modal');
        const output = document.getElementById('daily-summary-output');
        const status = document.getElementById('daily-summary-copy-status');
        if (!modal || !output) return;
        output.value = DailySummaryService.generateSummary(appData, stockInfoCache, new Date());
        if (status) status.textContent = '';
        modal.hidden = false;
        document.body.classList.add('daily-summary-modal-open');
        output.focus();
        output.setSelectionRange(0, 0);
    }

    function closeDailySummaryDialog() {
        const modal = document.getElementById('daily-summary-modal');
        if (!modal) return;
        modal.hidden = true;
        document.body.classList.remove('daily-summary-modal-open');
    }

    async function copyDailySummary() {
        const output = document.getElementById('daily-summary-output');
        const status = document.getElementById('daily-summary-copy-status');
        if (!output) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(output.value);
            } else {
                output.focus();
                output.select();
                if (!document.execCommand('copy')) throw new Error('copy failed');
            }
            if (status) status.textContent = '已复制到剪贴板';
        } catch (error) {
            if (status) status.textContent = '复制失败，请手动复制';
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
            updateAccountTotals(account.id, totalAssets);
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
        renderPrivacySensitiveValues();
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
            if (await showConfirmation(`确定删除账户“${accountName}”吗？该账户的持仓和现金数据也会一并删除。`, {
                title: '删除账户',
                confirmText: '确认删除',
                danger: true
            })) {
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
            if (!appData.settings.isPrivacyMode) {
                appData.settings.isPrivacyMode = true;
                stopPrivacyReveal();
                saveDataToLocalStorage();
                renderPrivacySensitiveValues();
            } else if (isPrivacyRevealAll) {
                stopPrivacyReveal();
                renderPrivacySensitiveValues();
            } else {
                startPrivacyReveal();
            }
            return;
        }
        if (target.id === 'generate-daily-summary-btn') {
            openDailySummaryDialog();
            return;
        }
        if (target.id === 'daily-summary-copy-btn') {
            await copyDailySummary();
            return;
        }
        if (target.id === 'daily-summary-close-btn' || target.id === 'daily-summary-modal') {
            closeDailySummaryDialog();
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
            if (await showConfirmation('确定要更新当前基准吗？同时会保存今日持仓快照。', {
                title: '更新当前基准',
                confirmText: '确认更新'
            })) {
                appData.settings.yesterdayAssets = Calculator.calculateTotalAssets(appData.accounts, stockInfoCache);
                DailySummaryService.saveSnapshot(appData, stockInfoCache, new Date());
                saveDataToLocalStorage(); 
                renderAll(); 
                target.textContent = '已更新';
                target.classList.add('is-success-feedback');
                setTimeout(() => {
                    target.textContent = '更新基准';
                    target.classList.remove('is-success-feedback');
                }, 1500);
            }
            return;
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
        if (target.matches('.add-pending-buy-btn')) {
            const account = appData.accounts.find(item => item.id === target.dataset.accountId);
            if (account && (!Array.isArray(account.pendingBuyOrders) || account.pendingBuyOrders.length === 0)) {
                // 首笔输入始终占用“未成交买单冻结”主行；按钮新增的是下一笔。
                Portfolio.addPendingBuyOrder(appData, target.dataset.accountId);
            }
            const order = Portfolio.addPendingBuyOrder(appData, target.dataset.accountId);
            if (order) {
                saveDataToLocalStorage();
                viewRenderer.renderAccountContents('accounts-content-container');
                viewRenderer.setActiveTab();
                updateDynamicValues();
                const input = document.querySelector(`.pending-buy-input[data-order-id="${order.id}"]`);
                input?.focus();
                input?.select();
            }
            return;
        }
        if (target.matches('.delete-pending-buy-btn')) {
            if (await showConfirmation('确定删除这笔未成交买单吗？删除后现金合计将重新计算。', {
                title: '删除未成交买单',
                confirmText: '确认删除',
                danger: true
            })) {
                Portfolio.deletePendingBuyOrder(appData, target.dataset.accountId, target.dataset.orderId);
                saveDataToLocalStorage();
                viewRenderer.renderAccountContents('accounts-content-container');
                viewRenderer.setActiveTab();
                updateDynamicValues();
            }
            return;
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
            let deleteMessage = '确定删除这条记录吗？删除后将无法恢复。';
            let deleteTitle = '确认删除';
            if (target.matches('.delete-holding-btn')) {
                deleteTitle = '删除持仓';
                deleteMessage = '确定删除这条持仓记录吗？';
            } else if (target.matches('.delete-watchlist-btn')) {
                deleteTitle = '删除自选项目';
                deleteMessage = '确定从自选列表中删除这个项目吗？';
            } else if (target.matches('.delete-breakdown-btn')) {
                deleteTitle = '删除调整项';
                deleteMessage = '确定删除这条调整明细吗？';
            }
            if (await showConfirmation(deleteMessage, {
                title: deleteTitle,
                confirmText: '确认删除',
                danger: true
            })) {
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
        if (target.matches('.available-cash-input')) {
            const account = appData.accounts.find(a => a.id === target.dataset.accountId);
            if (account) {
                account.availableCash = parseFloat(target.value) || 0;
                Portfolio.syncAccountCash(account);
                target.value = account.availableCash;
                saveDataToLocalStorage();
                updateDynamicValues();
            }
        }
        if (target.matches('.pending-buy-input')) {
            const amount = Math.max(0, parseFloat(target.value) || 0);
            let orderId = target.dataset.orderId;
            if (!orderId) {
                const order = Portfolio.addPendingBuyOrder(appData, target.dataset.accountId);
                orderId = order?.id;
                if (orderId) {
                    target.dataset.orderId = orderId;
                    const ratio = target.closest('tr')?.querySelector('.pending-buy-position-ratio');
                    if (ratio) ratio.dataset.orderId = orderId;
                }
            }
            if (orderId && Portfolio.updatePendingBuyOrder(appData, target.dataset.accountId, orderId, amount)) {
                target.value = amount;
                saveDataToLocalStorage();
                updateDynamicValues();
            }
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

    function updateAccountTotals(accountId, totalAssets) {
        const account = appData.accounts.find(a => a.id === accountId);
        if (!account) return;
        const marketValue = Calculator.calculateMarketValue(account.holdings, stockInfoCache);
        const cashTotal = Calculator.calculateAccountCash(account);
        const accountTotal = marketValue + cashTotal;
        const accountContent = document.getElementById(accountId);
        const stockTotalValue = accountContent?.querySelector('.stock-total-value');
        if (stockTotalValue) stockTotalValue.innerText = marketValue.toFixed(2);
        const stockTotalPosition = accountContent?.querySelector('.stock-total-position-ratio');
        if (stockTotalPosition) stockTotalPosition.innerText = `${Calculator.calculatePositionRatio(marketValue, totalAssets).toFixed(3)}%`;
        const availableCashPosition = accountContent?.querySelector('.available-cash-position-ratio');
        if (availableCashPosition) {
            availableCashPosition.innerText = `${Calculator.calculatePositionRatio(Number(account.availableCash) || 0, totalAssets).toFixed(3)}%`;
        }
        accountContent?.querySelectorAll('.pending-buy-position-ratio').forEach(ratio => {
            const order = account.pendingBuyOrders?.find(item => item.id === ratio.dataset.orderId);
            ratio.innerText = `${Calculator.calculatePositionRatio(Number(order?.amount) || 0, totalAssets).toFixed(3)}%`;
        });
        const cashTotalValue = accountContent?.querySelector('.cash-total-value');
        if (cashTotalValue) cashTotalValue.innerText = cashTotal.toFixed(2);
        const cashPosition = accountContent?.querySelector('.cash-position-ratio');
        if (cashPosition) cashPosition.innerText = `${Calculator.calculatePositionRatio(cashTotal, totalAssets).toFixed(3)}%`;
        const accountTotalValue = accountContent?.querySelector('.account-total-value');
        if (accountTotalValue) accountTotalValue.innerText = accountTotal.toFixed(2);
        const accountTotalPosition = accountContent?.querySelector('.account-total-position-ratio');
        if (accountTotalPosition) accountTotalPosition.innerText = `${Calculator.calculatePositionRatio(accountTotal, totalAssets).toFixed(3)}%`;
    }

    init();
});
