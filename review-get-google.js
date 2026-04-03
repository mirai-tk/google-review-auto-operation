/**
 * Google Maps Review Extractor
 * 
 * Googleマップ固有の要素検出とデータ解析ロジックを定義します。
 */

window.__serviceExtractor = {
  name: 'Google Maps',
  
  /**
   * 口コミ要素を自動検出する (Google版)
   * @param {Element} parentEl - 親要素
   * @param {string} customSelector - カスタムセレクタ
   * @returns {NodeList|Array} 口コミ要素のリスト
   */
  findElements: (parentEl, customSelector) => {
    if (customSelector) {
      const elements = parentEl.querySelectorAll(customSelector);
      if (elements.length > 0) return elements;
    }

    // 1. Google Mapsの一般的なクラス名 .jftiEf
    let elements = parentEl.querySelectorAll('.jftiEf');
    if (elements.length > 0) return elements;

    // 2. data-review-id 属性
    elements = parentEl.querySelectorAll('[data-review-id]');
    if (elements.length > 0) return elements;

    // 3. role="listitem"
    elements = parentEl.querySelectorAll('[role="listitem"]');
    if (elements.length > 3) return elements;

    // 4. 星評価要素から推定
    const starEls = parentEl.querySelectorAll('[aria-label*="星"], [aria-label*="star"]');
    if (starEls.length > 0) {
      const reviewBlocks = new Set();
      starEls.forEach((starEl) => {
        let candidate = starEl;
        for (let i = 0; i < 6; i++) {
          if (candidate.parentElement && candidate.parentElement !== parentEl) {
            candidate = candidate.parentElement;
            if (candidate.textContent.length > 50 && candidate.offsetHeight > 40) {
              reviewBlocks.add(candidate);
              break;
            }
          } else break;
        }
      });
      if (reviewBlocks.size > 0) return Array.from(reviewBlocks);
    }

    return [];
  },

  /**
   * プレビュー用HTMLの取得 (Google版)
   */
  getPreview: (parentEl, itemSelector) => {
    const item = parentEl.querySelector(itemSelector || '.jftiEf');
    if (!item) return { error: '口コミ枠が見つかりません' };
    return { 
      html: item.innerHTML, 
      tagName: item.tagName.toLowerCase(), 
      className: item.className 
    };
  },

  /**
   * 個別要素からデータを抽出する (Google版)
   * @param {Element} reviewEl - 口コミ要素
   * @param {number} index - 番号
   * @param {Object} mappings - ユーザー指定のマッピング
   * @returns {Object} パース結果
   */
  parseElement: (reviewEl, index, mappings = {}) => {
    const data = {
      no: index + 1,
      name: '',
      rating: '',
      date: '',
      comment: '',
    };
    for (const key of ['name', 'rating', 'date', 'comment']) {
      if (mappings[key] && mappings[key].path) {
        try {
          const target = reviewEl.querySelector(mappings[key].path);
          if (target) {
            const mode = mappings[key].mode || 'text';
            let val = '';
            if (mode === 'text') val = target.textContent.trim();
            else if (mode === 'aria') val = (target.getAttribute('aria-label') || '').trim();
            else if (mode === 'attr' && mappings[key].attr) {
              val = (target.getAttribute(mappings[key].attr) || '').trim();
            }

            // 指定されたテキストのみ抽出 (余計な改行などを除去)
            if (key === 'name') {
              val = val.split('\n')[0].replace(/ローカルガイド/g, '').trim();
            }

            // 日付・回数の整形 (指示通り「 | 」を間に挟む)
            if (key === 'date') {
              const countEl = reviewEl.querySelector('.rvw-item__count-num') || reviewEl.querySelector('.nm6vEb');
              if (countEl) {
                const countTxt = countEl.textContent.trim();
                // すでに含まれていない場合のみ結合
                if (countTxt && !val.includes(countTxt)) {
                  val = `${val} | ${countTxt}`;
                }
              }
            }
            data[key] = val;
          }
        } catch (e) {}
      }
    }

    // (以下、マッピングで取得できなかった項目の自動フォールバック)
    if (!data.name) {
      const nameEl = reviewEl.querySelector('.d4r55');
      if (nameEl) data.name = nameEl.textContent.trim();
      else {
        const nameLink = reviewEl.querySelector('button[aria-label], a[aria-label]');
        if (nameLink) {
          const label = nameLink.getAttribute('aria-label') || '';
          data.name = label.replace(/の(写真|口コミ|評価)$/, '').replace(/Review by /i, '').trim();
        }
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
      if (commentEl) data.comment = commentEl.textContent.trim();
    }

    return data;
  }
};
