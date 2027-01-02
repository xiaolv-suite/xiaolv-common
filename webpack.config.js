const path = require("path");
const fs = require("fs");
const {EsbuildPlugin} = require("esbuild-loader");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const ZipPlugin = require("zip-webpack-plugin");
const pluginManifest = require("./plugin.json");
const {resolveReleaseZipMtime} = require("./scripts/release-zip-mtime.cjs");

// T-W3-03：归档 mtime 必须确定（SOURCE_DATE_EPOCH 优先，否则 CalVer 当天 12:00 UTC）。
// 不再随构建时刻 / 源文件 mtime 波动，也不回退 1980 纪元。
const RELEASE_ZIP_MTIME = resolveReleaseZipMtime(pluginManifest.version);

// package.zip 需要的静态文件；缺文件时静默跳过，由 scripts/check-package.cjs 负责报错。
// 结构约束（R133）：全部产物以 dist/ 为 output.path 根相对落点，package.zip 条目根相对——
// SiYuan 安装按 zip 根找 index.js，dist/ 嵌套前缀会导致安装失败。
const packageFilePatterns = [
    "plugin.json",
    "README.md",
    "LICENSE",
    "icon.png",
    "preview.png",
].concat(Object.values(pluginManifest.readme || {})).map((name) => ({
    from: name,
    to: "./",
})).filter((pattern) => fs.existsSync(path.resolve(__dirname, pattern.from)));

