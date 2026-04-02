/**
 * Google Review HTML Extractor - Popup Script
 */

document.addEventListener('DOMContentLoaded', () => {
  // DOM elements - Basic Settings
  const parentSelectorInput = document.getElementById('parentSelector');
  const moreButtonSelectorInput = document.getElementById('moreButtonSelector');
  const reviewItemSelectorInput = document.getElementById('reviewItemSelector');
  const scrollIntervalInput = document.getElementById('scrollInterval');
  const maxScrollsInput = document.getElementById('maxScrolls');
  const enableCsvCheckbox = document.getElementById('enableCsv');
  
  // DOM elements - Buttons & Sections
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  const getPreviewBtn = document.getElementById('getPreviewBtn');
  const mappingSection = document.getElementById('mappingSection');
  const previewSection = document.getElementById('previewSection');
  const previewContainer = document.getElementById('previewContainer');
  const closePreviewBtn = document.getElementById('closePreviewBtn');
  
  // DOM elements - Status & Logs
  const statusSection = document.getElementById('statusSection');
  const statusIndicator = document.getElementById('statusIndicator');
  const statusText = document.getElementById('statusText');
  const scrollCount = document.getElementById('scrollCount');
  const clickCount = document.getElementById('clickCount');
  const reviewCount = document.getElementById('reviewCount');
  const elapsedTime = document.getElementById('elapsedTime');
  const progressFill = document.getElementById('progressFill');
  const logSection = document.getElementById('logSection');
  const logArea = document.getElementById('logArea');
  const clearLogBtn = document.getElementById('clearLogBtn');

  // Modal Elements
  const mappingModal = document.getElementById('mappingModal');
  const modalSnippet = document.getElementById('modalSnippet');
  const modalField = document.getElementById('modalField');
  const modalMode = document.getElementById('modalMode');
  const modalAttrField = document.getElementById('modalAttrField');
  const modalAttrName = document.getElementById('modalAttrName');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const modalSaveBtn = document.getElementById('modalSaveBtn');

  // Mapping state
  let mappings = {
    name: { path: '', mode: 'text', attr: '' },
    rating: { path: '', mode: 'aria', attr: '' },
    date: { path: '', mode: 'text', attr: '' },
    comment: { path: '', mode: 'text', attr: '' }
  };
  let currentPickingField = null;
  let pendingMapping = null; // { path: '...', snippet: '...' }

  let isRunning = false;
  let startTime = null;
  let timerInterval = null;

  // Load saved settings
  chrome.storage.local.get(
    ['parentSelector', 'moreButtonSelector', 'reviewItemSelector', 'scrollInterval', 'maxScrolls', 'enableCsv', 'mappings'],
    (data) => {
      if (data.parentSelector) parentSelectorInput.value = data.parentSelector;
      if (data.moreButtonSelector) moreButtonSelectorInput.value = data.moreButtonSelector;
      if (data.reviewItemSelector) reviewItemSelectorInput.value = data.reviewItemSelector;
      if (data.scrollInterval) scrollIntervalInput.value = data.scrollInterval;
      if (data.maxScrolls) maxScrollsInput.value = data.maxScrolls;
      if (data.enableCsv !== undefined) enableCsvCheckbox.checked = data.enableCsv;
      if (data.mappings) {
        // マッピング構造のマイグレーション（古い形式からの対応）
        for (const key in data.mappings) {
          if (typeof data.mappings[key] === 'string') {
            mappings[key] = { path: data.mappings[key], mode: key === 'rating' ? 'aria' : 'text', attr: '' };
          } else {
            mappings[key] = data.mappings[key];
          }
        }
        updateMappingUI();
      }
    }
  );

  // Save settings
  const saveSettings = () => {
    chrome.storage.local.set({
      parentSelector: parentSelectorInput.value,
      moreButtonSelector: moreButtonSelectorInput.value,
      reviewItemSelector: reviewItemSelectorInput.value,
      scrollInterval: parseInt(scrollIntervalInput.value),
      maxScrolls: parseInt(maxScrollsInput.value),
      enableCsv: enableCsvCheckbox.checked,
      mappings: mappings
    });
  };

  const updateMappingUI = () => {
    for (const key in mappings) {
      const input = document.getElementById(`${key}Selector`);
      const modeDisplay = document.getElementById(`${key}ModeDisplay`);
      if (input) {
        input.value = mappings[key].path || '';
        if (modeDisplay) {
            const mode = mappings[key].mode || 'text';
            const attr = mode === 'attr' ? `:${mappings[key].attr}` : '';
            modeDisplay.textContent = mappings[key].path ? `[${mode}${attr}]` : '';
        }
        input.parentElement.classList.toggle('active', !!mappings[key].path);
      }
    }
    if (Object.values(mappings).some(m => m.path)) {
      mappingSection.classList.remove('hidden');
    }
  };

  [parentSelectorInput, moreButtonSelectorInput, reviewItemSelectorInput, scrollIntervalInput, maxScrollsInput, enableCsvCheckbox].forEach(el => {
    el.addEventListener('change', saveSettings);
  });

  // Logging
  function addLog(message, level = 'info') {
    logSection.classList.remove('hidden');
    const entry = document.createElement('div');
    entry.className = `log-entry ${level}`;
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    entry.innerHTML = `<span class="time">${time}</span>${message}`;
    logArea.appendChild(entry);
    logArea.scrollTop = logArea.scrollHeight;
  }

  clearLogBtn.addEventListener('click', () => {
    logArea.innerHTML = '';
    logSection.classList.add('hidden');
  });

  // Timer
  function startTimer() {
    startTime = Date.now();
    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const min = Math.floor(elapsed / 60);
      const sec = elapsed % 60;
      elapsedTime.textContent = min > 0 ? `${min}m${sec}s` : `${sec}s`;
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // Update UI state
  function setRunningState(running) {
    isRunning = running;
    startBtn.disabled = running;
    getPreviewBtn.disabled = running;
    stopBtn.disabled = !running;
    statusSection.classList.remove('hidden');

    if (running) {
      statusIndicator.className = 'status-indicator running';
      statusText.textContent = '実行中...';
      startTimer();
    }
  }

  function setCompletedState(message, status = 'completed') {
    isRunning = false;
    startBtn.disabled = false;
    getPreviewBtn.disabled = false;
    stopBtn.disabled = true;
    statusIndicator.className = `status-indicator ${status}`;
    statusText.textContent = message;
    stopTimer();
  }

  // Listen for messages from content script
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'progress') {
      scrollCount.textContent = msg.scrolls || 0;
      clickCount.textContent = msg.clicks || 0;
      const maxScr = parseInt(maxScrollsInput.value) || 500;
      const pct = Math.min((msg.scrolls / maxScr) * 100, 100);
      progressFill.style.width = `${pct}%`;
    }
    if (msg.type === 'log') addLog(msg.message, msg.level || 'info');
    if (msg.type === 'completed') {
      if (msg.reviewsParsed !== undefined) reviewCount.textContent = msg.reviewsParsed;
      const csvMsg = enableCsvCheckbox.checked ? 'HTML + CSVをダウンロードしました' : 'HTMLをダウンロードしました';
      if (msg.details) {
        addLog(`解析詳細: 名前=${msg.details.name}, 評価=${msg.details.rating}, いつ頃=${msg.details.date}, 本文=${msg.details.comment}`, 'info');
      }
      setCompletedState(`✅ 完了 — ${csvMsg}`, 'completed');
      addLog(`処理が完了しました。`, 'success');
      progressFill.style.width = '100%';
    }
    if (msg.type === 'stopped') setCompletedState('⏹ 停止しました', 'stopped');
    if (msg.type === 'error') {
      setCompletedState(`❌ エラー: ${msg.message}`, 'error');
      addLog(msg.message, 'error');
    }
  });

  /**
   * コンテンツスクリプトを実行し、結果を返す
   */
  async function executeCommand(tabId, action, config = null) {
    try {
      const checkResult = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => !!window.__reviewExtractor
      });
      const isLoaded = checkResult && checkResult[0] && checkResult[0].result;

      if (!isLoaded) {
        await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
        await new Promise(r => setTimeout(r, 200));
      }

      const results = await chrome.scripting.executeScript({
        target: { tabId },
        args: [action, config],
        func: async (act, cfg) => {
          if (!window.__reviewExtractor) return { error: 'Extractor not found' };
          if (act === 'start') return window.__reviewExtractor.start(cfg);
          if (act === 'stop') return window.__reviewExtractor.stop();
          if (act === 'getPreview') return await window.__reviewExtractor.getPreview(cfg);
        }
      });
      return results && results[0] && results[0].result;
    } catch (err) {
      throw new Error(`実行失敗: ${err.message}`);
    }
  }

  // Preview Logic
  getPreviewBtn.addEventListener('click', async () => {
    const parentSelector = parentSelectorInput.value.trim();
    if (!parentSelector) {
      addLog('まず親要素のセレクタを入力してください。', 'error');
      return;
    }

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) throw new Error('タブが見つかりません');

      addLog('プレビューを取得中...', 'info');
      const result = await executeCommand(tab.id, 'getPreview', {
        parentSelector,
        reviewItemSelector: reviewItemSelectorInput.value.trim()
      });

      if (result.error) throw new Error(result.error);

      // Render preview
      previewContainer.innerHTML = result.html;
      previewSection.classList.remove('hidden');
      mappingSection.classList.remove('hidden');
      addLog('プレビューを表示しました。項目をクリックして割り当ててください。', 'success');
      
      // 自動スクロールして見やすくする
      previewSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      addLog(err.message, 'error');
    }
  });

  closePreviewBtn.addEventListener('click', () => {
    previewSection.classList.add('hidden');
    currentPickingField = null;
    previewContainer.classList.remove('picking-mode');
    document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('active'));
  });

  // Modal logic
  const showModal = (path, snippet) => {
    pendingMapping = { path, snippet };
    modalSnippet.textContent = snippet;
    
    // 現在選択中のフィールドをデフォルトに設定
    if (currentPickingField) {
        modalField.value = currentPickingField;
    }
    
    // デフォルトの抽出方式を推定
    if (modalField.value === 'rating' || snippet.includes('aria-label=')) {
        modalMode.value = 'aria';
    } else {
        modalMode.value = 'text';
    }
    
    modalAttrField.classList.toggle('hidden', modalMode.value !== 'attr');
    mappingModal.classList.remove('hidden');
  };

  const closeModal = () => {
    mappingModal.classList.add('hidden');
    pendingMapping = null;
  };

  modalMode.addEventListener('change', () => {
    modalAttrField.classList.toggle('hidden', modalMode.value !== 'attr');
  });

  modalCancelBtn.addEventListener('click', closeModal);

  modalSaveBtn.addEventListener('click', () => {
    const field = modalField.value;
    const mode = modalMode.value;
    const attr = modalAttrName.value.trim();

    mappings[field] = {
      path: pendingMapping.path,
      mode: mode,
      attr: mode === 'attr' ? attr : ''
    };

    updateMappingUI();
    saveSettings();
    addLog(`「${field}」に割り当てました: ${pendingMapping.path}`, 'success');
    closeModal();
    
    // 選択モードを解除
    currentPickingField = null;
    document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('active'));
    previewContainer.classList.remove('picking-mode');
  });

  // Pick Logic
  document.querySelectorAll('.pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.field;
      if (currentPickingField === field) {
        currentPickingField = null;
        btn.classList.remove('active');
        previewContainer.classList.remove('picking-mode');
        addLog('選択モードを解除しました', 'info');
      } else {
        document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('active'));
        currentPickingField = field;
        btn.classList.add('active');
        previewContainer.classList.add('picking-mode');
        const fieldLabel = btn.parentElement.querySelector('.mapping-label').textContent;
        addLog(`プレビュー内で「${fieldLabel}」に該当する要素をクリックしてください`, 'info');
      }
    });
  });

  previewContainer.addEventListener('click', async (e) => {
    if (!currentPickingField) return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.target;
    if (target === previewContainer) return;

    // Relative path calculation
    const calculateRelative = (root, el) => {
      const parts = [];
      let node = el;
      while (node && node !== root) {
        const parent = node.parentElement;
        if (!parent) break;
        const index = Array.prototype.indexOf.call(parent.children, node) + 1;
        const tag = node.tagName.toLowerCase();
        parts.unshift(`${tag}:nth-child(${index})`);
        node = parent;
      }
      return parts.join(' > ');
    };

    const path = calculateRelative(previewContainer.firstElementChild, target);
    const snippet = target.outerHTML.slice(0, 150) + (target.outerHTML.length > 150 ? '...' : '');
    
    showModal(path, snippet);
  });

  // Start Extraction
  startBtn.addEventListener('click', async () => {
    const parentSelector = parentSelectorInput.value.trim();
    if (!parentSelector) {
      addLog('親要素を入力してください', 'error');
      return;
    }

    saveSettings();
    setRunningState(true);
    addLog(`開始準備中...`, 'info');

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await executeCommand(tab.id, 'start', {
        parentSelector,
        moreButtonSelector: moreButtonSelectorInput.value.trim(),
        reviewItemSelector: reviewItemSelectorInput.value.trim(),
        scrollInterval: parseInt(scrollIntervalInput.value) || 800,
        maxScrolls: parseInt(maxScrollsInput.value) || 500,
        enableCsv: enableCsvCheckbox.checked,
        mappings: mappings
      });
      addLog('抽出を開始しました', 'success');
    } catch (err) {
      setCompletedState(`❌ エラー: ${err.message}`, 'error');
      addLog(err.message, 'error');
    }
  });

  stopBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await executeCommand(tab.id, 'stop');
    } catch (err) {
      addLog(err.message, 'error');
    }
  });
});

