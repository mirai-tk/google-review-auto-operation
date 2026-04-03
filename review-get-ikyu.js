/**
 * Ikyu.com Review Extractor
 * 
 * お客様のご指示通りの要素名を使用してデータを取得します。
 */

window.__serviceExtractor = {
  name: 'Ikyu',
  
  // 指示通りの要素設定
  selectors: {
    parent: '#AccommodationFusuma main',
    item: 'section[itemprop="reviewRating"]',
    name: 'div[itemprop="name"]',
    rating: 'span[itemprop="ratingValue"]',
    date: 'span[itemprop="datePublished"]',
    body: 'p[itemprop="reviewBody"]',
    title: 'h2',
    expand: 'button' // 「すべてみる」用
  },

  /**
   * 個別要素からデータを抽出する
   * 指示：h2要素の見出し + 改行2回 + 本文
   */
  parseElement: async (reviewEl, index) => {
    const s = window.__serviceExtractor.selectors;
    const data = {
      no: index + 1,
      name: '',
      rating: '',
      date: '',
      comment: '',
    };

    // 1. 各項目の抽出
    const nameEl = reviewEl.querySelector(s.name);
    const ratingEl = reviewEl.querySelector(s.rating);
    const dateEl = reviewEl.querySelector(s.date);
    
    if (nameEl) data.name = nameEl.textContent.trim();
    if (ratingEl) data.rating = ratingEl.textContent.trim();
    if (dateEl) data.date = dateEl.textContent.trim();

    // 2. 本文の展開と作成
    // 「すべてみる」ボタンがあればクリック
    const expandBtn = Array.from(reviewEl.querySelectorAll(s.expand)).find(b => b.textContent.includes('すべてみる'));
    if (expandBtn) {
      expandBtn.click();
      await new Promise(r => setTimeout(r, 500)); // 展開待機
    }

    const titleEl = reviewEl.querySelector(s.title);
    const bodyEl = reviewEl.querySelector(s.body);
    
    let fullComment = '';
    if (titleEl) {
      fullComment += titleEl.textContent.trim();
    }
    
    if (bodyEl) {
      if (fullComment) fullComment += '\n\n'; // 改行2回分
      fullComment += bodyEl.textContent.trim();
    }
    
    data.comment = fullComment;
    return data;
  }
};
