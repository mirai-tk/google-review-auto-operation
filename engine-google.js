/**
 * Google Review Extractor Engine
 * 
 * Googleマップ/検索の口コミ取得に特化したエンジン。
 * 無限スクロール、「もっと見る」クリック、動的セレクタによるパースをサポート。
 */

(() => {
  if (window.__reviewEngineLoaded) return;
  window.__reviewEngineLoaded = 'google';

  // API
  window.__reviewExtractor = {
    start: (config) => startGoogleExtraction(config),
    stop: () => { shouldStop = true; sendLog('停止しました', 'warn'); },
    getPreview: (config) => getPreviewData(config)
  };

  let isRunning = false;
  let shouldStop = false;
  let totalScrolls = 0;
  let totalClicks = 0;

  function sendLog(message, level = 'info') {
    chrome.runtime.sendMessage({ type: 'log', message, level });
  }

  function sendProgress() {
    chrome.runtime.sendMessage({ type: 'progress', scrolls: totalScrolls, clicks: totalClicks });
  }

  function wait(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  /**
   * 親要素内の「もっと見る」ボタンをクリック (Google用)
   */
  function clickGoogleMoreButtons(parentEl) {
    let clicked = 0;
    const moreTexts = ['もっと見る', 'More', '続きを読む', 'See more', 'もっと読む'];
    const clickables = parentEl.querySelectorAll('button, a, [role="button"], .review-more-link');
    clickables.forEach(el => {
      const text = el.textContent.trim();
      const ariaLabel = el.getAttribute('aria-label') || '';
      if (moreTexts.some(mt => text === mt || ariaLabel.includes(mt)) && el.offsetParent !== null) {
        el.click();
        clicked++;
      }
    });
    return clicked;
  }

  /**
   * プレビュー用 (Google)
   */
  async function getPreviewData(config) {
    const { parentSelector, reviewItemSelector } = config;
    const parentEl = document.querySelector(parentSelector);
    if (!parentEl) return { error: '親要素が見つかりません' };
    const item = parentEl.querySelector(reviewItemSelector || '.jftiEf');
    if (!item) return { error: '口コミ枠が見つかりません' };
    return { html: item.innerHTML, tagName: item.tagName.toLowerCase(), className: item.className };
  }

  /**
   * CSV保存 (Google)
   */
  function downloadCSV(reviews) {
    const headers = ['No', '名前', '評価', 'いつ頃', 'コメント'];
    const escape = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    const rows = [headers.join(','), ...reviews.map((r, i) => [i + 1, r.name, r.rating, r.date, r.comment].map(escape).join(','))];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `google_reviews_${new Date().getTime()}.csv`;
    a.click();
  }

  /**
   * HTML保存 (Google)
   */
  function downloadHTML(html) {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `google_reviews_${new Date().getTime()}.html`;
    a.click();
  }

  /**
   * 実行 (Google)
   */
  async function startGoogleExtraction(config) {
    if (isRunning) return;
    isRunning = true;
    shouldStop = false;
    totalScrolls = 0;
    totalClicks = 0;

    const { parentSelector, reviewItemSelector, scrollInterval, maxScrolls, enableCsv, enableHtml, mappings } = config;

    try {
      const parentEl = document.querySelector(parentSelector);
      if (!parentEl) throw new Error('親要素が見つかりません');

      // スクロール対象
      let scrollTarget = parentEl;
      if (parentEl.scrollHeight <= parentEl.clientHeight + 10) {
          let el = parentEl;
          while (el && el !== document.documentElement) {
              if (el.scrollHeight > el.clientHeight + 10) {
                  const s = window.getComputedStyle(el);
                  if (s.overflow.includes('auto') || s.overflow.includes('scroll')) { scrollTarget = el; break; }
              }
              el = el.parentElement;
          }
      }

      sendLog('Google口コミの自動スクロールを開始します...', 'info');

      while (totalScrolls < (maxScrolls || 500) && !shouldStop) {
        const prevH = scrollTarget.scrollHeight;
        scrollTarget.scrollTop = scrollTarget.scrollHeight;
        totalScrolls++;
        
        const clicked = clickGoogleMoreButtons(parentEl);
        totalClicks += clicked;
        
        sendProgress();
        await wait(scrollInterval || 800);

        if (scrollTarget.scrollHeight === prevH && clicked === 0) {
            await wait(1500);
            if (scrollTarget.scrollHeight === prevH) break;
        }
      }

      if (shouldStop) return;

      sendLog('データ解析中...', 'info');
      
      if (enableHtml) downloadHTML(parentEl.innerHTML);

      const items = parentEl.querySelectorAll(reviewItemSelector || '.jftiEf');
      const reviews = Array.from(items).map((el, i) => {
          const res = { name: '', rating: '', date: '', comment: '' };
          for (const key in mappings) {
              const m = mappings[key];
              if (m.path) {
                  const target = el.querySelector(m.path);
                  if (target) {
                      if (m.mode === 'text') res[key] = target.textContent.trim();
                      else if (m.mode === 'aria') res[key] = target.getAttribute('aria-label') || '';
                      else if (m.mode === 'attr') res[key] = target.getAttribute(m.attr) || '';
                  }
              }
          }
          return res;
      });

      if (enableCsv) downloadCSV(reviews);
      chrome.runtime.sendMessage({ type: 'completed', reviewsParsed: reviews.length });

    } catch (e) {
      sendLog(e.message, 'error');
    } finally {
      isRunning = false;
    }
  }
})();