module.exports = (env, argv) => {
    console.error("[cfg] libraryTarget seen at build:", JSON.stringify({
        libraryTarget: "commonjs2"
    }));
    const production = argv.mode === "production";
    const plugins = [
        new MiniCssExtractPlugin({
            filename: "index.css",
        }),
        new CopyPlugin({
            patterns: [
                ...packageFilePatterns,
                {from: "public/lv-kit-*.js", to: "./[name][ext]"},
                {from: "public/lv-sponsor-card.png", to: "./[name][ext]"},
                {from: "public/asset/pinyin-dict.json", to: "./asset/pinyin-dict.json"},
                // i18n 只输出思源 3.9 内核优先读取的 zh-CN.json / en.json 权威词典，不再生成下划线别名副本。
                {from: "src/i18n", to: "./i18n"},
                // 内核插件产物由 scripts/build-kernel.cjs 先写入 .kernel-build/，此处复制进 dist 并随 zip 打包。
                {from: ".kernel-build/kernel.js", to: "./kernel.js", noErrorOnMissing: true},
            ],
        }),
    ];
    if (production) {
        plugins.push(new ZipPlugin({
            filename: "package.zip",
            path: path.resolve(__dirname),
            include: [/\.js$/, /\.css$/, /\.json$/, /\.md$/, /\.png$/, /\.html$/, /^LICENSE$/],
            fileOptions: {
                mtime: RELEASE_ZIP_MTIME,
            },
        }));
    }
    return {
        mode: production ? "production" : "development",
        devtool: production ? false : "eval",
        resolve: {
            extensions: [".ts", ".js", ".json"],
            alias: {
                "@": path.resolve(__dirname, "src"),
            },
        },
        entry: {
            index: "./src/index.ts",
        },
        output: {
            path: path.resolve(__dirname, "dist"),
            // 每次构建先清空 dist：避免历史异步 chunk（如 10 月残留的 6xx.js）
            // 被下方 ZipPlugin 的 /\.js$/ 规则一并打进 package.zip。
            // 不把 include 收窄为仅 index.js：本仓存在动态 import
            // （settings-dialog / espanso-import / csv-tsv-import），会产生合法 chunk。
            clean: true,
            // onload 会用宿主提供的插件 name 将运行时 publicPath 设为 /plugins/{name}/；
            // 保留相对初值只作为运行时尚未初始化时的构建默认值。
            publicPath: "./",
            chunkFilename: "[name].js",
            filename: "[name].js",
            // SiYuan 插件加载器在 eval 包装中读取 module.exports：必须 commonjs2。
            // umd 会把赋值写到加载器读不到的位置，真实前端报 has-no-export 静默不装载（R142 P0）。
            libraryTarget: "commonjs2",
            globalObject: "this",
        },
        // siyuan npm 包仅含类型；运行时由思源宿主提供同名模块（系列既有方案）
        externals: {
            siyuan: "siyuan",
        },
        module: {
            rules: [
                {
                    test: /\.ts$/,
                    exclude: /node_modules/,
                    use: [
                        {
                            loader: "esbuild-loader",
                            options: {
                                loader: "ts",
                                target: "es2019",
                            },
                        },
                        {
                            loader: path.resolve(__dirname, "scripts/clean-sponsor-loader.cjs"),
                        },
                    ],
                },
                {
                    test: /\.scss$/,
                    use: [
                        MiniCssExtractPlugin.loader,
                        "css-loader",
                        "sass-loader",
                    ],
                },
            ],
        },
        optimization: {
            minimize: production,
            minimizer: [
                new (require(require.resolve("minimizer-webpack-plugin", {
                    paths: [require.resolve("webpack/lib/config/defaults")],
                })))({
                    // topic#149：共享 lv-kit 由 public/ 原字节随包发布（8 仓同哈希）；不得被 Terser 重压缩改哈希。
                    exclude: /^lv-kit-.*\.js$/,
                    terserOptions: {
                        compress: {
                            passes: 2,
                            pure_getters: true,
                        },
                        format: {
                            comments: false,
                        },
                    },
                    extractComments: false,
                }),
            ],
            // OPT-08：全部异步 chunk 必须有语义名，禁止 148.js/15.js 这类数字匿名 chunk。
            // 数字 chunk 无法写进 plugin.json.publish.resources，也无法在发版审阅里定位来源。
            splitChunks: {
                chunks: "async",
                cacheGroups: {
                    // T-W4-08：共享 EN-wire（Doctor / 迁移快照核心）独立命名异步分包，避免被并入主包 index.js。
                    enwire: {
                        test: /src[\\/]libs[\\/](?:lv-en-wire\.ts|core[\\/](?:lv-doctor|lv-migration-dr)\.ts)$/,
                        name: "lv-en-wire",
                        enforce: true,
                        priority: 30,
                    },
                    discovery: {
                        test: /src[\\/]service[\\/]discovery\.ts$/,
                        name: "discovery",
                        enforce: true,
                        priority: 20,
                    },
                    omni: {
                        test: /src[\\/]service[\\/]omni-search\.ts$/,
                        name: "omni",
                        enforce: true,
                        priority: 20,
                    },
                    lexicon: {
                        test: /src[\\/](?:service|model)[\\/]lexicon-[^/\\]+(?:[\\/][^/\\]+)*\.ts$/,
                        name: "lexicon",
                        enforce: true,
                        priority: 20,
                    },
                    previewRenderer: {
                        test: /src[\\/]ui[\\/]preview-renderer\.ts$/,
                        name: "preview-renderer",
                        enforce: true,
                        priority: 20,
                    },
                    helpDialogs: {
                        test: /src[\\/]ui[\\/](guide-dialog|starter-packs-dialog)\.ts$/,
                        name: "help-dialogs",
                        enforce: true,
                        priority: 20,
                    },
                    csvTsvImport: {
                        test: /src[\\/]service[\\/]csv-tsv-import\.ts$/,
                        name: "csv-tsv-import",
                        enforce: true,
                        priority: 20,
                    },
                    importCore: {
                        test: /src[\\/]model[\\/](?:transfer|export-sanitizer|import-depth|checksum)\.ts$/,
                        name: "import-core",
                        enforce: true,
                        priority: 25,
                    },
                    espansoImport: {
                        test: /src[\\/]service[\\/]espanso-import\.ts$/,
                        name: "espanso-import",
                        enforce: true,
                        priority: 20,
                    },
                    clipboardCleaner: {
                        test: /src[\\/]model[\\/]clipboard-cleaner\.ts$/,
                        name: "clipboard-cleaner",
                        enforce: true,
                        priority: 20,
                    },
                    clipboard: {
                        test: /src[\\/]model[\\/](?:clipboard|markdown-strip)\.ts$/,
                        name: "clipboard",
                        enforce: true,
                        priority: 20,
                    },
                    clipboardSafe: {
                        test: /src[\\/]libs[\\/]core[\\/]lv-window-bus\.ts$/,
                        name: "clipboard-safe",
                        enforce: true,
                        priority: 20,
                    },
                    espansoYaml: {
                        test: /[\\/]js-yaml[\\/]/,
                        name: "espanso-import",
                        enforce: true,
                        priority: 10,
                    },
                },
            },
            // R142 P0：压缩器必须用 webpack 默认 terser。esbuild-loader 的 EsbuildPlugin
            // 会丢掉 commonjs2 的 module.exports 赋值（真实前端 "has no export"，插件静默不装载，
            // A/B 实证：同一产物手工 esbuild 保留、EsbuildPlugin 丢失）。
            // esbuild-loader 仅承担 TS 转译职责。
        },
        // 桌面插件包不受网页加载体积约束（package.zip/集市 preview.png 超限为误报）
        performance: {
            hints: false,
        },
        plugins,
        stats: {
            modules: false,
            children: false,
        },
    };
};
