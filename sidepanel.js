/**
 * Review Data Extractor - Sidepanel UI Controller
 */

document.addEventListener('DOMContentLoaded', () => {
  // --- DOM elements ---
  const serviceSelect = document.getElementById('service-select');
  const tabPanes = document.querySelectorAll('.tab-pane');
  
  // Google
  const parentSelectorInput = document.getElementById('parentSelector');
  const moreButtonSelectorInput = document.getElementById('moreButtonSelector');
  const reviewItemSelectorInput = document.getElementById('reviewItemSelector');
  const scrollIntervalInput = document.getElementById('scrollInterval');
  const maxScrollsInput = document.getElementById('maxScrolls');
  const getPreviewBtn = document.getElementById('getPreviewBtn');
  const mappingSection = document.getElementById('mappingSection');
  const previewSection = document.getElementById('previewSection');
  const previewContainer = document.getElementById('previewContainer');
  const closePreviewBtn = document.getElementById('closePreviewBtn');

  // Tabelog
  const tbMaxPagesInput = document.getElementById('tb-maxPages');
  const tbScrollIntervalInput = document.getElementById('tb-scrollInterval');

  // Ikyu
  const ikMaxScrollsInput = document.getElementById('ik-maxScrolls');
  const ikScrollIntervalInput = document.getElementById('ik-scrollInterval');

  // Common
  const enableCsvCheckbox = document.getElementById('enableCsv');
  const enableHtmlCheckbox = document.getElementById('enableHtml');
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  
  // Status Display
  const statusSection = document.getElementById('statusSection');
  const statusIndicator = document.getElementById('statusIndicator');
  const statusText = document.getElementById('statusText');
  const scrollCount = document.getElementById('scrollCount');
  const reviewCount = document.getElementById('reviewCount');
  const elapsedTime = document.getElementById('elapsedTime');
  const progressFill = document.getElementById('progressFill');
  const logSection = document.getElementById('logSection');
  const logArea = document.getElementById('logArea');
  const clearLogBtn = document.getElementById('clearLogBtn');

  // Modal
  const mappingModal = document.getElementById('mappingModal');
  const modalSnippet = document.getElementById('modalSnippet');
  const modalTargetLabel = document.getElementById('modalTargetLabel');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const modalMode = document.getElementById('modalMode');
  const modalAttrName = document.getElementById('modalAttrName');
  const modalAttrField = document.getElementById('modalAttrField');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const modalSaveBtn = document.getElementById('modalSaveBtn');

  // --- State ---
  let activeTab = 'google';
  let googleMappings = {
    name: { path: '', mode: 'text', attr: '' },
    rating: { path: '', mode: 'aria', attr: '' },
    date: { path: '', mode: 'text', attr: '' },
    comment: { path: '', mode: 'text', attr: '' }
  };
  let isRunning = false;
  let startTime = null;
  let timerInterval = null;
  let currentPickingField = null;
  let pendingMapping = null;

  // --- Functions ---
  chrome.storage.local.get(['googleConfig', 'tabelogConfig', 'enableCsv', 'enableHtml'], (data) => {
    // URLによる自動検知を優先するため、data.activeTab の復元は行わない
    if (data.googleConfig) {
      parentSelectorInput.value = data.googleConfig.parentSelector || '';
      moreButtonSelectorInput.value = data.googleConfig.moreButtonSelector || '';
      reviewItemSelectorInput.value = data.googleConfig.reviewItemSelector || '';
      scrollIntervalInput.value = data.googleConfig.scrollInterval || 800;
      maxScrollsInput.value = data.googleConfig.maxScrolls || 500;
      if (data.googleConfig.mappings) {
          googleMappings = data.googleConfig.mappings;
          updateMappingUI();
      }
    }
    if (data.tabelogConfig) {
      tbMaxPagesInput.value = data.tabelogConfig.maxPages || 10;
      tbScrollIntervalInput.value = data.tabelogConfig.scrollInterval || 1200;
    }
    if (data.ikyuConfig) {
      ikMaxScrollsInput.value = data.ikyuConfig.maxScrolls || 100;
      ikScrollIntervalInput.value = data.ikyuConfig.scrollInterval || 1500;
    }
    if (data.enableCsv !== undefined) enableCsvCheckbox.checked = data.enableCsv;
    if (data.enableHtml !== undefined) enableHtmlCheckbox.checked = data.enableHtml;
  });

  const saveSettings = () => {
    chrome.storage.local.set({
      activeTab,
      enableCsv: enableCsvCheckbox.checked,
      enableHtml: enableHtmlCheckbox.checked,
      googleConfig: {
        parentSelector: parentSelectorInput.value,
        moreButtonSelector: moreButtonSelectorInput.value,
        reviewItemSelector: reviewItemSelectorInput.value,
        scrollInterval: parseInt(scrollIntervalInput.value),
        maxScrolls: parseInt(maxScrollsInput.value),
        mappings: googleMappings
      },
      tabelogConfig: {
        maxPages: parseInt(tbMaxPagesInput.value),
        scrollInterval: parseInt(tbScrollIntervalInput.value)
      },
      ikyuConfig: {
        maxScrolls: parseInt(ikMaxScrollsInput.value),
        scrollInterval: parseInt(ikScrollIntervalInput.value)
      }
    });
  };

  const switchTab = (tabId) => {
    activeTab = tabId;
    if (serviceSelect) serviceSelect.value = tabId;
    tabPanes.forEach(pane => pane.classList.toggle('active', pane.id === `${tabId}-tab`));
    
    // UI states depending on service
    if (tabId === 'unsupported') {
        document.body.className = '';
        startBtn.disabled = true;
    } else {
        document.body.className = `theme-${tabId}`;
        startBtn.disabled = false;
    }
    saveSettings();
  };

  const detectService = (url) => {
    if (!url) return;
    if (url.includes('google.com') || url.includes('google.co.jp')) {
      switchTab('google');
    } else if (url.includes('tabelog.com')) {
      switchTab('tabelog');
    } else if (url.includes('ikyu.com')) {
      switchTab('ikyu');
    } else {
      switchTab('unsupported');
    }
  };

  // 初期化：現在のタブのURLをチェック
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].url) {
      detectService(tabs[0].url);
    }
  });

  // タブのURLが更新された場合
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0] && tabs[0].id === tabId) {
          detectService(changeInfo.url);
        }
      });
    }
  });

  // アクティブなタブが切り替わった場合
  chrome.tabs.onActivated.addListener((activeInfo) => {
    chrome.tabs.get(activeInfo.tabId, (tab) => {
      if (tab.url) detectService(tab.url);
    });
  });

  const updateMappingUI = () => {
    for (const key in googleMappings) {
      const input = document.getElementById(`${key}Selector`);
      const modeDisplay = document.getElementById(`${key}ModeDisplay`);
      if (input) {
        input.value = googleMappings[key].path || '';
        if (modeDisplay) {
            const m = googleMappings[key];
            const attr = m.mode === 'attr' ? `:${m.attr}` : '';
            modeDisplay.textContent = m.path ? `[${m.mode}${attr}]` : '';
        }
        input.parentElement.classList.toggle('active', !!googleMappings[key].path);
      }
    }
    if (Object.values(googleMappings).some(m => m.path)) mappingSection.classList.remove('hidden');
  };

  const addLog = (message, level = 'info') => {
    logSection.classList.remove('hidden');
    const entry = document.createElement('div');
    entry.className = `log-entry ${level}`;
    const time = new Date().toLocaleTimeString('ja-JP');
    entry.innerHTML = `<span class="time">[${time}]</span> ${message}`;
    logArea.appendChild(entry);
    logArea.scrollTop = logArea.scrollHeight;
  };

  const setRunningState = (running, statusMsg = null) => {
    isRunning = running;
    startBtn.disabled = running;
    stopBtn.disabled = !running;
    
    if (running) {
      statusSection.classList.remove('hidden');
      statusIndicator.className = 'status-indicator running';
      statusText.textContent = statusMsg || '取得中...';
      startTime = Date.now();
      timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        elapsedTime.textContent = `${elapsed}s`;
      }, 1000);
    } else {
      statusIndicator.className = 'status-indicator completed';
      statusText.textContent = statusMsg || (statusText.textContent === '停止中' ? '停止中' : '出力完了');
      if (timerInterval) clearInterval(timerInterval);
    }
  };

  // --- Core Methods ---
  /**
   * 最適なフレームIDを特定する (リトライ付き)
   */
  async function findBestFrame(tabId, config, type) {
    let parentSel = config?.parentSelector;
    if (type === 'google' || !parentSel) {
        parentSel = '.m6B62e, .jftiEf, .review-dialog-list, .lS37K, [data-review-id]'; 
    }

    // 最大3秒間、500msおきにリトライ
    for (let i = 0; i < 6; i++) {
        const frames = await chrome.webNavigation.getAllFrames({ tabId });
        const checks = frames.map(async (f) => {
          try {
            const res = await chrome.scripting.executeScript({
              target: { tabId, frameIds: [f.frameId] },
              args: [parentSel],
              func: (sel) => {
                  const selectors = sel.split(',').map(s => s.trim());
                  return selectors.some(s => !!document.querySelector(s));
              }
            });
            return { frameId: f.frameId, found: res[0]?.result };
          } catch (e) { return { frameId: f.frameId, found: false }; }
        });

        const results = await Promise.all(checks);
        const match = results.find(r => r.found);
        if (match) return match.frameId;

        await new Promise(r => setTimeout(r, 500));
        if (i > 0) addLog(`Retrying to find review element... (${i}/5)`, 'info');
    }
    
    return 0; // 見つからなければトップ
  }

  async function executeCommand(tabId, action, config, type) {
    let scripts = [];
    if (type === 'tabelog') {
      scripts = ['review-get-tabelog.js', 'engine-tabelog.js'];
    } else if (type === 'ikyu') {
      scripts = ['review-get-ikyu.js', 'engine-ikyu.js'];
    } else {
      scripts = ['review-get-google.js', 'engine-google.js'];
    }
    
    // 最適なフレームを見つけて注入
    const frameId = await findBestFrame(tabId, config, type);
    addLog(`Target Frame identified: ${frameId === 0 ? 'Top' : 'iframe(' + frameId + ')'}`, 'info');

    await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: scripts });
    await new Promise(r => setTimeout(r, 100));

    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      args: [action, config],
      func: async (act, cfg) => {
        if (!window.__reviewExtractor) return { error: 'Engine failed' };
        if (act === 'start') return window.__reviewExtractor.start(cfg);
        if (act === 'stop') return window.__reviewExtractor.stop();
        if (act === 'getPreview') return window.__reviewExtractor.getPreview(cfg);
      }
    });
    return results[0]?.result;
  }

  // --- Listeners ---
  if (serviceSelect) {
    serviceSelect.addEventListener('change', () => switchTab(serviceSelect.value));
  }
  clearLogBtn.addEventListener('click', () => { logArea.innerHTML = ''; logSection.classList.add('hidden'); });

  [enableCsvCheckbox, enableHtmlCheckbox, parentSelectorInput, moreButtonSelectorInput, reviewItemSelectorInput, scrollIntervalInput, maxScrollsInput, tbMaxPagesInput, tbScrollIntervalInput, ikMaxScrollsInput, ikScrollIntervalInput].forEach(el => {
    if (el) el.addEventListener('change', saveSettings);
  });

  // Start Extraction
  startBtn.addEventListener('click', async () => {
    setRunningState(true);
    addLog(`解析処理を開始します (${activeTab})`, 'info');

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      let config;
      if (activeTab === 'tabelog') {
          config = {
            maxScrolls: parseInt(tbMaxPagesInput.value),
            scrollInterval: parseInt(tbScrollIntervalInput.value),
            enableCsv: enableCsvCheckbox.checked,
            enableHtml: enableHtmlCheckbox.checked
          };
      } else if (activeTab === 'ikyu') {
          config = {
            maxScrolls: parseInt(ikMaxScrollsInput.value),
            scrollInterval: parseInt(ikScrollIntervalInput.value),
            enableCsv: enableCsvCheckbox.checked,
            enableHtml: enableHtmlCheckbox.checked
          };
      } else {
          config = {
            parentSelector: parentSelectorInput.value.trim(),
            reviewItemSelector: reviewItemSelectorInput.value.trim(),
            moreButtonSelector: moreButtonSelectorInput.value.trim(),
            scrollInterval: parseInt(scrollIntervalInput.value) || 800,
            maxScrolls: parseInt(maxScrollsInput.value) || 500,
            enableCsv: enableCsvCheckbox.checked,
            enableHtml: enableHtmlCheckbox.checked,
            mappings: googleMappings
          };
      }

      await executeCommand(tab.id, 'start', config, activeTab);
    } catch (err) {
      addLog(err.message, 'error');
      setRunningState(false);
    }
  });

  stopBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await executeCommand(tab.id, 'stop', null, activeTab);
    setRunningState(false, '停止中');
  });


  // Preview (Google Only)
  getPreviewBtn.addEventListener('click', async () => {
    const parentSelector = parentSelectorInput.value.trim();
    if (!parentSelector) return addLog('親要素を入力してください', 'error');
    try {
      addLog('プレビューを取得中...', 'info');
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = await executeCommand(tab.id, 'getPreview', { parentSelector, reviewItemSelector: reviewItemSelectorInput.value }, 'google');
      if (result.error) throw new Error(result.error);
      
      // データのみ格納、ポップアップを表示しない
      previewContainer.innerHTML = result.html;
      
      mappingSection.classList.remove('hidden');
      addLog('プレビューを取得しました。各項目の「指定」ボタンから割り当ててください。', 'success');
    } catch (err) { addLog(err.message, 'error'); }
  });

  const hideAllModals = () => {
    mappingModal.classList.add('hidden');
    currentPickingField = null;
    document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('active'));
  };

  if (modalCloseBtn) modalCloseBtn.addEventListener('click', hideAllModals);
  modalCancelBtn.addEventListener('click', hideAllModals);

  document.querySelectorAll('.pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!previewContainer.innerHTML) {
          return addLog('先に「プレビュー取得」を実行してください', 'warn');
      }
      const field = btn.dataset.field;
      currentPickingField = field;
      document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      const fieldName = btn.parentElement.querySelector('.mapping-label').textContent;
      modalTargetLabel.textContent = `「${fieldName}」の解析設定`;
      modalSnippet.textContent = 'プレビューから対象の要素をクリックしてください...';
      
      mappingModal.classList.remove('hidden');
      addLog(`${fieldName}をプレビューから選択してください`, 'info');
    });
  });

  previewContainer.addEventListener('click', (e) => {
    if (!currentPickingField) return;
    e.preventDefault(); e.stopPropagation();
    const target = e.target;
    if (target === previewContainer) return;

    // Relative path nth-child
    const parts = [];
    let node = target;
    while (node && node !== previewContainer.firstElementChild) {
      const p = node.parentElement;
      if (!p) break;
      const idx = Array.prototype.indexOf.call(p.children, node) + 1;
      parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${idx})`);
      node = p;
    }
    const path = parts.join(' > ');
    pendingMapping = { path };
    
    // フィールド名を表示して、抽出方式のみ選ばせる
    const fieldName = document.querySelector(`.mapping-item[data-field="${currentPickingField}"] .mapping-label`).textContent;
    modalTargetLabel.textContent = `「${fieldName}」の設定`;
    modalSnippet.textContent = target.textContent.trim().substring(0, 100) || '(テキストなし)';
    
    mappingModal.classList.remove('hidden');
  });

  modalSaveBtn.addEventListener('click', () => {
    const field = currentPickingField;
    if (!field || !pendingMapping) {
        return addLog('要素が選択されていません', 'warn');
    }
    googleMappings[field] = { path: pendingMapping.path, mode: modalMode.value, attr: modalAttrName.value };
    updateMappingUI();
    saveSettings();
    addLog(`「${field}」の設定を保存しました`, 'success');
    hideAllModals();
  });
  modalMode.addEventListener('change', () => modalAttrField.classList.toggle('hidden', modalMode.value !== 'attr'));
  modalCancelBtn.addEventListener('click', () => mappingModal.classList.add('hidden'));

  // Universal Messaging
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'progress') {
      scrollCount.textContent = msg.scrolls;
      
      let maxVal = 50;
      if (activeTab === 'tabelog') {
          maxVal = parseInt(tbMaxPagesInput.value) || 10;
      } else {
          maxVal = parseInt(maxScrollsInput.value) || 500;
      }
      
      const pct = Math.min((msg.scrolls / maxVal) * 100, 100);
      progressFill.style.width = `${pct}%`;
    }
    if (msg.type === 'log') addLog(msg.message, msg.level);
    if (msg.type === 'completed') {
      reviewCount.textContent = msg.reviewsParsed;
      setRunningState(false, '出力完了');
      addLog(`全ての解析が完了しました (件数: ${msg.reviewsParsed})`, 'success');
    }
    if (msg.type === 'stopped') setRunningState(false, '停止中');
  });
});
