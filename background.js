/**
 * Google Review HTML Extractor - Background Script (Service Worker)
 */

// アイコンクリック時にサイドパネルを開くように設定
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

chrome.runtime.onInstalled.addListener(() => {
  console.log('Review Extractor (Multi-service) installed.');
});

/**
 * ページ遷移時の自動再開処理
 */
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    const gState = await chrome.storage.local.get('googleConfig'); // Googleは状態保存しないが、今後の拡張のため
    const tState = await chrome.storage.local.get('tabelogState');
    
    if (tState.tabelogState) {
        console.log(`Resuming Tabelog extraction on tab ${tabId}`);
        try {
            await chrome.scripting.executeScript({ 
              target: { tabId }, 
              files: ['engine-tabelog.js'] 
            });
        } catch (e) {
            console.error('Tabelog Resume injection failed:', e);
        }
    }
  }
});
