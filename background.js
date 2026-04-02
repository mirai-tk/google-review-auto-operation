/**
 * Google Review HTML Extractor - Background Script (Service Worker)
 */

// アイコンクリック時にサイドパネルを開くように設定
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

// インストール時に初期メッセージを表示（デバッグ用）
chrome.runtime.onInstalled.addListener(() => {
  console.log('Google Review HTML Extractor installed.');
});
