/**
 * Ikyu.com Review Extractor Engine
 * 
 * 指示通りの自動スクロール・取得ロジック：
 * 1. 親要素 #AccommodationFusuma main をスクロール
 * 2. 指示：続きをみるボタンを押してスクロールを続ける
 */

(() => {
  if (window.__reviewEngineLoaded === 'ikyu') return;
  window.__reviewEngineLoaded = 'ikyu';

  window.__reviewExtractor = {
    start: (config) => startIkyuExtraction(config),
    stop: () => { shouldStop = true; sendLog('停止しました', 'warn'); },
    getPreview: () => getPreviewData()
  };

  let isRunning = false;
  let shouldStop = false;
  let totalScrolls = 0;
  
  const selectors = {
    parent: '#AccommodationFusuma main',
    item: 'section[itemprop="reviewRating"]',
    moreBtnText: '続きをみる'
  };

  function sendLog(message, level = 'info') {
    chrome.runtime.sendMessage({ type: 'log', message, level });
  }

  function wait(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  async function getPreviewData() {
    const parentEl = document.querySelector(selectors.parent);
    if (!parentEl) return { error: '#AccommodationFusuma main が見つかりません' };
    const item = parentEl.querySelector(selectors.item);
    if (!item) return { error: 'section[itemprop="reviewRating"] が見つかりません' };
    return { html: item.innerHTML, tagName: item.tagName.toLowerCase(), className: item.className };
  }

  function downloadCSV(reviews) {
    const headers = ['No', '名前', '評価', 'いつ頃', 'コメント'];
    const escape = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    const rows = [headers.join(','), ...reviews.map((r, i) => [i + 1, r.name, r.rating, r.date, r.comment].map(escape).join(','))];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ikyu_reviews_${new Date().getTime()}.csv`;
    a.click();
  }

  async function startIkyuExtraction(config) {
    if (isRunning) return;
    isRunning = true;
    shouldStop = false;
    totalScrolls = 0;

    const scrollInterval = config.scrollInterval || 1500;

    try {
      const scrollTarget = document.querySelector(selectors.parent);
      if (!scrollTarget) throw new Error('#AccommodationFusuma main が見つかりません');

      sendLog('一休.comの解析を開始しました...', 'info');

      // 全件巡回ループ
      while (!shouldStop) {
        const prevH = scrollTarget.scrollHeight;
        
        // 1. スクロール（スムーズに動かして視認性を高める）
        scrollTarget.scroll({
            top: scrollTarget.scrollHeight,
            behavior: 'smooth'
        });
        totalScrolls++;
        
        // スクロール完了を少し待つ
        await wait(scrollInterval);
        
        // 2. 指示：一番下までスクロールして「続きをみる」があれば押す
        const buttons = Array.from(document.querySelectorAll('button'));
        const moreBtn = buttons.find(b => b.textContent.includes(selectors.moreBtnText));
        
        if (moreBtn) {
            // ボタンをスクロールして見せる
            moreBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
            await wait(800);
            moreBtn.click();
            sendLog('「続きをみる」をクリックしてスクロールを続行します', 'info');
            await wait(scrollInterval);
        } else {
            // これ以上なければ終了
            await wait(1000); 
            if (scrollTarget.scrollHeight === prevH) break;
        }
        
        chrome.runtime.sendMessage({ type: 'progress', scrolls: totalScrolls, clicks: 0 });
      }

      if (shouldStop) return;

      sendLog('解析中...', 'info');
      const items = document.querySelectorAll(selectors.item);
      const reviews = [];
      
      for (let i = 0; i < items.length; i++) {
        if (shouldStop) break;
        // 非同期の parseElement を呼び出す
        const data = await window.__serviceExtractor.parseElement(items[i], i);
        reviews.push(data);
        if (i % 5 === 0) {
            chrome.runtime.sendMessage({ type: 'progress', scrolls: totalScrolls, clicks: reviews.length });
        }
      }

      if (config.enableCsv) downloadCSV(reviews);
      chrome.runtime.sendMessage({ type: 'completed', reviewsParsed: reviews.length });

    } catch (err) {
      sendLog(err.message, 'error');
    } finally {
      isRunning = false;
    }
  }
})();
