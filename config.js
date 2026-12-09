// 部署設定檔
// 1. 依 README「步驟二」部署 Google Apps Script 後，把「網頁應用程式網址」貼到 API_URL
//    （長得像 https://script.google.com/macros/s/xxxxxxxx/exec）
// 2. API_URL 留空時，資料只會存在每台電腦的瀏覽器裡（與原版相同）
window.APP_CONFIG = {
  API_URL: '',
  // 只在「沒有設定 API_URL」時使用的後台密碼（僅防誤觸，不是真正的安全機制）
  LOCAL_ADMIN_PASSWORD: ''
};
