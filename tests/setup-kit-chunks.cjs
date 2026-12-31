// W5-B3 Stage B：lv-notice-kit 将写锁/日记分区实现下沉 lv-kit-compass-daily；
// Node 单测默认不加载浏览器 chunk，这里预注册 official public 分包到 __LV_KIT_CHUNKS__，
// 使 withDocLock 等入口在单测中走同一份 daily 实现（不改生产加载路径）。
require("../public/lv-kit-compass-daily.js");
globalThis.__LV_KIT_CHUNKS__ = globalThis.__LV_KIT_CHUNKS__ || {};
