/**
 * Google Review HTML Extractor - Popup Script
 */

document.addEventListener('DOMContentLoaded', () => {
  // DOM elements
  const parentSelectorInput = document.getElementById('parentSelector');
  const moreButtonSelectorInput = document.getElementById('moreButtonSelector');
  const scrollIntervalInput = document.getElementById('scrollInterval');
  const maxScrollsInput = document.getElementById('maxScrolls');
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  const statusSection = document.getElementById('statusSection');
  const statusIndicator = document.getElementById('statusIndicator');
  const statusText = document.getElementById('statusText');
  const scrollCount = document.getElementById('scrollCount');
  const clickCount = document.getElementById('clickCount');
  const elapsedTime = document.getElementById('elapsedTime');
  const progressFill = document.getElementById('progressFill');
  const logSection = document.getElementById('logSection');
  const logArea = document.getElementById('logArea');
  const clearLogBtn = document.getElementById('clearLogBtn');

  let isRunning = false;
  let startTime = null;
  let timerInterval = null;

  // Load saved settings
  chrome.storage.local.get(
    ['parentSelector', 'moreButtonSelector', 'scrollInterval', 'maxScrolls'],
    (data) => {
      if (data.parentSelector) parentSelectorInput.value = data.parentSelector;
      if (data.moreButtonSelector) moreButtonSelectorInput.value = data.moreButtonSelector;
      if (data.scrollInterval) scrollIntervalInput.value = data.scrollInterval;
      if (data.maxScrolls) maxScrollsInput.value = data.maxScrolls;
    }
  );

  // Save settings on change
  const saveSettings = () => {
    chrome.storage.local.set({
      parentSelector: parentSelectorInput.value,
      moreButtonSelector: moreButtonSelectorInput.value,
      scrollInterval: parseInt(scrollIntervalInput.value),
      maxScrolls: parseInt(maxScrollsInput.value),
    });
  };

  parentSelectorInput.addEventListener('change', saveSettings);
  moreButtonSelectorInput.addEventListener('change', saveSettings);
  scrollIntervalInput.addEventListener('change', saveSettings);
  maxScrollsInput.addEventListener('change', saveSettings);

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

    if (msg.type === 'log') {
      addLog(msg.message, msg.level || 'info');
    }

    if (msg.type === 'completed') {
      setCompletedState('✅ 完了 — HTMLをダウンロードしました', 'completed');
      addLog('処理が完了しました。HTMLファイルをダウンロードしました。', 'success');
      progressFill.style.width = '100%';
    }

    if (msg.type === 'stopped') {
      setCompletedState('⏹ 停止しました', 'stopped');
      addLog('ユーザーにより停止されました。', 'warn');
    }

    if (msg.type === 'error') {
      setCompletedState(`❌ エラー: ${msg.message}`, 'error');
      addLog(msg.message, 'error');
    }
  });

  // Start button
  startBtn.addEventListener('click', async () => {
    const parentSelector = parentSelectorInput.value.trim();
    if (!parentSelector) {
      addLog('親要素のCSSセレクタを入力してください。', 'error');
      parentSelectorInput.focus();
      return;
    }

    saveSettings();

    // Reset UI
    scrollCount.textContent = '0';
    clickCount.textContent = '0';
    elapsedTime.textContent = '0s';
    progressFill.style.width = '0%';

    setRunningState(true);
    addLog(`開始: セレクタ "${parentSelector}"`, 'info');

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      // Send message to content script
      chrome.tabs.sendMessage(tab.id, {
        action: 'start',
        parentSelector: parentSelector,
        moreButtonSelector: moreButtonSelectorInput.value.trim(),
        scrollInterval: parseInt(scrollIntervalInput.value) || 800,
        maxScrolls: parseInt(maxScrollsInput.value) || 500,
      });
    } catch (err) {
      setCompletedState(`❌ エラー: ${err.message}`, 'error');
      addLog(`タブへの接続に失敗: ${err.message}`, 'error');
    }
  });

  // Stop button
  stopBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      chrome.tabs.sendMessage(tab.id, { action: 'stop' });
    } catch (err) {
      addLog(`停止メッセージ送信に失敗: ${err.message}`, 'error');
    }
  });
});
