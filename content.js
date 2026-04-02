/**
 * Google Review HTML Extractor - Content Script
 * 
 * 口コミの親要素内を自動スクロールし、「もっと見る」ボタンを自動クリックし、
 * 処理完了後にHTMLをダウンロードする。
 */

(() => {
  // 重複実行防止
  if (window.__reviewExtractorLoaded) return;
  window.__reviewExtractorLoaded = true;

  // 公開API
  window.__reviewExtractor = {
    start: (config) => startExtraction(config),
    stop: () => { shouldStop = true; sendLog('停止中...', 'warn'); },
    getPreview: (config) => getPreviewData(config)
  };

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
   * @returns {string} filename base
   */
  function downloadHTML(html) {
    // ページタイトルからファイル名を生成
    const pageTitle = document.title.replace(/[^\w\s\u3000-\u9FFF\uF900-\uFAFF]/g, '').trim();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filenameBase = `reviews_${pageTitle.slice(0, 50)}_${timestamp}`;
    const filename = `${filenameBase}.html`;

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

    sendLog(`HTMLダウンロード: ${filename}`, 'success');
    return filenameBase;
  }

  /**
   * rootからtargetまでの相対的なnth-childパスを計算する (webappのリファレンスを参考)
   */
  function calculateRelativePath(root, target) {
    if (!root || !target || root === target || !root.contains(target)) return '';
    const parts = [];
    let node = target;
    while (node && node !== root) {
      const parent = node.parentElement;
      if (!parent) break;
      const index = Array.prototype.indexOf.call(parent.children, node) + 1;
      const tag = node.tagName.toLowerCase();
      parts.unshift(`${tag}:nth-child(${index})`);
      node = parent;
    }
    return parts.join(' > ');
  }

  /**
   * プレビュー用のデータを取得する
   */
  async function getPreviewData(config) {
    try {
      const { parentSelector, reviewItemSelector } = config;
      const parentEl = document.querySelector(parentSelector);
      if (!parentEl) return { error: '親要素が見つかりませんでした' };

      const reviewEls = findReviewElements(parentEl, reviewItemSelector);
      if (reviewEls.length === 0) return { error: '口コミ枠が見つかりませんでした' };

      const firstEl = reviewEls[0];
      // HTMLを整形して送る（ベースURLの問題を避けるため絶対パス化などは簡易的に）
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
   * 口コミ要素を自動検出する
   * @param {Element} parentEl - 親要素
   * @param {string} customSelector - カスタムセレクタ
   * @returns {NodeList|Array} 口コミ要素のリスト
   */
  function findReviewElements(parentEl, customSelector) {
    if (customSelector) {
      const elements = parentEl.querySelectorAll(customSelector);
      if (elements.length > 0) {
        sendLog(`カスタムセレクタで ${elements.length} 件の口コミ要素を検出`, 'success');
        return elements;
      }
      sendLog(`カスタムセレクタ "${customSelector}" で要素が見つかりません。自動検出に切り替え。`, 'warn');
    }

    // 1. Google Mapsの現在の一般的なクラス名 .jftiEf
    let elements = parentEl.querySelectorAll('.jftiEf');
    if (elements.length > 0) {
      sendLog(`クラス名 .jftiEf で ${elements.length} 件検出`, 'info');
      return elements;
    }

    // 2. data-review-id 属性
    elements = parentEl.querySelectorAll('[data-review-id]');
    if (elements.length > 0) {
      sendLog(`data-review-idで ${elements.length} 件検出`, 'info');
      return elements;
    }

    // 3. role="listitem" (リスト形式の場合)
    elements = parentEl.querySelectorAll('[role="listitem"]');
    if (elements.length > 3) {
      sendLog(`role="listitem" で ${elements.length} 件検出`, 'info');
      return elements;
    }

    // 4. 星評価要素から推定
    const starEls = parentEl.querySelectorAll('[aria-label*="星"], [aria-label*="star"]');
    if (starEls.length > 0) {
      const reviewBlocks = new Set();
      starEls.forEach((starEl) => {
        // 星評価が含まれる、一定以上の大きさの親要素を探す
        let candidate = starEl;
        for (let i = 0; i < 6; i++) {
          if (candidate.parentElement && candidate.parentElement !== parentEl) {
            candidate = candidate.parentElement;
            // 口コミボックスらしき特徴（パディングがある、境界がある、特定のクラス群など）
            if (candidate.textContent.length > 50 && candidate.offsetHeight > 40) {
              reviewBlocks.add(candidate);
              break;
            }
          } else break;
        }
      });
      if (reviewBlocks.size > 0) {
        sendLog(`星評価要素の周辺から ${reviewBlocks.size} 件の口コミブロックを推定`, 'info');
        return Array.from(reviewBlocks);
      }
    }

    // 5. 子要素のテキスト量から推定
    const directChildren = Array.from(parentEl.children).filter(
      (child) => child.textContent.trim().length > 30
    );
    if (directChildren.length >= 2) {
      sendLog(`親要素の子要素から ${directChildren.length} 件を口コミブロックと推定`, 'info');
      return directChildren;
    }

    sendLog('口コミ要素を自動検出できませんでした。セレクタを手動設定することをお勧めします。', 'warn');
    return [];
  }

  /**
   * 口コミ要素からデータを抽出する
   * @param {Element} reviewEl - 口コミ要素
   * @param {number} index - 番号
   * @param {Object} mappings - ユーザー指定の相対パス { name: { path: '...', mode: 'text' }, ... }
   * @returns {Object} パース結果
   */
  function parseReviewElement(reviewEl, index, mappings = {}) {
    const data = {
      no: index + 1,
      name: '',
      rating: '',
      date: '',
      comment: '',
    };

    // ユーザー指定のマッピングがあれば優先使用
    for (const key of ['name', 'rating', 'date', 'comment']) {
      if (mappings[key] && mappings[key].path) {
        try {
          const target = reviewEl.querySelector(mappings[key].path);
          if (target) {
            const mode = mappings[key].mode || 'text';
            if (mode === 'text') data[key] = target.textContent.trim();
            else if (mode === 'aria') data[key] = (target.getAttribute('aria-label') || '').trim();
            else if (mode === 'attr' && mappings[key].attr) {
              data[key] = (target.getAttribute(mappings[key].attr) || '').trim();
            }
          }
        } catch (e) {
          console.warn(`Mapping error for ${key}:`, e);
        }
      }
    }

    // マッピングで取得できなかった項目のみ、自動パースを試行
    if (!data.name) {
      const nameEl = reviewEl.querySelector('.d4r55');
      if (nameEl) {
        data.name = nameEl.textContent.trim();
      } else {
        const nameLink = reviewEl.querySelector('button[aria-label], a[aria-label]');
        if (nameLink) {
          const label = nameLink.getAttribute('aria-label') || '';
          data.name = label.replace(/の(写真|口コミ|評価)$/, '').replace(/Review by /i, '').trim();
        }
      }
      if (!data.name) {
        const avatarImg = reviewEl.querySelector('img[alt]');
        if (avatarImg) data.name = avatarImg.getAttribute('alt').replace(/の写真$/, '').trim();
      }
    }

    if (!data.rating) {
      const ratingEl = reviewEl.querySelector('[aria-label*="星"], [aria-label*="star"], [aria-label*="Star"]');
      if (ratingEl) {
        const label = ratingEl.getAttribute('aria-label') || '';
        const m = label.match(/(\d+\.?\d*)/);
        if (m) data.rating = m[1];
      }
    }

    if (!data.date) {
      const dateEl = reviewEl.querySelector('.rsqaWe');
      if (dateEl) {
        data.date = dateEl.textContent.trim();
      } else {
        const datePatterns = [/\d+.*(前|ago)/, /\d{4}[\/\-]\d{1,2}/];
        const spans = reviewEl.querySelectorAll('span, div');
        for (const s of spans) {
          const txt = s.textContent.trim();
          if (txt.length > 2 && txt.length < 30 && datePatterns.some(p => p.test(txt))) {
            data.date = txt;
            break;
          }
        }
      }
    }

    if (!data.comment) {
      const commentEl = reviewEl.querySelector('.wiI7pd, .MyE6ic');
      if (commentEl) {
        data.comment = commentEl.textContent.trim();
      } else {
        let bestEl = null;
        let maxLen = 0;
        const candidates = reviewEl.querySelectorAll('span, div');
        candidates.forEach(c => {
          if (c.children.length > 2) return;
          const txt = c.textContent.trim();
          if (txt.length > maxLen && txt !== data.name && txt !== data.date && !txt.includes('評価')) {
            maxLen = txt.length;
            bestEl = c;
          }
        });
        if (bestEl) data.comment = bestEl.textContent.trim();
      }
    }

    return data;
  }

  /**
   * 口コミデータをCSVに変換してダウンロードする
   * @param {Array} reviews - パースされた口コミデータ配列
   * @param {string} filenameBase - ファイル名のベース
   */
  function downloadCSV(reviews, filenameBase) {
    if (reviews.length === 0) {
      sendLog('CSV出力: パースできた口コミが0件のためスキップ', 'warn');
      return;
    }

    const headers = ['No', '名前', '評価', 'いつ頃', 'コメント'];
    const BOM = '\uFEFF'; // Excel用BOM

    const escapeCSV = (str) => {
      if (!str) return '';
      const s = String(str).replace(/"/g, '""');
      return s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')
        ? `"${s}"`
        : s;
    };

    const csvRows = [
      headers.join(','),
      ...reviews.map((r) =>
        [
          r.no,
          escapeCSV(r.name),
          escapeCSV(r.rating),
          escapeCSV(r.date),
          escapeCSV(r.comment),
        ].join(',')
      ),
    ];

    const csvContent = BOM + csvRows.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenameBase}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    sendLog(`CSVダウンロード: ${filenameBase}.csv (${reviews.length} 件)`, 'success');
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
      reviewItemSelector,
      scrollInterval,
      maxScrolls,
      enableCsv,
      mappings = {}, // ポップアップから渡されるマッピング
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

    const filenameBase = downloadHTML(html);

    // CSV出力
    let reviewsParsed = 0;
    let details = { name: 0, rating: 0, date: 0, comment: 0 };
    
    if (enableCsv) {
      sendLog('口コミデータを解析中...', 'info');
      const reviewElements = findReviewElements(parentEl, reviewItemSelector);
      
      if (reviewElements.length > 0) {
        const reviews = Array.from(reviewElements).map((el, i) => {
          const r = parseReviewElement(el, i, mappings);
          if (r.name) details.name++;
          if (r.rating) details.rating++;
          if (r.date) details.date++;
          if (r.comment) details.comment++;
          return r;
        });
        reviewsParsed = reviews.length;
        sendLog(`${reviews.length} 件の口コミを解析しました`, 'success');
        
        // 解析結果のサマリー
        sendLog(`内訳: 名前=${details.name}, 評価=${details.rating}, いつ頃=${details.date}, コメント=${details.comment}`, 'info');

        downloadCSV(reviews, filenameBase);
      } else {
        sendLog('口コミ要素を検出できなかったため、CSV出力をスキップしました。', 'warn');
      }
    }

    try {
      chrome.runtime.sendMessage({ type: 'completed', reviewsParsed, details });
    } catch (e) {}
    isRunning = false;
  }

  // メッセージ受信
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'ping') {
      sendResponse({ status: 'alive' });
      return true;
    }

    if (msg.action === 'start') {
      startExtraction({
        parentSelector: msg.parentSelector,
        moreButtonSelector: msg.moreButtonSelector,
        reviewItemSelector: msg.reviewItemSelector,
        scrollInterval: msg.scrollInterval,
        maxScrolls: msg.maxScrolls,
        enableCsv: msg.enableCsv,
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
