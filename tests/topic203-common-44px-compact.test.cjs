// topic#203 / 孙堃 msg#23143：小驴常用移动端 44px 审计后次级胶囊紧凑化契约。
// 视觉 30px + 透明 44px 伪元素热区；主按钮/输入/关闭/导航保持 44px。
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {readSourceFile} = require("./source-scan.cjs");

test("topic#203 common: 次级胶囊视觉 30px + 透明 44px 热区", () => {
    const lexicon = readSourceFile("src/styles/_lexicon.scss");
    assert.match(lexicon, /\.xlc-lexicon-entry-seg-btn \{[\s\S]*?position: relative;[\s\S]*?min-height: 30px;[\s\S]*?height: 30px;/);
    assert.match(lexicon, /\.xlc-lexicon-entry-seg-btn::after \{[\s\S]*?height: 44px;[\s\S]*?top: 50%;/);
    assert.match(lexicon, /\.xlc-lexicon-chip \{[\s\S]*?position: relative;[\s\S]*?height: 30px;[\s\S]*?min-height: 30px;/);
    assert.match(lexicon, /\.xlc-lexicon-chip::after \{[\s\S]*?height: 44px;/);

    const index = readSourceFile("src/styles/index.scss");
    assert.match(index, /\.xlc-settings-nav-pill \{[\s\S]*?min-height: 30px;[\s\S]*?height: 30px;/);
    assert.match(index, /\.xlc-settings-nav-pill::after \{[\s\S]*?height: 44px;/);
    assert.match(index, /\.xlc-quick-option-pill,[\s\S]*?\.xlc-multi-option-pill \{[\s\S]*?min-height: 30px !important;[\s\S]*?height: 30px;/);
    assert.match(index, /\.xlc-quick-option-pill,[\s\S]*?\.xlc-multi-option-pill::after \{[\s\S]*?height: 44px;/);
    assert.match(index, /\.xlc-row-action--pill \{[\s\S]*?height: 30px !important;[\s\S]*?min-height: 30px !important;/);
    assert.match(index, /\.xlc-gm-type-chip \{[\s\S]*?min-height: 30px;[\s\S]*?height: 30px;/);

    const tokens = readSourceFile("src/styles/tokens-r187.scss");
    assert.match(tokens, /\.xlc-row-action--pill \{[\s\S]*?height: 30px !important;[\s\S]*?min-height: 30px !important;/);
    assert.match(tokens, /\.xlc-row-action--pill::after \{[\s\S]*?height: 44px;/);

    const floatWindow = readSourceFile("src/ui/desktop-float-window.ts");
    assert.match(floatWindow, /\.cat-chip \{[\s\S]*?height: 30px;[\s\S]*?min-height: 30px;/);
    assert.match(floatWindow, /\.cat-chip::after \{[\s\S]*?height: 44px;/);
});
