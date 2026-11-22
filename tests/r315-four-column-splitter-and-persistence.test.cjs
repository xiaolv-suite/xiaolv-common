const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");
const { buildSync } = require("esbuild");

function loadSource(relativePath) {
    const sourcePath = path.resolve(__dirname, relativePath);
    const built = buildSync({
        entryPoints: [sourcePath], bundle: true, platform: "node", format: "cjs", write: false,
        external: ["siyuan"], alias: { "@": path.resolve(__dirname, "../src") }, loader: { ".scss": "empty" },
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => id === "siyuan"
        ? { ...require("./stub-siyuan.cjs"), Plugin: class {} }
        : originalRequire(id);
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports;
}

const { normalizeColumnWidths, normalizeState } = loadSource("../src/model/storage.ts");

test("SPLIT-001: normalizeColumnWidths 边界钳制与数据净化", () => {
    // 1. 正常值完全保留
    const standard = normalizeColumnWidths({ clip: 280, cat: 190, list: 360 });
    assert.deepEqual(standard, { clip: 280, cat: 190, list: 360 });

    // 2. 浮点数四舍五入为整像素
    const rounded = normalizeColumnWidths({ clip: 280.4, cat: 189.6, list: 360.2 });
    assert.deepEqual(rounded, { clip: 280, cat: 190, list: 360 });

    // 3. 极端过窄边界拒绝（低于安全物理最小尺寸）
    const tooNarrow = normalizeColumnWidths({ clip: 139, cat: 119, list: 239 });
    assert.equal(tooNarrow, undefined, "完全越界过窄的值应被丢弃");

    // 4. 极端过宽边界拒绝（高于最大可用上限）
    const tooWide = normalizeColumnWidths({ clip: 501, cat: 451, list: 851 });
    assert.equal(tooWide, undefined, "完全越界过宽的值应被丢弃");

    // 5. 部分合规部分越界：仅保留合规项
    const partial = normalizeColumnWidths({ clip: 200, cat: 999, list: 10 });
    assert.deepEqual(partial, { clip: 200, cat: undefined, list: undefined });

    // 6. 非法输入容错安全回退
    assert.equal(normalizeColumnWidths(null), undefined);
    assert.equal(normalizeColumnWidths(undefined), undefined);
    assert.equal(normalizeColumnWidths("260"), undefined);
    assert.equal(normalizeColumnWidths([]), undefined);
    assert.equal(normalizeColumnWidths({}), undefined);
});

test("SPLIT-002: normalizeState 包含 columnWidths 跨会话状态记忆持久化", () => {
    // 状态归一化中包含 columnWidths 字段
    const state = normalizeState({
        search: {
            density: "compact",
            columnWidths: { clip: 300, cat: 200, list: 420 },
        },
    });
    assert.ok(state.search.columnWidths, "state.search.columnWidths 必须存在");
    assert.deepEqual(state.search.columnWidths, { clip: 300, cat: 200, list: 420 });

    // 空状态安全回退为 undefined（由 UI 层走默认黄金比例）
    const emptyState = normalizeState({});
    assert.equal(emptyState.search.columnWidths, undefined);
});

test("SPLIT-003: SCSS 声明完整的自由调宽分割线样式与拖拽反馈规范", () => {
    const scssPath = path.join(__dirname, "..", "src", "styles", "index.scss");
    const scss = fs.readFileSync(scssPath, "utf8");

    // 1. 验证面板宽度改为 CSS 变量驱动并设置了 min-width / max-width
    assert.match(scss, /width:\s*var\(--xlc-clip-w,\s*260px\)/, "clipPanel 必须使用 --xlc-clip-w 驱动");
    assert.match(scss, /width:\s*var\(--xlc-cat-w,\s*180px\)/, "catTree 必须使用 --xlc-cat-w 驱动");
    assert.match(scss, /width:\s*var\(--xlc-list-w,\s*340px\)/, "list 必须使用 --xlc-list-w 驱动");

    // 2. 验证 .xlc-col-resizer 核心样式与光标
    assert.match(scss, /\.xlc-col-resizer\s*\{/, "必须声明 .xlc-col-resizer 样式规则");
    assert.match(scss, /cursor:\s*col-resize;/, "分割条必须声明 col-resize 光标");
    assert.match(scss, /user-select:\s*none;/, "分割条必须禁止用户文本选中");
    assert.match(scss, /touch-action:\s*none;/, "分割条必须设置 touch-action: none");

    // 3. 验证拖拽中状态
    assert.match(scss, /&--dragging/, "必须声明 dragging 高亮状态");
    assert.match(scss, /&--disabled/, "必须声明折叠禁用状态");
    assert.match(scss, /xlc-body--resizing/, "必须声明全局 body 拖拽中样式防失真");
});

test("SPLIT-004: dialog.ts 包含 3 条分割线无障碍属性声明与双击复位机制", () => {
    const dialogTsPath = path.join(__dirname, "..", "src", "ui", "dialog.ts");
    const dialogTs = fs.readFileSync(dialogTsPath, "utf8");

    // 1. 验证 3 处把手装配
    assert.match(dialogTs, /createResizer\("clip"/, "必须装配 clip 分割线");
    assert.match(dialogTs, /createResizer\("cat"/, "必须装配 cat 分割线");
    assert.match(dialogTs, /createResizer\("list"/, "必须装配 list 分割线");

    // 2. 验证无障碍属性与语义角色
    assert.match(dialogTs, /resizer\.setAttribute\("role",\s*"separator"\)/, "必须声明 role=separator");
    assert.match(dialogTs, /resizer\.setAttribute\("aria-orientation",\s*"vertical"\)/, "必须声明 aria-orientation=vertical");
    assert.match(dialogTs, /resizer\.setAttribute\("tabindex",\s*"0"\)/, "必须支持键盘Tab聚焦");
    assert.match(dialogTs, /resizer\.setAttribute\("aria-valuemin"/, "必须声明 aria-valuemin");
    assert.match(dialogTs, /resizer\.setAttribute\("aria-valuemax"/, "必须声明 aria-valuemax");
    assert.match(dialogTs, /resizer\.setAttribute\("aria-valuenow"/, "必须声明 aria-valuenow");
    assert.match(dialogTs, /this\.clipResizerEl\.setAttribute\("tabindex",\s*"-1"\)/, "剪贴板折叠后把手必须移出Tab序列");
    assert.match(dialogTs, /this\.clipResizerEl\.setAttribute\("aria-hidden",\s*"true"\)/, "剪贴板折叠后把手必须声明 aria-hidden");

    // 3. 验证双击复位与键盘微调
    assert.match(dialogTs, /resizer\.addEventListener\("dblclick"/, "必须支持双击复位默认宽度");
    assert.match(dialogTs, /resizer\.addEventListener\("keydown"/, "必须支持键盘左右方向键微调");
    assert.match(dialogTs, /xlc_column_widths_v1/, "必须包含本地存储持久化 key");
});

test("SPLIT-005: 拖拽极值安全钳制边界覆盖测试", () => {
    const dialogTsPath = path.join(__dirname, "..", "src", "ui", "dialog.ts");
    const dialogTs = fs.readFileSync(dialogTsPath, "utf8");

    // 验证 setupColumnResizers 中硬边界钳制范围
    assert.match(dialogTs, /clip:\s*\{\s*min:\s*150,\s*max:\s*480\s*\}/, "clip 面板必须处于 [150, 480] 安全带内");
    assert.match(dialogTs, /cat:\s*\{\s*min:\s*130,\s*max:\s*400\s*\}/, "cat 分组树必须处于 [130, 400] 安全带内");
    assert.match(dialogTs, /list:\s*\{\s*min:\s*240,\s*max:\s*800\s*\}/, "list 列表必须处于 [240, 800] 安全带内");
});
