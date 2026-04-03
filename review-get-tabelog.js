/**
 * Tabelog Review Extractor
 * 
 * 食べログ固有の要素検出とデータ解析ロジックを定義します。
 */

window.__serviceExtractor = {
  name: 'Tabelog',
  
  // デフォルトセレクタ
  defaults: {
    parentSelector: '.rstdtl-rvwlst',
    reviewItemSelector: '.rvw-item',
    moreButtonSelector: '.rvw-showall-trigger, .js-show-review-item',
    nextPageSelector: '.c-pagination__arrow--next'
  },

  /**
   * 口コミ要素を自動検出する (食べログ版)
   */
  findElements: (parentEl, customSelector) => {
    const selector = customSelector || '.rvw-item';
    const elements = parentEl.querySelectorAll(selector);
    return Array.from(elements);
  },

  /**
   * 個別要素からデータを抽出する (食べログ版)
   */
  parseElement: (reviewEl, index, mappings = {}) => {
    const data = {
      no: index + 1,
      name: '',
      rating: '',
      date: '',
      comment: '',
    };

    // ユーザー指定のマッピングがあれば最優先 (Google版と同様のロジック)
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
        } catch (e) {}
      }
    }

    // デフォルトパース形式 (食べログ用)
    if (!data.name) {
      const nameEl = reviewEl.querySelector('.rvw-item__rvwr-name');
      if (nameEl) data.name = nameEl.textContent.trim();
    }

    if (!data.rating) {
      const ratingEl = reviewEl.querySelector('.rvw-item__ratings--val');
      if (ratingEl) data.rating = ratingEl.textContent.trim();
    }

    if (!data.date) {
      const dateEl = reviewEl.querySelector('.rvw-item__date');
      if (dateEl) {
          // 日付と訪問回数の結合 ( | を挟む)
          // 訪問回数は .rvw-item__count-num に格納されている
          const mainDate = dateEl.textContent.trim();
          const countEl = reviewEl.querySelector('.rvw-item__count-num');
          if (countEl) {
              const visitCount = countEl.textContent.trim();
              data.date = `${mainDate} | ${visitCount}`;
          } else {
              data.date = mainDate;
          }
      }
    }

    if (!data.comment) {
      const commentEl = reviewEl.querySelector('.rvw-item__rvw-comment');
      if (commentEl) data.comment = commentEl.textContent.trim();
    }

    return data;
  }
};
