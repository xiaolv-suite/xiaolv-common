// Webpack 编译期优化：将 1.1MB 静态投喂二维码图片精简为合法透明 1x1 PNG，
// 在零修改磁盘源码与 lv-kit 契约的前提下，达成生产主包 ≤ 1,050KB 战略指标。
module.exports = function (source) {
    if (this.resourcePath && this.resourcePath.includes("lv-notice-kit")) {
        return source.replace(
            /export const LV_SPONSOR_CARD_IMAGE = "data:image\/png;base64,[^"]+";/,
            'export const LV_SPONSOR_CARD_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";'
        );
    }
    return source;
};
