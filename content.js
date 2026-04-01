/**
 * Google Review HTML Extractor - Content Script
 * 
 * 口コミの親要素内を自動スクロールし、「もっと見る」ボタンを自動クリックし、
 * 処理完了後にHTMLをダウンロードする。
 */

(() => {
  let isRunning = false;
  let shouldStop = false;
  let totalScrolls = 0;
  let totalClicks = 0;

  // ログをpopupに送信
  function sendLog(message, level = 'info') {
    try {
      chrome.runtime.sendMessage({ type: 'log', message, level });
    } catch (e) {
      // popup が閉じている場合は無視
    }
  }

  // 進捗をpopupに送信
  function sendProgress() {
    try {
      chrome.runtime.sendMessage({
        type: 'progress',
        scrolls: totalScrolls,
        clicks: totalClicks,
      });
    } catch (e) {
      // popup が閉じている場合は無視
    }
  }

  // 完了を通知
  function sendCompleted() {
    try {
      chrome.runtime.sendMessage({ type: 'completed' });
    } catch (e) {}
  }

  // 停止を通知
  function sendStopped() {
    try {
      chrome.runtime.sendMessage({ type: 'stopped' });
    } catch (e) {}
  }

  // エラーを通知
  function sendError(message) {
    try {
      chrome.runtime.sendMessage({ type: 'error', message });
    } catch (e) {}
  }

  // 待機
  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 「もっと見る」ボタンを検出してクリックする
   * @param {Element} parentEl - 親要素
   * @param {string} customSelector - カスタムセレクタ（空ならテキスト検索）
   * @returns {number} クリックした数
   */
  function clickMoreButtons(parentEl, customSelector) {
    let clicked = 0;

    if (customSelector) {
      // カスタムセレクタが指定されている場合
      const buttons = parentEl.querySelectorAll(customSelector);
      buttons.forEach((btn) => {
        if (btn.offsetParent !== null) {
          btn.click();
          clicked++;
        }
      });
    } else {
      // テキスト内容で検索（もっと見る / More / 続きを読む）
      const moreTexts = ['もっと見る', 'More', '続きを読む', 'See more', 'もっと読む'];
      
      // button, a, span, div[role="button"] などクリック可能な要素を検索
      const clickableSelectors = 'button, a, [role="button"], [tabindex], .review-more-link, [jsaction]';
      const clickables = parentEl.querySelectorAll(clickableSelectors);
      
      clickables.forEach((el) => {
        const text = el.textContent.trim();
        const ariaLabel = el.getAttribute('aria-label') || '';
        
        const isMoreButton = moreTexts.some(
          (mt) => text === mt || ariaLabel.includes(mt)
        );

        if (isMoreButton && el.offsetParent !== null) {
          el.click();
          clicked++;
        }
      });
    }

    return clicked;
  }

  /**
   * HTMLファイルをダウンロードする
   * @param {string} html - HTMLコンテンツ
   */
  function downloadHTML(html) {
    // ページタイトルからファイル名を生成
    const pageTitle = document.title.replace(/[^\w\s\u3000-\u9FFF\uF900-\uFAFF]/g, '').trim();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `reviews_${pageTitle.slice(0, 50)}_${timestamp}.html`;

    // 完全なHTMLドキュメントとして構成
    const fullHTML = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reviews - ${pageTitle}</title>
  <style>
    body { font-family: sans-serif; padding: 20px; background: #f5f5f5; }
    .review-container { max-width: 900px; margin: 0 auto; }
    .meta { color: #666; font-size: 12px; margin-bottom: 20px; padding: 10px; background: #e8e8e8; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="review-container">
    <div class="meta">
      <p>取得元: ${document.location.href}</p>
      <p>取得日時: ${new Date().toLocaleString('ja-JP')}</p>
    </div>
    ${html}
  </div>
</body>
</html>`;

    const blob = new Blob([fullHTML], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    sendLog(`ダウンロード: ${filename}`, 'success');
  }

  /**
   * メイン処理：自動スクロール + もっと見るクリック
   */
  async function startExtraction(config) {
    if (isRunning) {
      sendError('既に実行中です。');
      return;
    }

    isRunning = true;
    shouldStop = false;
    totalScrolls = 0;
    totalClicks = 0;

    const {
      parentSelector,
      moreButtonSelector,
      scrollInterval,
      maxScrolls,
    } = config;

    sendLog(`親要素を検索中: "${parentSelector}"`, 'info');

    // 親要素を検出
    const parentEl = document.querySelector(parentSelector);
    if (!parentEl) {
      sendError(`親要素が見つかりません: "${parentSelector}"\nセレクタを確認してください。`);
      isRunning = false;
      return;
    }

    sendLog(`親要素を検出しました (${parentEl.tagName}.${parentEl.className.split(' ')[0] || ''})`, 'success');

    // スクロール対象の要素を決定
    // 親要素自体がスクロール可能か確認、そうでなければ内部のスクロール可能な要素を探す
    let scrollTarget = parentEl;
    
    if (parentEl.scrollHeight <= parentEl.clientHeight) {
      // 親要素がスクロール不可の場合、スクロール可能な祖先を探す
      let el = parentEl;
      while (el && el !== document.documentElement) {
        if (el.scrollHeight > el.clientHeight) {
          const style = window.getComputedStyle(el);
          const overflow = style.overflow + style.overflowY;
          if (overflow.includes('auto') || overflow.includes('scroll')) {
            scrollTarget = el;
            break;
          }
        }
        el = el.parentElement;
      }

      // それでも見つからなければ、親要素内のスクロール可能な子要素を探す
      if (scrollTarget === parentEl) {
        const children = parentEl.querySelectorAll('*');
        for (const child of children) {
          if (child.scrollHeight > child.clientHeight + 10) {
            const style = window.getComputedStyle(child);
            const overflow = style.overflow + style.overflowY;
            if (overflow.includes('auto') || overflow.includes('scroll')) {
              scrollTarget = child;
              break;
            }
          }
        }
      }
    }

    sendLog(`スクロール対象: ${scrollTarget === parentEl ? '親要素' : scrollTarget.tagName + '.' + (scrollTarget.className.split(' ')[0] || '')}`, 'info');

    let noChangeCount = 0;
    const NO_CHANGE_THRESHOLD = 5; // 5回連続で高さが変わらなければ完了

    while (totalScrolls < maxScrolls && !shouldStop) {
      const previousHeight = scrollTarget.scrollHeight;
      const previousScrollTop = scrollTarget.scrollTop;

      // スクロール実行
      scrollTarget.scrollTop = scrollTarget.scrollHeight;
      totalScrolls++;

      // 少し待つ
      await wait(scrollInterval);

      // 「もっと見る」ボタンをクリック
      const clicks = clickMoreButtons(parentEl, moreButtonSelector);
      if (clicks > 0) {
        totalClicks += clicks;
        sendLog(`「もっと見る」を ${clicks} 件クリック`, 'info');
        // クリック後に読み込み待機
        await wait(scrollInterval);
      }

      // 進捗送信
      sendProgress();

      // 完了判定
      const currentHeight = scrollTarget.scrollHeight;
      const currentScrollTop = scrollTarget.scrollTop;

      if (currentHeight === previousHeight && currentScrollTop === previousScrollTop) {
        noChangeCount++;
        if (noChangeCount >= NO_CHANGE_THRESHOLD) {
          sendLog(`${NO_CHANGE_THRESHOLD}回連続で変化なし → 完了と判定`, 'info');
          break;
        }
      } else {
        noChangeCount = 0;
      }

      // ログ (10回ごと)
      if (totalScrolls % 10 === 0) {
        sendLog(`スクロール ${totalScrolls}回 / クリック ${totalClicks}回`, 'info');
      }
    }

    if (shouldStop) {
      sendLog('ユーザーにより停止されました。', 'warn');
      sendStopped();
      isRunning = false;
      return;
    }

    if (totalScrolls >= maxScrolls) {
      sendLog(`最大スクロール回数 (${maxScrolls}) に到達`, 'warn');
    }

    // 最終的にもう一度「もっと見る」をクリック
    const finalClicks = clickMoreButtons(parentEl, moreButtonSelector);
    if (finalClicks > 0) {
      totalClicks += finalClicks;
      sendLog(`最終クリック: ${finalClicks} 件`, 'info');
      await wait(1000);
    }

    sendProgress();

    // HTML取得・ダウンロード
    sendLog('HTMLを取得中...', 'info');
    const html = parentEl.innerHTML;
    sendLog(`HTML取得完了: ${(html.length / 1024).toFixed(1)} KB`, 'success');

    downloadHTML(html);
    sendCompleted();
    isRunning = false;
  }

  // メッセージ受信
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'start') {
      startExtraction({
        parentSelector: msg.parentSelector,
        moreButtonSelector: msg.moreButtonSelector,
        scrollInterval: msg.scrollInterval,
        maxScrolls: msg.maxScrolls,
      });
      sendResponse({ status: 'started' });
    }

    if (msg.action === 'stop') {
      shouldStop = true;
      sendLog('停止リクエストを受信...', 'warn');
      sendResponse({ status: 'stopping' });
    }

    return true; // 非同期レスポンス対応
  });
})();
