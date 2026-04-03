/**
 * Tabelog Review Extractor Engine
 *
 * 食べログの口コミ取得に特化したエンジン。
 * ページネーション巡回、固定セレクタによる解析、訪問回数の結合をサポート。
 */

(() => {
  if (window.__reviewEngineLoaded) return;
  window.__reviewEngineLoaded = 'tabelog';

  // API
  window.__reviewExtractor = {
    start: (config, isResume = false) => startTabelogExtraction(config, isResume),
    stop: () => { shouldStop = true; sendLog('停止しました', 'warn'); },
    getPreview: (config) => getPreviewData(config)
  };

  let isRunning = false;
  let shouldStop = false;
  let totalScrolls = 0; // 食べログでは巡回ページ数として使用
  let accumulatedReviews = [];

  const tabelogSelectors = {
    parent: '.rstdtl-rvwlst',
    item: '.rvw-item',
    more: '.rvw-showall-trigger, .js-show-review-item',
    next: '.c-pagination__arrow--next',
    name: '.rvw-item__rvwr-name',
    rating: '.rvw-item__ratings--val, .c-rating-v3__val',
    date: '.rvw-item__date, .rvw-pickup__date',
    visitCount: '.rvw-item__count-num, .rvw-pickup__count-num',
    comment: '.rvw-item__rvw-comment'
  };

  function sendLog(message, level = 'info') {
    chrome.runtime.sendMessage({ type: 'log', message, level });
  }

  function sendProgress() {
    chrome.runtime.sendMessage({ type: 'progress', scrolls: totalScrolls, clicks: accumulatedReviews.length });
  }

  function wait(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  /**
   * プレビュー用 (食べログ)
   */
  async function getPreviewData(config) {
    const parentEl = document.querySelector(tabelogSelectors.parent);
    if (!parentEl) return { error: '親要素が見つかりません' };
    const item = parentEl.querySelector(tabelogSelectors.item);
    if (!item) return { error: '口コミ枠が見つかりません' };
    return { html: item.innerHTML, tagName: item.tagName.toLowerCase(), className: item.className };
  }

  /**
   * CSV形式に変換してダウンロード (食べログ)
   */
  function downloadCSV(reviews) {
    const headers = ['No', '名前', '評価', 'いつ頃', 'コメント'];
    const escape = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    const rows = [headers.join(','), ...reviews.map((r, i) => [i + 1, r.name, r.rating, r.date, r.comment].map(escape).join(','))];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tabelog_reviews_${new Date().getTime()}.csv`;
    a.click();
  }

  /**
   * 実行 (食べログ)
   */
  async function startTabelogExtraction(config, isResume = false) {
    if (isRunning && !isResume) return;
    isRunning = true;
    shouldStop = false;

    if (isResume) {
        const state = await chrome.storage.local.get('tabelogState');
        if (state.tabelogState) {
            accumulatedReviews = state.tabelogState.accumulatedReviews || [];
            totalScrolls = state.tabelogState.totalScrolls || 0;
            sendLog(`食べログ解析を再開します (${accumulatedReviews.length}件保持中)`, 'info');
        }
    } else {
        accumulatedReviews = [];
        totalScrolls = 0;
        await chrome.storage.local.remove('tabelogState');
    }

    const maxPages = config.maxScrolls || 10;
    const scrollInterval = config.scrollInterval || 1200;

    try {
      const parentEl = document.querySelector(tabelogSelectors.parent);
      if (!parentEl) {
        await wait(2000);
        const retry = document.querySelector(tabelogSelectors.parent);
        if (!retry) throw new Error('親要素が見つかりません');
      }

      const currentParent = document.querySelector(tabelogSelectors.parent);

      // もっと見る（展開）処理
      const mores = currentParent.querySelectorAll(tabelogSelectors.more);
      mores.forEach(m => m.click());
      // 展開に時間がかかる場合があるため、少し長めに待機
      await wait(1000); 

      // 解析
      // 親のコンテナ指定をあえて緩める（PickUp等が外出しの場合でも拾えるように）
      const allItems = document.querySelectorAll(tabelogSelectors.item);
      const pageReviews = Array.from(allItems).map(el => {
          const res = { name: '', rating: '', date: '', comment: '' };
          res.name = (el.querySelector(tabelogSelectors.name)?.textContent || '').trim();
          // 評価の抽出 (指定セレクタを優先し、取れなければ枠内の全テキストから3.0-5.0の数値をスキャン)
          let rating = (el.querySelector(tabelogSelectors.rating)?.textContent || '').trim();
          if (!rating) {
              const text = el.textContent || '';
              const match = text.match(/[345]\.[0-9]/);
              if (match) rating = match[0];
          }
          res.rating = rating;
          
          // 日付の抽出（指定セレクタを優先し、取れなければ枠内からスキャン）
          const dateEl = el.querySelector(tabelogSelectors.date);
          if (dateEl) {
              const clone = dateEl.cloneNode(true);
              const countSub = clone.querySelector(tabelogSelectors.visitCount);
              if (countSub) {
                  countSub.insertAdjacentText('beforebegin', ' | ');
              }
              // innerTextは未描画要素に対して空を返す場合があるため、textContentを使用
              res.date = clone.textContent.trim();
          } else {
              const text = el.textContent || '';
              const dateMatch = text.match(/[0-9]{4}\/[0-9]{2}訪問[^ ]*/);
              if (dateMatch) res.date = dateMatch[0].replace('訪問', '訪問 | ');
          }

          res.comment = (el.querySelector(tabelogSelectors.comment)?.textContent || '').trim();
          
          if (res.name || res.comment) return res;
          return null;
      }).filter(r => r !== null);

      accumulatedReviews = accumulatedReviews.concat(pageReviews);
      totalScrolls++;
      sendProgress();
      sendLog(`第${totalScrolls}ページ解析完了: +${pageReviews.length}件`, 'info');

      // 次ページ遷移
      const nextBtn = document.querySelector(tabelogSelectors.next);
      if (nextBtn && totalScrolls < maxPages && !shouldStop) {
          sendLog('次のページへ移動します...', 'info');
          await chrome.storage.local.set({
              tabelogState: { accumulatedReviews, totalScrolls, config }
          });
          nextBtn.click();
          return;
      }

      // 終了
      sendLog(`全ての取得が完了しました (合計: ${accumulatedReviews.length}件)`, 'success');
      if (config.enableCsv) downloadCSV(accumulatedReviews);

      chrome.runtime.sendMessage({ type: 'completed', reviewsParsed: accumulatedReviews.length });
      await chrome.storage.local.remove('tabelogState');

    } catch (e) {
      sendLog(e.message, 'error');
    } finally {
      isRunning = false;
    }
  }

  // 自動再開
  (async () => {
      const state = await chrome.storage.local.get('tabelogState');
      if (state.tabelogState) {
          await wait(1500);
          startTabelogExtraction(state.tabelogState.config, true);
      }
  })();
})();
