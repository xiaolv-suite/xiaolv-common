const test = require("node:test");
const assert = require("node:assert/strict");
const {scanText} = require("../scripts/secret-scan.cjs");

test("secret-scan 仅对 ecosystem-reliability 固定无害占位符定向豁免，其他任何密钥仍精准拦截", () => {
    const allowedFixture = "sk-" + "abcdef123456789012345678";
    const realSecret = "sk-" + "realsecret98765432101234";
    const extendedToken = `${allowedFixture}extra`;

    // 允许：同步测试夹具中的精确无害占位符
    assert.deepEqual(
        scanText("tests/ecosystem-reliability/ai-theme-ui.cjs", `const rawPii = '密钥是 ${allowedFixture}';`),
        [],
    );

    // 负向验证 1：同一文件内出现真实密钥仍必须命中
    assert.deepEqual(
        scanText("tests/ecosystem-reliability/ai-theme-ui.cjs", `const bad = '${realSecret}';`),
        ["tests/ecosystem-reliability/ai-theme-ui.cjs :: secret-key-like"],
    );

    // 负向验证 2：同一文件内对白名单字面量追加后缀不得被错误豁免
    assert.deepEqual(
        scanText("tests/ecosystem-reliability/ai-theme-ui.cjs", `const bad = '${extendedToken}';`),
        ["tests/ecosystem-reliability/ai-theme-ui.cjs :: secret-key-like"],
    );

    // 负向验证 3：其他文件中即使出现相同字面量也不得豁免
    assert.deepEqual(
        scanText("src/index.ts", `const bad = '${allowedFixture}';`),
        ["src/index.ts :: secret-key-like"],
    );
});
