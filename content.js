/**
 * Review Sync Core Engine - Content Script
 * 
 * サービスに依存しない共通のスクレイピングエンジン。
 * 無限スクロール型とページ遷移型の両方に対応しています。
 */

(() => {
  // 重複実行防止
  if (window.__reviewSyncCoreLoaded) return;
  window.__reviewSyncCoreLoaded = true;

  // 公開API
  window.__reviewExtractor = {
    start: (config) => startExtraction(config),
    stop: () => stopExtraction(),
    getPreview: (config) => getPreviewData(config)
  };

  let isRunning = false;
  let shouldStop = false;
  let totalScrolls = 0;
  let totalClicks = 0;
  let accumulatedReviews = [];

  // ログ送信
  function sendLog(message, level = 'info') {
    try {
      chrome.runtime.sendMessage({ type: 'log', message, level });
    } catch (e) {}
  }

  // 進捗送信
  function sendProgress(scrolls = totalScrolls, clicks = totalClicks) {
    try {
      chrome.runtime.sendMessage({
        type: 'progress',
        scrolls,
        clicks,
      });
    } catch (e) {}
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 「もっと見る」ボタンをクリック (汎用)
   */
  function clickMoreButtons(parentEl, customSelector) {
    let clicked = 0;
    const selectors = customSelector 
      ? customSelector 
      : 'button, a, [role="button"], .review-more-link, .rvw-showall-trigger, .js-show-review-item';
    
    const moreTexts = ['もっと見る', 'More', '続きを読む', 'See more', 'もっと読む'];
    const clickables = parentEl.querySelectorAll(selectors);

    clickables.forEach((el) => {
      if (el.offsetParent === null) return; // 非表示は無視
      
      let shouldClick = !!customSelector; // カスタムセレクタがあれば無条件にクリック対象
      if (!shouldClick) {
        const text = el.textContent.trim();
        const ariaLabel = el.getAttribute('aria-label') || '';
        shouldClick = moreTexts.some(mt => text === mt || ariaLabel.includes(mt));
      }

      if (shouldClick) {
        el.click();
        clicked++;
      }
    });
    return clicked;
  }

  /**
   * プレビュー用データの取得
   */
  async function getPreviewData(config) {
    try {
      const { parentSelector, reviewItemSelector } = config;
      const parentEl = document.querySelector(parentSelector);
      if (!parentEl) return { error: '親要素が見つかりませんでした' };

      const reviewEls = window.__serviceExtractor 
        ? window.__serviceExtractor.findElements(parentEl, reviewItemSelector)
        : parentEl.querySelectorAll(reviewItemSelector);

      if (!reviewEls || reviewEls.length === 0) return { error: '口コミ枠が見つかりませんでした' };

      const firstEl = reviewEls[0];
      return {
        html: firstEl.innerHTML,
        tagName: firstEl.tagName.toLowerCase(),
        className: firstEl.className
      };
    } catch (e) {
      return { error: e.message };
    }
  }

  /**
   * CSV作成と保存
   */
  function downloadCSV(reviews) {
    if (reviews.length === 0) return;
    const headers = ['No', '名前', '評価', 'いつ頃', 'コメント'];
    const BOM = '\uFEFF';
    
    const escapeCSV = (str) => {
      if (!str) return '';
      const s = String(str).replace(/"/g, '""');
      return s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r') ? `"${s}"` : s;
    };

    const csvRows = [headers.join(','), ...reviews.map((r, i) => [i + 1, r.name, r.rating, r.date, r.comment].map(escapeCSV).join(','))];
    const csvContent = BOM + csvRows.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reviews_export_${new Date().getTime()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    sendLog(`CSV保存完了: ${reviews.length} 件`, 'success');
  }

  async function stopExtraction() {
    shouldStop = true;
    isRunning = false;
    await chrome.storage.local.remove('extractionState');
    sendLog('停止しました', 'warn');
  }

  /**
   * メイン処理 (start)
   */
  async function startExtraction(config, isResume = false) {
    if (isRunning && !isResume) return;
    isRunning = true;
    shouldStop = false;

    // 再開モードの場合はストレージから累積データを読み込む
    if (isResume) {
        const state = await chrome.storage.local.get('extractionState');
        if (state.extractionState) {
            accumulatedReviews = state.extractionState.accumulatedReviews || [];
            totalScrolls = state.extractionState.totalScrolls || 0;
            totalClicks = state.extractionState.totalClicks || 0;
            sendLog(`ページ遷移後の解析を再開します (${accumulatedReviews.length} 件保持中)`, 'info');
        }
    } else {
        accumulatedReviews = [];
        totalScrolls = 0;
        totalClicks = 0;
        await chrome.storage.local.remove('extractionState');
    }

    const { parentSelector, moreButtonSelector, reviewItemSelector, scrollInterval, maxScrolls, enableCsv, mappings } = config;
    const nextPageSelector = window.__serviceExtractor?.defaults?.nextPageSelector;

    try {
      const parentEl = document.querySelector(parentSelector);
      if (!parentEl) {
        // 遷移直後で見つからない可能性を考慮して少し待つ
        await wait(2000);
        const retryParent = document.querySelector(parentSelector);
        if (!retryParent) {
            throw new Error('親要素が見つかりませんでした。');
        }
      }

      const currentParent = document.querySelector(parentSelector);
      
      // 1. 現在のページを処理 (スクロール/展開)
      sendLog('現在のページを処理中...', 'info');
      let pageScrolls = 0;
      
      // 無限スクロール/アイテム展開ループ
      while (pageScrolls < maxScrolls && !shouldStop) {
        const prevHeight = document.body.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight); // 汎用的にbodyを振る
        
        // 内部にスクロール可能な要素がある場合も考慮
        const style = window.getComputedStyle(currentParent);
        if (style.overflow.includes('auto') || style.overflow.includes('scroll')) {
            currentParent.scrollTop = currentParent.scrollHeight;
        }

        pageScrolls++;
        totalScrolls++;
        
        const clicked = clickMoreButtons(currentParent, moreButtonSelector);
        totalClicks += clicked;

        sendProgress();
        await wait(scrollInterval);

        // 変化なし判定 (無限スクロールがないサイトの場合は1回で抜ける)
        if (!window.__serviceExtractor?.isInfiniteScroll && clicked === 0) {
            // Google以外はここで終わり
            break; 
        }
        
        if (document.body.scrollHeight === prevHeight && clicked === 0) {
            await wait(1000);
            if (document.body.scrollHeight === prevHeight) break;
        }
      }

      if (shouldStop) return;

      // 2. 現在のページの口コミを取得して蓄積
      const reviewElements = window.__serviceExtractor
        ? window.__serviceExtractor.findElements(currentParent, reviewItemSelector)
        : currentParent.querySelectorAll(reviewItemSelector);

      const currentPageReviews = Array.from(reviewElements).map((el, i) => {
        return window.__serviceExtractor.parseElement(el, i, mappings);
      });
      
      accumulatedReviews = accumulatedReviews.concat(currentPageReviews);
      sendLog(`${currentPageReviews.length} 件取得 (累計: ${accumulatedReviews.length} 件)`, 'info');

      // 3. 次のページがあるか確認
      const nextBtn = nextPageSelector ? document.querySelector(nextPageSelector) : null;
      if (nextBtn && !shouldStop) {
        sendLog('次のページへ移動します...', 'info');
        
        // 状態を保存
        await chrome.storage.local.set({
            extractionState: {
                accumulatedReviews,
                totalScrolls,
                totalClicks,
                config,
                service: window.__serviceExtractor.name
            }
        });

        // クリックして遷移
        nextBtn.click();
        
        // 数秒待っても遷移しない場合はURLチェック等のフォールバックが必要な場合もあるが、まずはクリック
        return; 
      }

      // 4. 完了
      sendLog('全ての解析が完了しました。', 'success');
      if (enableCsv) downloadCSV(accumulatedReviews);
      
      chrome.runtime.sendMessage({ 
          type: 'completed', 
          reviewsParsed: accumulatedReviews.length,
          details: { name: '?', rating: '?', date: '?', comment: '?' } // 累積のため簡易化
      });
      
      await chrome.storage.local.remove('extractionState');
      isRunning = false;

    } catch (e) {
      sendLog(e.message, 'error');
      chrome.runtime.sendMessage({ type: 'error', message: e.message });
      isRunning = false;
    }
  }

  // ページロード時に自動再開チェック
  (async () => {
      const state = await chrome.storage.local.get('extractionState');
      if (state.extractionState) {
          // 少し待機してから再開
          await wait(1500);
          // エクストラクターがロードされるのを待つ必要があるため、popup.jsからの再開指示を待つか、
          // ここで既にロードされているか確認して実行。
          if (window.__serviceExtractor) {
              startExtraction(state.extractionState.config, true);
          }
      }
  })();

})();
