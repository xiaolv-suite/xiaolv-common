// T-W3-09：dialog.ts 六域拆解（action-menu 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { isImeComposing } from "../../libs/core/lv-ime";
import { Menu } from "siyuan";
import { lvNotify, mountLvAiThinkingCard } from "../../libs/lv-notice-kit";
import { isBlockId, kramdownToPlainText, parseSnippetAnnotations, extractCleanPayload } from "../../model/item";
import { inferTypeFromText } from "../../model/item";
import { getActivePasteQueue } from "../../model/paste-queue";
import { formatKernelErrorForUser, toErrorMessage } from "../../model/errors";
import { SearchEntry } from "../../model/search";
import { InsertMode, buildBlockRef, buildEmbedBlock } from "../../model/actions";
import { resolveCommonAiDestination } from "../../service/ai";
import { ProviderRow } from "../../model/provider-section";
import { expandAsks, applyAskDefaults, LiteralVault, stripCursorToken, stripAllVariables, hasDynamicMacros } from "../../model/variables";
import { appendCommandHotkeyHint } from "../../model/command-hotkeys";
import { buildBundle, serializeCompactBundle } from "../../model/transfer";
import { sanitizeTextForExport } from "../../model/export-sanitizer";
import { renderWechatArticleHtml, writeRichClipboard, formatItemContent, ItemCopyFormat } from "../../model/clipboard";
import { applyPlaceholders, transformCase } from "../../model/placeholders";
import { evaluateMathExpression } from "../../model/calculator";
import { openShareCardDialog } from "../share-card";
import { openPromoteClipDialog } from "../promote-clip";
import { resolveMiniPreviewZIndex, resolveMobilePortalMenuZIndex } from "../../model/mini-mode";
import type { LexiconDraft } from "../../model/lexicon-contract";
import {resolveEntryBlockId, TRANSFORM_KINDS} from "./shared";
import {formatRelativeTime} from "../../model/relative-time";
import {loadClipboardTools} from "./clipboard-tools";

export async function showActionMenu(this: DialogRuntime, entry: SearchEntry): Promise<void> {
        const {alignDelimitedColumns, alignMarkdownTableColumns, arabicToRoman, beautifyMarkdownTable, calculateChecksum, calculateStats, calculateTaskProgress, centerText, checkBracketsBalance, chunkLinesByDelimiter, cleanClipboardText, compactBlankLines, compactJsonText, compactRepeatedCharacters, compactWhitespaceAndLines, convertChineseVariant, convertColorFormat, convertHeadingsToList, convertIdentifierNamingStyle, convertIndentation, convertListDelimiter, convertListStyle, convertMarkdownLinks, convertNumberSymbols, convertObjectKeysCase, convertRadix, convertWidth, countWordFrequency, csvToJson, decodeBase64, decodeUrlText, deduplicateLines, deduplicateWithCount, detectCodeLanguage, diffLinesQuick, encodeBase64, encodeUrlText, ensureLineAffixes, escapeBackslash, escapeHtmlEntities, escapeMacroPipe, expandEnglishContractions, explainCronExpression, extractChinesePinyinInitials, extractCodeBlocksFromMarkdown, extractColumnFromLines, extractExecutiveSummary, extractInitials, extractMarkdownLinks, extractRepeatedPhrases, filterCharacterSet, filterLines, filterLinesByAffix, filterMarkdownTable, filterNumericRangeLines, filterTaskItems, flattenMarkdownBlockquotes, flattenNestedList, formatByRegexGroups, formatByteSize, formatCJKSpacingComprehensive, formatChineseCurrency, formatJsonText, formatKpiSummaryCard, formatMarkdownCallout, formatMarkdownTable, formatNumberGrouping, formatPanguSpacing, formatPunctuationSpacing, formatTaskProgressBar, formatTextColumnsGrid, formatUnitSpacing, generateMarkdownToc, generateNanoId, generateNumericSequence, generateRandomColor, generateRandomName, generateShortHash, generateTextHash, getChineseZodiacAndStemBranch, groupLinesByAlphabet, groupLinesByPattern, humanizeIdentifier, indentLines, interleaveLines, invertTaskStatus, joinLinesWithDelimiter, jsonToProperties, keyValueToMarkdownTable, markdownTableToDelimited, markdownTableToKeyValue, maskSensitiveText, measureVisualWidth, normalizeBlankLinesStrict, normalizeHorizontalRules, normalizeListFormatting, normalizeMarkdownFootnotes, normalizeObjectQuotes, normalizePunctuationAdaptive, normalizeSmartQuotes, numberLines, numberMarkdownHeadings, numberToEnglishWords, obfuscateText, outdentLines, padLines, padOrTruncate, parseKeyValuePairs, parsePathParts, pickWeightedOption, pluralizeText, propertiesToJson, queryJsonPath, regexReplaceMultiline, renderSimpleTemplate, renumberOrderedList, repeatText, reverseLines, reverseText, reverseWords, romanToArabic, sanitizeLineEndingsAndSpaces, scrambleText, setMarkdownCodeFenceLang, setOperationsOnLines, shiftListIndentation, shiftMarkdownBlockquotes, shiftMarkdownHeadings, shuffleLines, sliceLinesByPattern, slugifyText, sortLinesByColumn, sortLinesByLength, sortLinesByVisualWidth, sortMarkdownList, splitTextToLines, stripAffixWords, stripAffixes, stripCodeComments, stripInlineMarkdownFormatting, stripMarkdownFormatting, stripUrlTrackingParams, sumNumericLines, surroundEachLine, swapLineParts, titleCaseLines, toggleLineComments, toggleMarkdownBlockquote, toggleMarkdownTaskStatus, transposeMarkdownTable, transposeMatrixText, trimLinesAdvanced, truncateByBytes, truncateText, tsvToMarkdownTable, unescapeHtmlEntities, validateFormat, wrapTextLines, zipLines} = await loadClipboardTools();
        this.menuDismiss?.();
        this.menuDismiss = null;
        const menu = document.createElement("div");
        menu.className = "xlc-menu";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", entry.title || this.deps.t("unknownType"));
        const rebuild = (render: () => void): void => {
            menu.innerHTML = "";
            render();
        };
        const appendMediaHint = (): void => {
            if (entry.itemType !== "image" && entry.itemType !== "asset") return;
            const hint = document.createElement("p");
            hint.className = "xlc-pickdoc-empty";
            hint.dataset.xlcControl = "dialog.media-hint";
            hint.setAttribute("role", "note");
            hint.textContent = this.deps.t("mediaContentHint");
            menu.appendChild(hint);
        };

        const buildDefault = (): void => {
            // 标题行（条目名 · 动作，移动端补齐可见 ✕ 关闭按钮）
            const lbl = document.createElement("div");
            lbl.className = "xlc-menu-lbl";
            const lblText = document.createElement("span");
            lblText.textContent = (entry.title || this.deps.t("unknownType")) + " · " + this.deps.t("actionsNoun");
            lbl.appendChild(lblText);

            if (this.deps.isMobile()) {
                const closeBtn = document.createElement("button");
                closeBtn.type = "button";
                closeBtn.className = "xlc-menu-close-btn";
                closeBtn.textContent = "✕";
                closeBtn.title = this.deps.t("close") || "关闭菜单";
                closeBtn.setAttribute("aria-label", closeBtn.title);
                closeBtn.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    this.menuDismiss?.();
                    this.menuDismiss = null;
                });
                lbl.appendChild(closeBtn);
            }
            menu.appendChild(lbl);
            appendMediaHint();
            // 预览盒（原文摘要）：原型屏 2 置于动作分区之后（先见动作，预览兜底）；占位降调
            const previewBox = document.createElement("pre");
            previewBox.className = "xlc-menu-preview xlc-menu-preview--muted";
            previewBox.tabIndex = 0;
            if (typeof previewBox.setAttribute === "function") {
                previewBox.setAttribute("role", "region");
                previewBox.setAttribute("aria-label", "原文摘要预览");
            }
            previewBox.textContent = this.deps.t("previewUnavailable");
            void this.deps.preview(entry.id).then((text) => {
                if (text) {
                    previewBox.textContent = text.slice(0, 500);
                    previewBox.classList.remove("xlc-menu-preview--muted");
                }
            }).catch(() => {
                previewBox.textContent = this.deps.t("kernelError", "preview");
            });

            const sec1 = document.createElement("div");
            sec1.className = "xlc-menu-sec";
            if (typeof sec1.setAttribute === "function") {
                sec1.setAttribute("role", "group");
                sec1.setAttribute("aria-label", "主要操作");
            }
            const addAction = (icon: string, label: string, run: () => Promise<unknown>, cls = "xlc-menu-item", destroyBeforeRun = true): void => {
                let btn: HTMLElement;
                btn = this.menuButton(icon, label, cls, async () => {
                    this.actionDispatched = true;
                    const isCopyAction = icon === "⧉" || label.includes("复制") || label.includes("Copy");
                    if (isCopyAction) {
                        try {
                            await run();
                            lvNotify.inline(btn, "已复制");
                            if (destroyBeforeRun && !this.pinWindow) {
                                this.scheduleAutoClose(350);
                            }
                        } catch (err) {
                            this.deps.notify?.("error", toErrorMessage(err));
                        }
                    } else {
                        const execution = run();
                        if (destroyBeforeRun && !this.pinWindow) this.destroy();
                        else {
                            this.menuDismiss?.();
                            this.menuDismiss = null;
                        }
                        try {
                            await execution;
                        } catch (err) {
                            this.deps.notify?.("error", toErrorMessage(err));
                        }
                    }
                });
                sec1.appendChild(btn);
            };
            if (entry.itemType === "blockref") {
                addAction("＋", this.deps.t("insertRef"), () => this.insertTarget
                    ? this.deps.insertToDoc(entry.id, this.insertTarget.docId, this.insertTarget.hPath, undefined, "insert-ref")
                    : this.deps.runAction(entry.id, "insert-ref"));
                addAction("↳", this.deps.t("insertSourceContent"), () => this.insertEntryWithVars(entry, (fills) => this.insertTarget
                    ? this.deps.insertToDoc(entry.id, this.insertTarget.docId, this.insertTarget.hPath, fills, "insert-content")
                    : fills
                        ? this.deps.runActionWithFills(entry.id, "insert-content", fills)
                        : this.deps.runAction(entry.id, "insert-content"), {
                    beforePerform: () => {
                        this.menuDismiss?.();
                        this.menuDismiss = null;
                        if (!this.pinWindow) this.destroy();
                    },
                }), "xlc-menu-item", false);
                addAction("⊞", this.deps.t("insertEmbed"), () => this.insertTarget
                    ? this.deps.insertToDoc(entry.id, this.insertTarget.docId, this.insertTarget.hPath, undefined, "insert-embed")
                    : this.deps.runAction(entry.id, "insert-embed"));
                addAction("⧉", this.deps.t("insertCopy"), () => this.deps.runAction(entry.id, "copy-content"));
            } else {
                // 插入含变量条目同样先弹填充卡（F1）；复制保持模板原样
                addAction("＋", this.deps.t("insert"), () => this.insertEntryWithVars(entry, (fills) => this.runActionFor(entry, fills), {
                    beforePerform: () => {
                        this.menuDismiss?.();
                        this.menuDismiss = null;
                        if (!this.pinWindow) this.destroy();
                    },
                }), "xlc-menu-item", false);
                addAction("⧉", this.deps.t("copy"), () => this.deps.runAction(entry.id, "copy"));
                if (this.deps.lexicon) {
                    const lexiconBridge = this.deps.lexicon.bridge;
                    addAction("📚", "加入词库", async () => {
                        const raw = entry.isOmni ? await this.resolveEntryFullText(entry) : (entry.instantText || entry.content || await this.deps.preview(entry.id));
                        const body = (raw || entry.summary || entry.title || "").trim();
                        if (!body) throw new Error("这个条目没有可加入词库的正文。");
                        const draft: LexiconDraft = {
                            kind: "phrase",
                            title: entry.title || body.slice(0, 30),
                            body,
                            shortcode: entry.shortcode || "",
                            aliases: String(entry.alias || "").split(/[,，、]/).map((item) => item.trim()).filter(Boolean),
                            category: "词库/短语/来自常用",
                            tags: Array.isArray(entry.tags) ? [...entry.tags] : [],
                            status: "approved",
                        };
                        const result = await lexiconBridge.addDrafts([draft]);
                        if (!result.ok) throw new Error(result.message || "加入词库失败，请检查是否重复。");
                        this.deps.notify?.("info", result.added > 0 ? `已加入词库：${draft.title}` : "词库中已有相同标题或别名。");
                    }, "xlc-menu-item", false);
                }
                if ((entry.varCount ?? 0) > 0) {
                    addAction("📄", this.deps.t("copyRawTemplate"), async () => {
                        const raw = await this.deps.preview(entry.id);
                        await this.deps.copyProviderPayload(raw || entry.content || "");
                    });
                }
            }

            // 快捷插入块引用/嵌入块 + 复制块引用语法 (Alt+B / Alt+E / Alt+R)
            const isMobile = this.deps.isMobile();
            const targetBlockId = resolveEntryBlockId(entry);
            if (isBlockId(targetBlockId)) {
                if (entry.itemType !== "blockref") {
                    addAction("((•))", (this.deps.t("insertBlockRef") || "插入为思源块引用") + (isMobile ? "" : " (Alt+B)"), () => this.insertEntryEmbedOrRef(entry, "ref"), "xlc-menu-item", false);
                    addAction("{{•}}", (this.deps.t("insertEmbed") || "插入为思源同步嵌入块") + (isMobile ? "" : " (Alt+E)"), () => this.insertEntryEmbedOrRef(entry, "embed"), "xlc-menu-item", false);
                }
                addAction("((•))", isMobile ? "复制块引用语法" : "复制块引用语法 (Alt+R)", async () => {
                    const anchor = (entry.title || entry.summary || "引用").slice(0, 50).replace(/[\r\n]+/g, " ");
                    const refCode = buildBlockRef(targetBlockId, anchor);
                    await this.deps.copyProviderPayload(refCode);
                }, "xlc-menu-item", !this.pinWindow);
            }

            // 快捷复制清洗纯文本 (Alt+Shift+R)
            addAction("📄", isMobile ? "复制纯文本" : "复制纯文本 (Alt+Shift+R)", async () => {
                const raw = entry.isOmni ? await this.resolveEntryFullText(entry) : await this.deps.preview(entry.id);
                const plain = kramdownToPlainText(raw || entry.summary || "");
                await this.deps.copyProviderPayload(plain);
            }, "xlc-menu-item", !this.pinWindow);
            menu.appendChild(sec1);

            // AI 变换（启用时展示；需要正文出域权限，失败在预览盒诚实提示；
            // 内置五种 + 用户自定义变换（F7）并列）
            if (this.deps.aiEnabled()) {
                const secAi = document.createElement("div");
                secAi.className = "xlc-menu-sec xlc-menu-sec--ai";
                if (typeof secAi.setAttribute === "function") {
                    secAi.setAttribute("role", "group");
                    secAi.setAttribute("aria-label", "AI智能变换");
                }
                const openTransform = (transformLabel: string, run: (signal: AbortSignal) => Promise<{ok: true; text: string} | {ok: false; message: string}>): void => {
                    const gen = ++this.transformSeq; // 代次守卫：慢的旧变换不得覆盖新视图（R138）
                    rebuild(() => buildTransformView(entry.title + " · " + transformLabel, transformLabel));
                    void runTransformView(run, gen, transformLabel);
                };
                for (const kind of TRANSFORM_KINDS) {
                    secAi.appendChild(this.menuButton("✦", this.deps.t(`tf.${kind}`), "xlc-menu-item xlc-menu-item--ai", () => {
                        openTransform(this.deps.t(`tf.${kind}`), async (signal) => this.deps.aiTransform(entry.id, kind, {signal}));
                    }));
                }
                for (const ct of this.deps.listCustomTransforms()) {
                    secAi.appendChild(this.menuButton("✦", ct.name, "xlc-menu-item xlc-menu-item--ai", () => {
                        openTransform(ct.name, async (signal) => this.deps.aiTransformCustom(entry.id, ct.id, {signal}));
                    }));
                }
                menu.appendChild(secAi);
            }

            const sec2 = document.createElement("div");
            sec2.className = "xlc-menu-sec";
            if (typeof sec2.setAttribute === "function") {
                sec2.setAttribute("role", "group");
                sec2.setAttribute("aria-label", "扩展操作");
            }
            let silentTarget: HTMLElement = sec2;
            const addSilent = (icon: string, label: string, run: () => Promise<unknown> | void, cls = "xlc-menu-item", title?: string): HTMLButtonElement => {
                const btn = this.menuButton(icon, label, cls, async () => {
                    // 统一走 menuDismiss：document 监听必须摘除、账目不被错清（此前 menu.remove() 泄漏监听，
                    // 后续 pointerdown 会把焦点从编辑弹窗抢回搜索框，R138）
                    this.menuDismiss?.();
                    this.menuDismiss = null;
                    await run();
                });
                if (title) btn.title = title;
                silentTarget.appendChild(btn);
                return btn;
            };
            if (entry.isOmni) {
                if (entry.id.startsWith("xlc-clip-")) {
                    const table = tsvToMarkdownTable(entry.content || "");
                    if (table) {
                        addSilent("⊞", `转为 Markdown 表格并复制 (${table.rowCount}行×${table.colCount}列)`, async () => {
                            await this.deps.copyProviderPayload(table.result);
                            this.deps.notify?.("info", `已转为 Markdown 表格并复制 (${table.rowCount}行)`);
                        });
                    }
                    if (this.deps.promoteClipboardEntry) {
                        addSilent("⭐", "⭐ 存为常用 (转正为永久片段)", () => {
                            const allEntries = this.getPromoteLibraryEntries();
                            const catSource = allEntries.length > 0 ? allEntries : this.results;
                            const existingCategories = Array.from(new Set(catSource.map((r) => r.category).filter(Boolean)));
                            const lastCategory = this.deps.getFilters().category || "常用";
                            openPromoteClipDialog({
                                t: this.deps.t,
                                entry,
                                categories: existingCategories,
                                defaultCategory: lastCategory,
                                entries: allEntries.length > 0 ? allEntries : this.results,
                                notify: this.deps.notify,
                                onPromote: async (payload) => {
                                    const ok = await this.deps.promoteClipboardEntry!(entry, payload);
                                    if (ok) {
                                        this.capturedOmniIds.add(entry.id);
                                        this.syncPaneActions();
                                        const activeRow = this.dialog?.element.querySelector<HTMLElement>(`[data-xlc-item-id="${entry.id}"]`);
                                        const rowSaveBtn = activeRow?.querySelector<HTMLButtonElement>('[data-xlc-control="item.save-to-common"]');
                                        if (rowSaveBtn) {
                                            rowSaveBtn.textContent = "✓";
                                            rowSaveBtn.disabled = true;
                                            rowSaveBtn.title = "已存为常用";
                                            lvNotify.inline(rowSaveBtn, "已存为常用");
                                        }
                                    }
                                    return ok;
                                },
                            });
                        });
                    } else if (this.deps.createFromOmni) {
                        addSilent("⭐", isMobile ? "一键沉淀为常用语" : "一键沉淀为常用语 (Alt+S)", async () => {
                            const ok = await this.deps.createFromOmni!(entry);
                            if (ok) {
                                this.capturedOmniIds.add(entry.id);
                                this.syncPaneActions();
                                const activeRow = this.dialog?.element.querySelector<HTMLElement>(`[data-xlc-item-id="${entry.id}"]`);
                                const rowSaveBtn = activeRow?.querySelector<HTMLButtonElement>('[data-xlc-control="item.save-to-common"]');
                                if (rowSaveBtn) {
                                    rowSaveBtn.textContent = "✓";
                                    rowSaveBtn.disabled = true;
                                    rowSaveBtn.title = "已沉淀为常用语";
                                }
                            }
                        });
                    }
                    if (this.deps.captureOmniWithForm) {
                        addSilent("✎", "编辑后沉淀为常用语", () => {
                            this.deps.captureOmniWithForm!(entry);
                        });
                    }
                    addSilent("🧹", "清洗格式并复制 (去除断行/零宽符)", async () => {
                        const cleaned = cleanClipboardText(entry.content || "", {mergeSoftBreaks: true});
                        await this.deps.copyProviderPayload(cleaned.cleanedText);
                        this.deps.notify?.("info", `已清洗并复制: ${cleaned.changeDetails.join("、") || "文本已规整"}`);
                    });
                    if (this.deps.captureOmniWithForm) {
                        addSilent("✦", "清洗格式并存为常用语", () => {
                            const cleaned = cleanClipboardText(entry.content || "", {mergeSoftBreaks: true});
                            this.deps.captureOmniWithForm!({...entry, content: cleaned.cleanedText, summary: cleaned.cleanedText.slice(0, 100)});
                        });
                    }
                } else {
                    if (this.deps.openDocBlock) {
                        addSilent("↗", this.deps.t("locateInDoc"), () => {
                            if (!this.pinWindow) this.destroy(true);
                            this.deps.openDocBlock!(resolveEntryBlockId(entry) || entry.id);
                        });
                    }
                    if (this.deps.quickEditBlock) {
                        addSilent("✎", this.deps.t("quickEditBlock"), () => this.deps.quickEditBlock!(resolveEntryBlockId(entry) || entry.id, entry.content || entry.summary || ""));
                    }
                    if (this.deps.captureOmniWithForm) {
                        addSilent("✦", this.deps.t("editAndCapture"), () => this.deps.captureOmniWithForm!(entry));
                    }
                    if (this.deps.createFromOmni) {
                        addSilent("✓", this.deps.t("saveToCommon"), () => this.deps.createFromOmni!(entry));
                    }
                }
            } else {
                const favNow = this.deps.isFavorite(entry.id);
                addSilent(favNow ? "★" : "☆", (this.deps.t(favNow ? "unfavorite" : "favorite")) + (isMobile ? "" : " (Alt+F)"), () => {
                    this.deps.toggleFavorite(entry.id);
                    void this.refreshPreservingPosition().then(() => this.restoreFocusToSearch());
                });
                addSilent("↗", this.deps.t("openSource"), () => {
                    if (!this.pinWindow) this.destroy(true);
                    this.deps.openSource(entry.id);
                });
                if (this.deps.openDocBlock && isBlockId(entry.blockId) && isBlockId(entry.sourceDocId) && entry.sourceDocId !== entry.libraryDocId) {
                    addSilent("📦", "在思源库文档中定位本体块", () => {
                        if (!this.pinWindow) this.destroy(true);
                        this.deps.openDocBlock!(entry.blockId);
                    });
                }
                if (isBlockId(entry.sourceBlockId) && entry.sourceBlockId !== entry.blockId) {
                    if (this.deps.pullFromSource) {
                        addSilent("↻", "从思源来源块拉取最新内容", () => this.deps.pullFromSource!(entry.id));
                    }
                    if (this.deps.pushToSource && entry.itemType !== "blockref") {
                        addSilent("⤴", "将本条内容回写至思源来源块", () => this.deps.pushToSource!(entry.id));
                    }
                }
                addSilent("✎", this.deps.t("edit"), () => this.deps.editItem(entry.id));
                addSilent("⧉", this.deps.t("duplicateItem"), () => this.deps.duplicateItem(entry.id));
                const rawContent = (entry.content || "").trim();
                const targetUrl = entry.url || (/^https?:\/\/\S+$/i.test(rawContent) ? rawContent : "");
                if (targetUrl) {
                    addSilent("🌐", "打开网页外链", async () => {
                        window.open(targetUrl, "_blank", "noopener,noreferrer");
                        this.deps.notify?.("info", "已打开网页外链");
                    });
                    const mdLinkTitle = (entry.title || "链接").replace(/[[\]]/g, "");
                    const mdLink = `[${mdLinkTitle}](${targetUrl})`;
                    addSilent("🔗", `复制为 Markdown 链接: ${mdLinkTitle}`, async () => {
                        await this.deps.copyProviderPayload(mdLink);
                        this.deps.notify?.("info", `已复制 Markdown 链接: ${mdLink}`);
                    });
                }
                addSilent("📦", this.deps.t("copyCompactBundle"), async () => {
                    const raw = entry.content || await this.deps.preview(entry.id) || "";
                    const kramdowns = new Map([[entry.id, raw]]);
                    const shareSanitizer = {mode: "mask" as const, stripLocalPaths: true};
                    const cleanShare = (value: string) => sanitizeTextForExport(value || "", shareSanitizer).text;
                    const itemObj: any = {
                        id: entry.id,
                        blockId: entry.blockId || entry.id,
                        libraryDocId: entry.libraryDocId || "",
                        itemType: entry.itemType,
                        title: cleanShare(entry.title),
                        alias: cleanShare(entry.alias || ""),
                        tags: (entry.tags || []).map(cleanShare),
                        category: cleanShare(entry.category || ""),
                        summary: cleanShare(entry.summary || ""),
                        varCount: entry.varCount || 0,
                        source: {sourceType: "manual"},
                        createdAt: entry.createdAt || Date.now(),
                        updatedAt: entry.updatedAt || Date.now(),
                    };
                    const bundle = buildBundle([itemObj], kramdowns, Date.now(), shareSanitizer);
                    const code = serializeCompactBundle(bundle);
                    await this.deps.copyProviderPayload(code);
                    this.deps.notify?.("info", this.deps.t("copyCompactBundleSuccess"));
                    openShareCardDialog({
                        t: this.deps.t,
                        copyText: (text) => this.deps.copyProviderPayload(text),
                        notify: this.deps.notify,
                    }, itemObj, code);
                });

                // 界面减法（T-0754）：~180 个文本清洗/转换动作收进一个可搜索的「文本工具…」入口，默认不撑长菜单。
                const textToolsPanel = document.createElement("div");
                textToolsPanel.className = "xlc-menu-text-tools-panel";
                textToolsPanel.dataset.xlcControl = "dialog.menu.text-tools-panel";
                textToolsPanel.hidden = true;

                const textToolsSearch = document.createElement("input");
                textToolsSearch.type = "search";
                textToolsSearch.className = "b3-text-field xlc-menu-text-tools-search";
                textToolsSearch.dataset.xlcControl = "dialog.menu.text-tools-search";
                textToolsSearch.placeholder = "搜索文本工具…";
                textToolsSearch.setAttribute("aria-label", "搜索文本工具");
                textToolsSearch.addEventListener("keydown", (ev) => {
                    if (isImeComposing(ev)) {
                        ev.stopPropagation();
                        return;
                    }
                    if (ev.key !== "Escape") ev.stopPropagation();
                });

                const textToolsList = document.createElement("div");
                textToolsList.className = "xlc-menu-text-tools-list";
                textToolsPanel.append(textToolsSearch, textToolsList);

                const textToolsToggleBtn = this.menuButton("🛠", "文本工具…", "xlc-menu-item", () => {
                    const nextOpen = textToolsPanel.hidden;
                    textToolsPanel.hidden = !nextOpen;
                    textToolsToggleBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
                    if (nextOpen) {
                        textToolsSearch.value = "";
                        textToolsList.querySelectorAll<HTMLElement>(".xlc-menu-item").forEach((el) => {
                            el.hidden = false;
                        });
                        textToolsSearch.focus();
                    }
                });
                textToolsToggleBtn.dataset.xlcControl = "dialog.menu.text-tools-toggle";
                textToolsToggleBtn.setAttribute("aria-expanded", "false");
                sec2.appendChild(textToolsToggleBtn);
                sec2.appendChild(textToolsPanel);

                textToolsSearch.addEventListener("input", () => {
                    const kw = textToolsSearch.value.trim().toLowerCase();
                    textToolsList.querySelectorAll<HTMLElement>(".xlc-menu-item").forEach((el) => {
                        const hay = `${el.textContent ?? ""} ${el.title ?? ""}`.toLowerCase();
                        el.hidden = Boolean(kw) && !hay.includes(kw);
                    });
                });

                silentTarget = textToolsList;
                addSilent("✦", "盘古排版 (中英文加空格并复制)", async () => {
                    const raw = entry.content || await this.deps.preview(entry.id) || "";
                    const pangu = formatPanguSpacing(raw);
                    await this.deps.copyProviderPayload(pangu.result);
                    this.deps.notify?.("info", `已执行盘古排版规范化 (${pangu.spacedCount} 处间距调整)`);
                });
                addSilent("📱", "复制为公众号排版 (内联CSS)", async () => {
                    const raw = entry.content || await this.deps.preview(entry.id) || "";
                    const html = renderWechatArticleHtml(raw);
                    const plain = kramdownToPlainText(raw) || raw;
                    const ok = await writeRichClipboard(plain, html);
                    if (ok) {
                        this.deps.notify?.("info", "已复制为微信公众号专属内联排版，可直接粘贴进后台！");
                    } else {
                        await this.deps.copyProviderPayload(raw);
                    }
                });
                const jsonCheck = formatJsonText(entry.content || "");
                if (jsonCheck.formatted) {
                    addSilent("{}", this.deps.t("jsonFormat"), async () => {
                        await this.deps.copyProviderPayload(jsonCheck.result);
                        this.deps.notify?.("info", "已格式化 JSON 并复制到剪贴板");
                    });
                    const compacted = compactJsonText(entry.content || "");
                    if (compacted.compacted) {
                        addSilent("{}", this.deps.t("jsonCompact"), async () => {
                            await this.deps.copyProviderPayload(compacted.result);
                            this.deps.notify?.("info", "已压缩 JSON 并复制到剪贴板");
                        });
                    }
                }
                const urlClean = stripUrlTrackingParams(entry.content || "");
                if (urlClean.cleanedCount > 0) {
                    addSilent("🔗", `清洗 URL 追踪参数并复制 (清理 ${urlClean.cleanedCount} 个)`, async () => {
                        await this.deps.copyProviderPayload(urlClean.result);
                        this.deps.notify?.("info", `已清洗 ${urlClean.cleanedCount} 个 URL 追踪分析参数并复制`);
                    });
                }
                const listCheck = normalizeListFormatting(entry.content || "", "markdown-ol");
                if (listCheck.convertedCount > 0) {
                    addSilent("☰", "规整为标准序号列表 (1. 2. 3.)", async () => {
                        await this.deps.copyProviderPayload(listCheck.result);
                        this.deps.notify?.("info", `已规整 ${listCheck.convertedCount} 行列表并复制`);
                    });
                    const circledCheck = normalizeListFormatting(entry.content || "", "chinese-circled");
                    addSilent("①", "规整为带圈序号列表 (①②③)", async () => {
                        await this.deps.copyProviderPayload(circledCheck.result);
                        this.deps.notify?.("info", "已转为带圈序号列表并复制");
                    });
                }
                const dedupeRes = deduplicateLines(entry.content || "");
                if (dedupeRes.removedCount > 0) {
                    addSilent("✂", `消除重复行并复制 (剔除 ${dedupeRes.removedCount} 处重复)`, async () => {
                        await this.deps.copyProviderPayload(dedupeRes.result);
                        this.deps.notify?.("info", `已消除 ${dedupeRes.removedCount} 处重复行并复制`);
                    });
                }
                const compactRes = compactWhitespaceAndLines(entry.content || "", true);
                if (compactRes.trimmedLines > 0 || (entry.content && compactRes.result !== entry.content.trim())) {
                    addSilent("🧹", "压缩空行与缩进并复制", async () => {
                        await this.deps.copyProviderPayload(compactRes.result);
                        this.deps.notify?.("info", "已压缩多余空行与缩进并复制");
                    });
                }
                const contentText = (entry.content || "").trim();
                if (contentText && !contentText.includes("\n") && /[a-zA-Z]/.test(contentText) && contentText.length <= 120) {
                    const camel = transformCase(contentText, "camel");
                    if (camel && camel !== contentText) {
                        addSilent("🔤", `转驼峰 (camelCase) 并复制: ${camel}`, async () => {
                            await this.deps.copyProviderPayload(camel);
                            this.deps.notify?.("info", `已转驼峰并复制: ${camel}`);
                        });
                    }
                    const snake = transformCase(contentText, "snake");
                    if (snake && snake !== contentText) {
                        addSilent("🔤", `转下划线 (snake_case) 并复制: ${snake}`, async () => {
                            await this.deps.copyProviderPayload(snake);
                            this.deps.notify?.("info", `已转下划线并复制: ${snake}`);
                        });
                    }
                }
                if (contentText && !contentText.includes("\n") && /[+\-*/%^]/.test(contentText) && /\d/.test(contentText)) {
                    const calcVal = evaluateMathExpression(contentText);
                    if (calcVal !== null && calcVal !== contentText) {
                        addSilent("🧮", `算式求值并复制 (= ${calcVal})`, async () => {
                            await this.deps.copyProviderPayload(calcVal);
                            this.deps.notify?.("info", `已计算并复制结果: ${calcVal}`);
                        });
                    }
                }
                const halfRes = convertWidth(entry.content || "", "to-half");
                if (halfRes.convertedCount > 0) {
                    addSilent("🔤", `全角转半角并复制 (规整 ${halfRes.convertedCount} 处)`, async () => {
                        await this.deps.copyProviderPayload(halfRes.result);
                        this.deps.notify?.("info", `已转换 ${halfRes.convertedCount} 处全角字符为半角并复制`);
                    });
                }
                if (entry.content && entry.content.trim()) {
                    addSilent(">", "切换 Markdown 引用 (>) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const toggled = toggleMarkdownBlockquote(raw);
                        await this.deps.copyProviderPayload(toggled.result);
                        this.deps.notify?.("info", toggled.isWrapped ? "已添加 Markdown 引用语法并复制" : "已解开 Markdown 引用语法并复制");
                    });
                }
                if (contentText && contentText.length <= 500 && !contentText.includes("\n")) {
                    addSilent("🔒", "Base64 编码并复制", async () => {
                        const b64 = encodeBase64(contentText);
                        await this.deps.copyProviderPayload(b64);
                        this.deps.notify?.("info", "已生成 Base64 编码并复制到剪贴板");
                    });
                    const b64Dec = decodeBase64(contentText);
                    if (b64Dec.ok && b64Dec.result !== contentText && b64Dec.result.length > 0) {
                        addSilent("🔓", `Base64 解码并复制: ${b64Dec.result.slice(0, 30)}`, async () => {
                            await this.deps.copyProviderPayload(b64Dec.result);
                            this.deps.notify?.("info", "已解码 Base64 文本并复制");
                        });
                    }
                    const urlEnc = encodeUrlText(contentText, true);
                    if (urlEnc !== contentText) {
                        addSilent("🔗", "URL 组件编码并复制", async () => {
                            await this.deps.copyProviderPayload(urlEnc);
                            this.deps.notify?.("info", "已进行 URL 编码并复制");
                        });
                    }
                    if (contentText.includes("%")) {
                        const urlDec = decodeUrlText(contentText, true);
                        if (urlDec.ok && urlDec.result !== contentText) {
                            addSilent("🔗", `URL 解码并复制: ${urlDec.result.slice(0, 30)}`, async () => {
                                await this.deps.copyProviderPayload(urlDec.result);
                                this.deps.notify?.("info", "已进行 URL 解码并复制");
                            });
                        }
                    }
                }
                if (entry.content && entry.content.includes("|") && entry.content.includes("\n")) {
                    const tableCheck = formatMarkdownTable(entry.content);
                    if (tableCheck.isTable && tableCheck.result !== entry.content.trim()) {
                        addSilent("⊞", `规整对齐 Markdown 表格 (${tableCheck.rowCount}行${tableCheck.colCount}列)`, async () => {
                            await this.deps.copyProviderPayload(tableCheck.result);
                            this.deps.notify?.("info", `已规整对齐 ${tableCheck.rowCount} 行 Markdown 表格并复制`);
                        });
                    }
                }
                if (contentText && (contentText.includes("<") || contentText.includes(">") || contentText.includes("&"))) {
                    if (/&(?:amp|lt|gt|quot|#39);/i.test(contentText)) {
                        const unescaped = unescapeHtmlEntities(contentText);
                        if (unescaped !== contentText) {
                            addSilent("✦", "还原 HTML 实体并复制", async () => {
                                await this.deps.copyProviderPayload(unescaped);
                                this.deps.notify?.("info", "已还原 HTML 实体并复制");
                            });
                        }
                    } else {
                        const escaped = escapeHtmlEntities(contentText);
                        if (escaped !== contentText) {
                            addSilent("✦", "转义 HTML 实体并复制", async () => {
                                await this.deps.copyProviderPayload(escaped);
                                this.deps.notify?.("info", "已转义 HTML 实体并复制");
                            });
                        }
                    }
                }
                if (entry.content && /[-*+]\s+\[[ xX]\]/.test(entry.content)) {
                    addSilent("☐", "全部重置待办状态 (- [ ]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = toggleMarkdownTaskStatus(raw, "uncheck-all");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已重置 ${res.changedCount} 项待办状态并复制`);
                    });
                    addSilent("☑", "全部完成待办状态 (- [x]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = toggleMarkdownTaskStatus(raw, "check-all");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已完成 ${res.changedCount} 项待办状态并复制`);
                    });
                }
                if (entry.content && entry.content.includes("\n") && (entry.content.includes(",") || entry.content.includes("\t") || entry.content.includes(";"))) {
                    const csvCheck = csvToJson(entry.content);
                    if (csvCheck.ok && csvCheck.count > 0) {
                        addSilent("{}", `转为 JSON 数组并复制 (${csvCheck.count}条记录)`, async () => {
                            await this.deps.copyProviderPayload(csvCheck.result);
                            this.deps.notify?.("info", `已转换 ${csvCheck.count} 条表格记录为 JSON 数组并复制`);
                        });
                    }
                }
                if (entry.content && (/\]\([a-zA-Z0-9+.-]+:[^)]+\)/.test(entry.content) || /https?:\/\//.test(entry.content))) {
                    addSilent("🔗", "提取链接清单并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const linksRes = extractMarkdownLinks(raw, {outputFormat: "list"});
                        if (linksRes.count > 0) {
                            await this.deps.copyProviderPayload(linksRes.result);
                            this.deps.notify?.("info", `已提取 ${linksRes.count} 个链接清单并复制`);
                        } else {
                            this.deps.notify?.("info", "未检测到有效链接");
                        }
                    });
                }
                if (entry.content && entry.content.trim()) {
                    addSilent("#", "计算散列指纹 (FNV-1a) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const hash = generateTextHash(raw, "fnv1a");
                        if (hash) {
                            await this.deps.copyProviderPayload(hash);
                            this.deps.notify?.("info", `已计算散列指纹 ${hash} 并复制`);
                        }
                    });
                }
                if (entry.content && entry.content.includes("\n")) {
                    addSilent("🔤", "英文标题大小写规整 (Title Case) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = titleCaseLines(raw, {style: "title"});
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", "已规整英文标题大小写并复制");
                    });
                    addSilent("↕", "多行倒序 (Reverse Lines) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const reversed = reverseLines(raw);
                        await this.deps.copyProviderPayload(reversed);
                        this.deps.notify?.("info", "已反转多行文本顺序并复制");
                    });
                    addSilent("🔢", "批量编号多行文本 (1. 2. ) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const numbered = numberLines(raw, {format: "decimal"});
                        await this.deps.copyProviderPayload(numbered.result);
                        this.deps.notify?.("info", `已为 ${numbered.numberedCount} 行添加编号并复制`);
                    });
                    addSilent("📏", "按行长度升序排列并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sorted = sortLinesByLength(raw, {descending: false});
                        await this.deps.copyProviderPayload(sorted);
                        this.deps.notify?.("info", "已按行长度升序排列并复制");
                    });
                    addSilent("🧹", "行首尾空白修剪并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = trimLinesAdvanced(raw);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已修剪行首尾空白并复制`);
                    });
                    addSilent("✂", "剥离列表/引用前缀并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = stripAffixes(raw, {prefix: "list"});
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已剥离 ${res.strippedCount} 处列表前缀并复制`);
                    });
                    addSilent("🔗", "多行合并为逗号行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const joined = joinLinesWithDelimiter(raw, ", ");
                        await this.deps.copyProviderPayload(joined);
                        this.deps.notify?.("info", "已合并多行为逗号分隔单行并复制");
                    });
                    addSilent("🔀", "随机打乱行顺序 (Shuffle Lines) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const shuffled = shuffleLines(raw);
                        await this.deps.copyProviderPayload(shuffled);
                        this.deps.notify?.("info", "已随机打乱多行文本顺序并复制");
                    });
                    addSilent("🔍", "过滤非空非注释行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterLines(raw, /^\s*[^#\/\s]/);
                        await this.deps.copyProviderPayload(filtered.result);
                        this.deps.notify?.("info", `已保留 ${filtered.matchedCount} 行有效正文并复制`);
                    });
                    addSilent("📐", "多行等宽对齐排版并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const padded = padLines(raw, {align: "left"});
                        await this.deps.copyProviderPayload(padded);
                        this.deps.notify?.("info", "已等宽对齐排版多行并复制");
                    });
                    if (entry.content.includes("\n\n")) {
                        addSilent("🧹", "折叠多余连续空行并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const res = compactBlankLines(raw, {maxConsecutive: 1});
                            await this.deps.copyProviderPayload(res.result);
                            this.deps.notify?.("info", `已压缩 ${res.collapsedCount} 个多余空行并复制`);
                        });
                    }
                    addSilent("🔄", "多行双边双引号包裹并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const surrounded = surroundEachLine(raw, '"');
                        await this.deps.copyProviderPayload(surrounded);
                        this.deps.notify?.("info", "已双边包裹多行并复制");
                    });
                    if (entry.content.startsWith("  ") || entry.content.includes("\n  ")) {
                        addSilent("⇥", "缩进转换 (空格转Tab) 并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const converted = convertIndentation(raw, "spaces-to-tabs", 4);
                            await this.deps.copyProviderPayload(converted);
                            this.deps.notify?.("info", "已将空格缩进转换为制表符并复制");
                        });
                    }
                    if (/\d+/.test(entry.content)) {
                        addSilent("🧮", "多行数值求和与统计并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const summary = sumNumericLines(raw);
                            await this.deps.copyProviderPayload(summary.result);
                            this.deps.notify?.("info", `数值汇总：${summary.result}`);
                        });
                    }
                    if (entry.content.includes(" ") || entry.content.includes("\t") || entry.content.includes(",")) {
                        addSilent("📑", "提取多行第 1 列并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const col1 = extractColumnFromLines(raw, 1);
                            await this.deps.copyProviderPayload(col1);
                            this.deps.notify?.("info", "已提取多行第 1 列数据并复制");
                        });
                        addSilent("🔄", "多行多列表格行列转置并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const transposed = transposeMatrixText(raw);
                            await this.deps.copyProviderPayload(transposed);
                            this.deps.notify?.("info", "已行列转置并复制");
                        });
                    }
                    addSilent("🔍", "与当前条目草稿进行行级比对并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const diff = diffLinesQuick(raw, raw.trim());
                        await this.deps.copyProviderPayload(diff.diffResult);
                        this.deps.notify?.("info", `已生成行级比对结果 (${diff.unchangedCount}行一致)`);
                    });
                    if (entry.content.split("\n").filter(Boolean).length >= 2) {
                        addSilent("🔗", "前半段与后半段多行两两配对并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const lines = raw.split("\n").filter(Boolean);
                            const half = Math.ceil(lines.length / 2);
                            const firstHalf = lines.slice(0, half).join("\n");
                            const secondHalf = lines.slice(half).join("\n");
                            const zipped = zipLines(firstHalf, secondHalf, {separator: ": "});
                            await this.deps.copyProviderPayload(zipped);
                            this.deps.notify?.("info", "已配对合并两段列表并复制");
                        });
                    }
                    if (entry.content.includes("---")) {
                        const parts = entry.content.split(/\n\s*---\s*\n/);
                        if (parts.length >= 2) {
                            addSilent("⊖", "前后两段列表多行求差集 (A - B) 并复制", async () => {
                                const raw = entry.content || await this.deps.preview(entry.id) || "";
                                const [pA, pB] = raw.split(/\n\s*---\s*\n/);
                                const res = setOperationsOnLines(pA || "", pB || "", "difference");
                                await this.deps.copyProviderPayload(res);
                                this.deps.notify?.("info", "已计算两段差集 (A - B) 并复制");
                            });
                            addSilent("∪", "前后两段列表多行求并集 (A ∪ B) 并复制", async () => {
                                const raw = entry.content || await this.deps.preview(entry.id) || "";
                                const [pA, pB] = raw.split(/\n\s*---\s*\n/);
                                const res = setOperationsOnLines(pA || "", pB || "", "union");
                                await this.deps.copyProviderPayload(res);
                                this.deps.notify?.("info", "已合并两段并集去重 (A ∪ B) 并复制");
                            });
                            addSilent("🔀", "前后两段列表多行交替穿插合并并复制", async () => {
                                const raw = entry.content || await this.deps.preview(entry.id) || "";
                                const [pA, pB] = raw.split(/\n\s*---\s*\n/);
                                const res = interleaveLines(pA || "", pB || "");
                                await this.deps.copyProviderPayload(res);
                                this.deps.notify?.("info", "已交替穿插合并两段列表并复制");
                            });
                        }
                    }
                }
                if (entry.content && (/(get_|set_|is_|has_)/i.test(entry.content) || /(_id|_ids|Dto|DTO|VO|Vo)\b/.test(entry.content))) {
                    addSilent("✂", "批量剥离常见代码词缀 (get_/is_/_id/Dto) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = stripAffixWords(raw, {
                            prefix: /^(get_|set_|is_|has_)/i,
                            suffix: /(_id|_ids|Dto|DTO|VO|Vo)$/,
                        });
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已剥离常见变量词缀并复制");
                    });
                }
                if (entry.content && /^(0x[0-9a-fA-F]+|\d+|0b[01]+)$/.test(entry.content.trim())) {
                    const trimmed = entry.content.trim();
                    if (/^\d+$/.test(trimmed)) {
                        addSilent("🔢", "数值转十六进制 (DEC→HEX) 并复制", async () => {
                            const res = convertRadix(trimmed, 10, 16, {prefix: true, uppercase: true});
                            await this.deps.copyProviderPayload(res);
                            this.deps.notify?.("info", `已转换十六进制：${res}`);
                        });
                        addSilent("🔢", "数值转二进制 (DEC→BIN) 并复制", async () => {
                            const res = convertRadix(trimmed, 10, 2, {prefix: true});
                            await this.deps.copyProviderPayload(res);
                            this.deps.notify?.("info", `已转换二进制：${res}`);
                        });
                    } else if (trimmed.startsWith("0x") || /^[0-9a-fA-F]+$/.test(trimmed)) {
                        addSilent("🔢", "十六进制转十进制 (HEX→DEC) 并复制", async () => {
                            const res = convertRadix(trimmed, 16, 10);
                            await this.deps.copyProviderPayload(res);
                            this.deps.notify?.("info", `已转换十进制：${res}`);
                        });
                    }
                }
                if (entry.content && entry.content.includes("\n") && (entry.content.includes("\t") || entry.content.includes(",") || entry.content.includes("|"))) {
                    addSilent("📊", "按第 1 列对多行数据排序并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sorted = sortLinesByColumn(raw, 1);
                        await this.deps.copyProviderPayload(sorted);
                        this.deps.notify?.("info", "已按第 1 列排序多行并复制");
                    });
                    addSilent("📊", "按第 2 列数值/字典序对多行排序并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sorted = sortLinesByColumn(raw, 2, {numeric: true});
                        await this.deps.copyProviderPayload(sorted);
                        this.deps.notify?.("info", "已按第 2 列排序多行并复制");
                    });
                }
                if (entry.content && !entry.content.includes("\n") && entry.content.includes("&") && entry.content.includes("=")) {
                    addSilent("🔑", "解析 URL 查询串为换行键值对并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const kv = parseKeyValuePairs(raw);
                        const formatted = Object.entries(kv).map(([k, v]) => `${k}: ${v}`).join("\n");
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", `已解析 ${Object.keys(kv).length} 个键值对并复制`);
                    });
                }
                if (entry.content && /^\d{4}-\d{2}-\d{2}$/.test(entry.content.trim())) {
                    addSilent("📅", "重构日期为中文格式 (YYYY年MM月DD日) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = formatByRegexGroups(raw.trim(), /(\d{4})-(\d{2})-(\d{2})/, "$1年$2月$3日");
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", `已格式化日期：${formatted}`);
                    });
                }
                if (entry.content && (entry.content.includes('"') || entry.content.includes("'") || entry.content.includes("“") || entry.content.includes("「"))) {
                    addSilent("“”", "规范化引号为中文弯引号 (“”) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = normalizeSmartQuotes(raw, "curly");
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", "已统一引号为中文规范弯引号并复制");
                    });
                    addSilent("「」", "规范化引号为直角引号 (「」) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = normalizeSmartQuotes(raw, "corner");
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", "已统一引号为直角引号并复制");
                    });
                }
                if (entry.content && ((entry.content.includes("{") && entry.content.includes(":")) || (entry.content.includes("=") && entry.content.includes("\n")))) {
                    addSilent("🔤", "转换属性键名为驼峰命名 (camelCase) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = convertObjectKeysCase(raw, "camel");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已转换属性键名为驼峰并复制");
                    });
                    addSilent("🔤", "转换属性键名为蛇形命名 (snake_case) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = convertObjectKeysCase(raw, "snake");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已转换属性键名为下划线并复制");
                    });
                }
                if (entry.content && /^(\s*#{1,6}\s+)/m.test(entry.content)) {
                    addSilent("📑", "标题层级批量降一级 (H1->H2) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = shiftMarkdownHeadings(raw, 1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已降级 ${res.shiftedCount} 处标题并复制`);
                    });
                    addSilent("📑", "标题层级批量升一级 (H2->H1) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = shiftMarkdownHeadings(raw, -1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已升级 ${res.shiftedCount} 处标题并复制`);
                    });
                }
                if (entry.content && entry.content.includes("\n")) {
                    addSilent("🔤", "每行补齐单引号与逗号 ('...',) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = ensureLineAffixes(raw, {prefix: "'", suffix: "',"});
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已为每行补齐单引号与逗号并复制");
                    });
                    addSilent("💬", "批量切换代码行注释 (//) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = toggleLineComments(raw, "// ");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", res.mode === "comment" ? `已添加注释 (${res.changedLines}行)` : `已移除注释 (${res.changedLines}行)`);
                    });
                    addSilent("➡️", "多行整体增加 2 空格缩进并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const indented = indentLines(raw, 2);
                        await this.deps.copyProviderPayload(indented);
                        this.deps.notify?.("info", "已多行整体缩进 2 空格并复制");
                    });
                    addSilent("⬅️", "多行整体反向减少 2 空格缩进并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const outdented = outdentLines(raw, 2);
                        await this.deps.copyProviderPayload(outdented);
                        this.deps.notify?.("info", "已多行整体减缩进 2 空格并复制");
                    });
                    addSilent("📑", "为多行文本每行行首补齐项目符号 (- ) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = regexReplaceMultiline(raw, "^(?!$)", "- ");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已为每行行首补齐项目符号并复制");
                    });
                    addSilent("💬", "引用层级批量升一级 (> -> >>) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = shiftMarkdownBlockquotes(raw, 1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已升高 ${res.shiftedCount} 行引用层级并复制`);
                    });
                    addSilent("💬", "引用层级批量降一级 (>> -> >) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = shiftMarkdownBlockquotes(raw, -1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已降低 ${res.shiftedCount} 行引用层级并复制`);
                    });
                    if (entry.content.includes(",") || entry.content.includes(":") || entry.content.includes(";")) {
                        addSilent("📐", "按分隔符等宽对齐多列并复制", async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const delim = raw.includes(",") ? "," : (raw.includes(":") ? ":" : ";");
                            const aligned = alignDelimitedColumns(raw, delim);
                            await this.deps.copyProviderPayload(aligned);
                            this.deps.notify?.("info", "已等宽对齐各列并复制");
                        });
                    }
                }
                if (entry.content && entry.content.includes("|") && entry.content.includes("\n") && (entry.content.includes("-|-") || entry.content.includes("---|---"))) {
                    addSilent("⊞", "Markdown 表格按第 1 列排除空值行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterMarkdownTable(raw, 1, (v) => v.trim().length > 0);
                        await this.deps.copyProviderPayload(filtered);
                        this.deps.notify?.("info", "已过滤表格空值行并复制");
                    });
                }
                if (entry.content && !entry.content.includes("\n") && (entry.content.includes("@") || /^\d{11}$/.test(entry.content.trim()) || /^https?:\/\//.test(entry.content.trim()))) {
                    const trimmed = entry.content.trim();
                    const type = trimmed.includes("@") ? "email" : (/^\d{11}$/.test(trimmed) ? "phone" : "url");
                    const valid = validateFormat(trimmed, type);
                    addSilent(valid ? "✅" : "❌", `校验是否为合法 ${type} (${valid ? "合法" : "非法"}) 并复制`, async () => {
                        await this.deps.copyProviderPayload(String(valid));
                        this.deps.notify?.("info", `${type} 格式校验结果: ${valid ? "规范合法" : "格式非法"}`);
                    });
                }
                if (entry.content && (entry.content.includes(":") || entry.content.includes("：") || entry.content.includes("->") || entry.content.includes(","))) {
                    addSilent("🔄", "对调每行前后两部分位置并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const swapped = swapLineParts(raw);
                        await this.deps.copyProviderPayload(swapped);
                        this.deps.notify?.("info", "已对调行前后部分并复制");
                    });
                }
                if (entry.content && !entry.content.includes("\n") && (entry.content.includes("/") || entry.content.includes("\\")) && entry.content.includes(".")) {
                    addSilent("📁", "提取路径文件名与基本名并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const parts = parsePathParts(raw);
                        const res = `${parts.filename} (基本名: ${parts.stem}, 扩展名: ${parts.ext})`;
                        await this.deps.copyProviderPayload(parts.filename);
                        this.deps.notify?.("info", `提取文件信息：${res}`);
                    });
                }
                if (entry.content && (entry.content.includes("(") || entry.content.includes("[") || entry.content.includes("{") || entry.content.includes("《") || entry.content.includes("「"))) {
                    addSilent("🔍", "检测标点与括号闭合平衡性", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = checkBracketsBalance(raw);
                        if (res.isBalanced) {
                            this.deps.notify?.("info", "✓ 括号配对完全闭合平衡");
                        } else {
                            this.deps.notify?.("error", `⚠ 括号未闭合: ${res.errorSummary}`);
                        }
                    });
                }
                if (entry.content && (entry.content.includes("{") && entry.content.includes("}")) && entry.content.includes("---")) {
                    addSilent("📑", "按 --- 分割渲染变量模板并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const [tpl, data] = raw.split(/\n\s*---\s*\n/);
                        const res = renderSimpleTemplate(tpl || "", data || "");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已完成模板变量渲染并复制");
                    });
                }
                if (entry.content && entry.content.includes("\n") && entry.content.split("\n").filter(Boolean).length >= 3) {
                    addSilent("📊", "统计多行频次去重并按热度排序复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = deduplicateWithCount(raw, {sortByCount: true, formatTemplate: "{line} (出现 {count} 次)"});
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已统计多行出现频次并排序复制");
                    });
                }
                if (entry.content && (entry.content.includes("，") || entry.content.includes("。") || entry.content.includes(",") || entry.content.includes("."))) {
                    addSilent("🀄", "中英混排自适应标点纠错并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = normalizePunctuationAdaptive(raw);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已自适应规范 ${res.convertedCount} 处标点符号并复制`);
                    });
                }
                if (entry.content && /[a-zA-Z]/.test(entry.content)) {
                    addSilent("🔒", "ROT13 对称可逆混淆/解密并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const obfuscated = obfuscateText(raw, "rot13");
                        await this.deps.copyProviderPayload(obfuscated);
                        this.deps.notify?.("info", "已完成 ROT13 混淆/还原并复制");
                    });
                }
                if (entry.content && entry.content.length > 10) {
                    const codeInfo = detectCodeLanguage(entry.content);
                    if (codeInfo.isCode) {
                        addSilent("💻", `包装为 ${codeInfo.language} 代码块并复制`, async () => {
                            const raw = entry.content || await this.deps.preview(entry.id) || "";
                            const wrapped = `\`\`\`${codeInfo.language}\n${raw}\n\`\`\``;
                            await this.deps.copyProviderPayload(wrapped);
                            this.deps.notify?.("info", `已识别为 ${codeInfo.language} 并生成代码块复制`);
                        });
                    }
                }
                if (entry.content && !entry.content.includes("\n") && entry.content.includes(" ")) {
                    addSilent("🔀", "随机打乱句子单词顺序 (洗牌) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const scrambled = scrambleText(raw, "words");
                        await this.deps.copyProviderPayload(scrambled);
                        this.deps.notify?.("info", "已打乱句子单词顺序并复制");
                    });
                }
                if (entry.content && (/[！？!?~～]{2,}/.test(entry.content) || /[.。]{3,}/.test(entry.content))) {
                    addSilent("🧹", "压缩冗余连续重复标点并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = compactRepeatedCharacters(raw, 1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已压缩 ${res.compressedCount} 处冗余重复标点并复制`);
                    });
                }
                if (entry.content && !entry.content.includes("\n") && entry.content.length > 0) {
                    addSilent("🔏", "计算 CRC32 校验和并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const checksum = calculateChecksum(raw.trim(), "crc32");
                        await this.deps.copyProviderPayload(checksum);
                        this.deps.notify?.("info", `CRC32 校验和：${checksum}`);
                    });
                }
                if (entry.content && (entry.content.includes("//") || entry.content.includes("/*") || entry.content.includes("#"))) {
                    addSilent("🧹", "剥离代码单行与块级注释并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = stripCodeComments(raw);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已剥离 ${res.removedCount} 处注释并复制`);
                    });
                }
                if (entry.content && entry.content.includes("\n") && (/\[[A-Z0-9_-]+\]/m.test(entry.content) || /^[A-Za-z0-9_\u4e00-\u9fa5]+\s*[:：]/m.test(entry.content))) {
                    addSilent("📑", "按前缀模式分组聚合多行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = groupLinesByPattern(raw);
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已按前缀分组聚合多行并复制");
                    });
                }
                if (entry.content && /^\s*(?:(?:\*[\s]*){3,}|(?:-[\s]*){3,}|(?:_[\s]*){3,})\s*$/m.test(entry.content)) {
                    addSilent("📏", "规范化分割线 (防误伤标题) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = normalizeHorizontalRules(raw, "---");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已规范化 ${res.normalizedCount} 处水平分割线并复制`);
                    });
                }
                if (entry.content && entry.content.includes("|") && /\|?\s*[-:]+\s*\|/.test(entry.content)) {
                    addSilent("📊", "批量转换表格列居中对齐并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const aligned = alignMarkdownTableColumns(raw, "center");
                        await this.deps.copyProviderPayload(aligned);
                        this.deps.notify?.("info", "已批量设置表格列居中对齐并复制");
                    });
                    addSilent("📊", "批量转换表格列靠右对齐并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const aligned = alignMarkdownTableColumns(raw, "right");
                        await this.deps.copyProviderPayload(aligned);
                        this.deps.notify?.("info", "已批量设置表格列靠右对齐并复制");
                    });
                    addSilent("📊", "转换 Markdown 表格为 CSV 格式并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const csv = markdownTableToDelimited(raw, "csv");
                        await this.deps.copyProviderPayload(csv);
                        this.deps.notify?.("info", "已将表格导出为标准 CSV 格式并复制");
                    });
                }
                if (entry.content && (entry.content.includes("\u00A0") || /[ \t]+$/m.test(entry.content) || entry.content.includes("\r"))) {
                    addSilent("🧼", "清理行尾空格与 NBSP 隐形空格并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = sanitizeLineEndingsAndSpaces(raw);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已清洗 ${res.fixedCount} 处隐形与多余空白并复制`);
                    });
                }
                if (entry.content && (entry.content.includes("_") || /[a-z][A-Z]/.test(entry.content))) {
                    addSilent("🐫", "变量命名法转驼峰 (camelCase) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertIdentifierNamingStyle(raw, "camel");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已将变量名转换为驼峰式并复制");
                    });
                    addSilent("🐍", "变量命名法转下划线 (snake_case) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertIdentifierNamingStyle(raw, "snake");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已将变量名转换为下划线并复制");
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.length < 50 && !entry.content.includes("\n")) {
                    addSilent("📏", "定长宽度补齐至 20 字符并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const padded = padOrTruncate(raw, 20);
                        await this.deps.copyProviderPayload(padded);
                        this.deps.notify?.("info", "已定长补齐并复制");
                    });
                }
                if (entry.content && /^\s*(\d+)\s*(?:[~-]|至|\.\.)\s*(\d+)\s*$/m.test(entry.content)) {
                    addSilent("🔢", "根据数字区间生成序列清单并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const match = raw.match(/^\s*(\d+)\s*(?:[~-]|至|\.\.)\s*(\d+)\s*$/m);
                        if (match) {
                            const seq = generateNumericSequence(parseInt(match[1]!, 10), parseInt(match[2]!, 10));
                            await this.deps.copyProviderPayload(seq);
                            this.deps.notify?.("info", "已生成数字区间序列并复制");
                        }
                    });
                }
                if (entry.content && (/^\s*[-*+]\s+/m.test(entry.content) || /^\s*\d+[.)]\s+/m.test(entry.content))) {
                    addSilent("🔢", "转换为有序数字列表 (1. 2. 3.) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertListStyle(raw, "ordered");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已转换为有序列表并复制");
                    });
                    addSilent("•", "转换为无序圆点列表 (- ) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertListStyle(raw, "unordered");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已转换为无序列表并复制");
                    });
                }
                if (entry.content && /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/m.test(entry.content)) {
                    addSilent("📋", "仅提取未完成待办事项 (- [ ]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterTaskItems(raw, "pending");
                        await this.deps.copyProviderPayload(filtered);
                        this.deps.notify?.("info", "已筛选未完成待办并复制");
                    });
                    addSilent("✅", "仅提取已完成待办事项 (- [x]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterTaskItems(raw, "completed");
                        await this.deps.copyProviderPayload(filtered);
                        this.deps.notify?.("info", "已筛选已完成待办并复制");
                    });
                }
                if (entry.content && entry.content.length > 0) {
                    addSilent("🏷", "计算 8 位轻量指纹 (Fingerprint) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const hash = generateShortHash(raw, 8);
                        await this.deps.copyProviderPayload(hash);
                        this.deps.notify?.("info", `指纹：${hash} (已复制)`);
                    });
                }
                if (entry.content && /^\s*\d+[.)]\s+/m.test(entry.content)) {
                    addSilent("🔢", "重新按序重整列表编号 (1, 2, 3...) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const renumbered = renumberOrderedList(raw);
                        await this.deps.copyProviderPayload(renumbered);
                        this.deps.notify?.("info", "已重整有序列表编号并复制");
                    });
                }
                if (entry.content && entry.content.includes("\n") && entry.content.includes("//")) {
                    addSilent("🔍", "仅保留以 // 开头的注释行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterLinesByAffix(raw, "//", "prefix");
                        await this.deps.copyProviderPayload(filtered);
                        this.deps.notify?.("info", "已筛选前缀匹配行并复制");
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.length < 20) {
                    addSilent("🎨", "生成随机 HEX 颜色值并复制", async () => {
                        const color = generateRandomColor("hex", {tone: "vibrant"});
                        await this.deps.copyProviderPayload(color);
                        this.deps.notify?.("info", `随机颜色：${color} (已复制)`);
                    });
                }
                if (entry.content && /\[([^\]]+)\]\(([^)]+)\)/.test(entry.content)) {
                    addSilent("🔗", "提取所有 Markdown 链接 URL 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const urls = convertMarkdownLinks(raw, "bare_url");
                        await this.deps.copyProviderPayload(urls);
                        this.deps.notify?.("info", "已提取链接目标 URL 并复制");
                    });
                    addSilent("🔗", "剥离链接保留纯文本标题并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stripped = convertMarkdownLinks(raw, "strip");
                        await this.deps.copyProviderPayload(stripped);
                        this.deps.notify?.("info", "已剥离链接标记并复制");
                    });
                }
                if (entry.content && entry.content.length > 200) {
                    addSilent("✂", "截断至 255 字节上限 (防超长截断) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const truncated = truncateByBytes(raw, 255, {ellipsis: true});
                        await this.deps.copyProviderPayload(truncated);
                        this.deps.notify?.("info", "已按 255 字节安全截断并复制");
                    });
                }
                if (entry.content && (entry.content.includes("，") || entry.content.includes("。") || entry.content.includes(","))) {
                    addSilent("🔤", "规整中英标点空格排版并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = formatPunctuationSpacing(raw);
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", "已规整中英标点空格排版并复制");
                    });
                }
                if (entry.content && entry.content.includes("|") && /\|?\s*[-:]+\s*\|/.test(entry.content)) {
                    addSilent("📋", "转换 Markdown 表格为 YAML 键值对并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const yaml = markdownTableToKeyValue(raw, {format: "yaml"});
                        await this.deps.copyProviderPayload(yaml);
                        this.deps.notify?.("info", "已转换为 YAML 键值对并复制");
                    });
                }
                if (entry.content && /[\u4e00-\u9fa5]/.test(entry.content)) {
                    addSilent("🔤", "提取汉字拼音首字母缩写并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const initials = extractChinesePinyinInitials(raw);
                        await this.deps.copyProviderPayload(initials);
                        this.deps.notify?.("info", `拼音首字母：${initials} (已复制)`);
                    });
                }
                if (entry.content && (/\n\s*\n\s*\n/.test(entry.content) || /^\s*\n|\n\s*$/.test(entry.content))) {
                    addSilent("🧹", "严格压缩多余空行并修剪首尾并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = normalizeBlankLinesStrict(raw, 1);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已压缩 ${res.cleanedLines} 处多余空行并复制`);
                    });
                }
                if (entry.content && (entry.content.includes(":") || entry.content.includes("=")) && !entry.content.includes("|")) {
                    addSilent("📊", "转换键值对为 Markdown 表格并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const table = keyValueToMarkdownTable(raw);
                        await this.deps.copyProviderPayload(table);
                        this.deps.notify?.("info", "已转换为 Markdown 表格并复制");
                    });
                }
                if (entry.content && /^#{1,6}\s+/m.test(entry.content)) {
                    addSilent("📑", "提取多级标题目录 (TOC) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const toc = generateMarkdownToc(raw);
                        await this.deps.copyProviderPayload(toc);
                        this.deps.notify?.("info", "已生成大纲目录 TOC 并复制");
                    });
                }
                if (entry.content && /^```/m.test(entry.content)) {
                    addSilent("🏷", "批量为代码块补全 ts 语言高亮并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = setMarkdownCodeFenceLang(raw, "ts");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", "已批量设置代码块语言并复制");
                    });
                }
                if (entry.content && entry.content.includes("|")) {
                    addSilent("🛡", "转义宏参数管道符 (\\|) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const escaped = escapeMacroPipe(raw, "escape");
                        await this.deps.copyProviderPayload(escaped);
                        this.deps.notify?.("info", "已转义管道符并复制");
                    });
                }
                if (entry.content && entry.content.split("\n").length >= 6) {
                    addSilent("📑", "紧凑 3 列分栏网格排版并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const grid = formatTextColumnsGrid(raw, 3);
                        await this.deps.copyProviderPayload(grid);
                        this.deps.notify?.("info", "已分栏网格排版并复制");
                    });
                }
                if (entry.content && /^\s*[-*+]|\d+[.)]\s+/m.test(entry.content)) {
                    addSilent("📶", "列表项按拼音/字母升序排序并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sorted = sortMarkdownList(raw);
                        await this.deps.copyProviderPayload(sorted);
                        this.deps.notify?.("info", "已按拼音/字母排序列表并复制");
                    });
                }
                if (entry.content && entry.content.split("\n").length >= 3) {
                    addSilent("📐", "多行文本按视觉宽度升序排列并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sorted = sortLinesByVisualWidth(raw);
                        await this.deps.copyProviderPayload(sorted);
                        this.deps.notify?.("info", "已按视觉宽度排列多行并复制");
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.length <= 5 && !entry.content.includes("\n")) {
                    addSilent("🔁", "重复生成 20 次并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const repeated = repeatText(raw.trim(), 20);
                        await this.deps.copyProviderPayload(repeated);
                        this.deps.notify?.("info", "已重复生成 20 次并复制");
                    });
                }
                if (entry.content && entry.content.length > 80) {
                    addSilent("📄", "按 80 列宽度智能折行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const wrapped = wrapTextLines(raw, 80);
                        await this.deps.copyProviderPayload(wrapped);
                        this.deps.notify?.("info", "已按 80 列宽度折行并复制");
                    });
                }
                if (entry.content && /^\s*(?:[-*+]|\d+\.)\s+\[[ xX]\]/m.test(entry.content)) {
                    addSilent("🔄", "反转任务待办勾选状态 ([ ] <-> [x]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const inverted = invertTaskStatus(raw, "invert");
                        await this.deps.copyProviderPayload(inverted);
                        this.deps.notify?.("info", "已反转待办勾选状态并复制");
                    });
                    addSilent("📊", "统计任务列表进度条并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const progress = calculateTaskProgress(raw);
                        await this.deps.copyProviderPayload(`${progress.summary}\n${progress.progressBar}`);
                        this.deps.notify?.("info", `任务进度：${progress.percent}% (${progress.completed}/${progress.total})`);
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.length < 30 && !entry.content.includes("\n")) {
                    addSilent("📐", "文本居中对齐填充至 30 宽度并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const centered = centerText(raw, 30);
                        await this.deps.copyProviderPayload(centered);
                        this.deps.notify?.("info", "已居中对齐填充并复制");
                    });
                }
                if (entry.content && (entry.content.includes(",") || entry.content.includes("，") || entry.content.includes("\n"))) {
                    addSilent("↔", "逗号与换行分隔符互转并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const targetDelim = raw.includes("\n") ? ", " : "\n";
                        const converted = convertListDelimiter(raw, targetDelim);
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已转换列表分隔符并复制");
                    });
                }
                if (entry.content && entry.content.includes("[^")) {
                    addSilent("📑", "重整 Markdown 脚注编号并底端归集并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const normalized = normalizeMarkdownFootnotes(raw);
                        await this.deps.copyProviderPayload(normalized);
                        this.deps.notify?.("info", "已重整脚注编号并归集到底部");
                    });
                }
                if (entry.content && entry.content.includes("\\")) {
                    addSilent("🛡", "转义反斜杠 (\\ -> \\\\) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const escaped = escapeBackslash(raw, "escape");
                        await this.deps.copyProviderPayload(escaped);
                        this.deps.notify?.("info", "已转义反斜杠并复制");
                    });
                }
                if (entry.content && (/^---+$|^===+$/m.test(entry.content))) {
                    addSilent("📑", "按分割线将多行分块归集并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const chunked = chunkLinesByDelimiter(raw);
                        await this.deps.copyProviderPayload(chunked);
                        this.deps.notify?.("info", "已分块归集多行文本并复制");
                    });
                }
                if (entry.content && /^\s*>/m.test(entry.content)) {
                    addSilent("💬", "剥离所有引用符号 (>) 转为普通段落并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stripped = flattenMarkdownBlockquotes(raw, "strip");
                        await this.deps.copyProviderPayload(stripped);
                        this.deps.notify?.("info", "已剥离引用符号并复制");
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.includes(" ")) {
                    addSilent("🔄", "单词级别逆序反转并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const reversed = reverseWords(raw);
                        await this.deps.copyProviderPayload(reversed);
                        this.deps.notify?.("info", "已按单词逆序排列并复制");
                    });
                }
                if (entry.content && (entry.content.includes("**") || entry.content.includes("`") || entry.content.includes("~~"))) {
                    addSilent("🧹", "剥离行内加粗、斜体与代码标记并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const clean = stripInlineMarkdownFormatting(raw);
                        await this.deps.copyProviderPayload(clean);
                        this.deps.notify?.("info", "已剥离行内格式标记并复制");
                    });
                }
                if (entry.content && (entry.content.includes(":") || entry.content.includes("：") || entry.content.includes("=")) && entry.content.includes("\n")) {
                    addSilent("📊", "生成 KPI 核心数据汇总看板并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const card = formatKpiSummaryCard(raw);
                        await this.deps.copyProviderPayload(card);
                        this.deps.notify?.("info", "已生成 KPI 汇总看板并复制");
                    });
                }
                if (entry.content && entry.content.length > 0 && entry.content.length <= 10) {
                    addSilent("👤", "生成随机中文姓名并复制", async () => {
                        const name = generateRandomName("zh");
                        await this.deps.copyProviderPayload(name);
                        this.deps.notify?.("info", `随机姓名：${name} (已复制)`);
                    });
                }
                if (entry.content && entry.content.split("\n").length >= 3) {
                    addSilent("📑", "按字母/拼音首字分节大纲并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const grouped = groupLinesByAlphabet(raw);
                        await this.deps.copyProviderPayload(grouped);
                        this.deps.notify?.("info", "已按首字字母分组并复制");
                    });
                }
                if (entry.content && /^\s*[-*+]|\d+[.)]\s+/m.test(entry.content)) {
                    addSilent("➡️", "列表项层级缩进 (+2格) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const shifted = shiftListIndentation(raw, 2);
                        await this.deps.copyProviderPayload(shifted);
                        this.deps.notify?.("info", "已增加列表缩进并复制");
                    });
                }
                if (entry.content && entry.content.length > 0) {
                    addSilent("📏", "度量文本视觉宽度与字符统计", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const m = measureVisualWidth(raw);
                        this.deps.notify?.("info", `视觉宽度：${m.visualWidth}（汉字 ${m.cjkCount}，ASCII ${m.asciiCount}，总字符 ${m.charCount}）`);
                    });
                }
                if (entry.content && entry.content.includes("START_LOG") && entry.content.includes("END_LOG")) {
                    addSilent("📑", "截取 START_LOG 至 END_LOG 区间并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sliced = sliceLinesByPattern(raw, "START_LOG", "END_LOG");
                        await this.deps.copyProviderPayload(sliced);
                        this.deps.notify?.("info", "已截取指定区间日志并复制");
                    });
                }
                if (entry.content && /^[+-]?\d{4,}(\.\d+)?$/.test(entry.content.trim())) {
                    addSilent("￥", "数值添加千分位逗号并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = formatNumberGrouping(raw.trim(), "add");
                        await this.deps.copyProviderPayload(formatted);
                        this.deps.notify?.("info", `已格式化千分位数值：${formatted}`);
                    });
                } else if (entry.content && /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(entry.content.trim())) {
                    addSilent("￥", "剥离千分位逗号为纯数字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const cleaned = formatNumberGrouping(raw.trim(), "remove");
                        await this.deps.copyProviderPayload(cleaned);
                        this.deps.notify?.("info", `已剥离千分位逗号：${cleaned}`);
                    });
                }
                if (entry.content && /^\s{2,}[-*+]|^\s{2,}\d+[.)]\s+/m.test(entry.content)) {
                    addSilent("📑", "扁平化展开嵌套多级列表并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const flattened = flattenNestedList(raw, "flat_bullets");
                        await this.deps.copyProviderPayload(flattened);
                        this.deps.notify?.("info", "已打平嵌套列表并复制");
                    });
                }
                if (entry.content && (/[a-zA-Z0-9][\u4e00-\u9fa5]|[\u4e00-\u9fa5][a-zA-Z0-9]/.test(entry.content) || entry.content.includes("\u00A0"))) {
                    addSilent("✨", "中英文与标点空格综合完美排版并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = formatCJKSpacingComprehensive(raw);
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", "已执行中英文与标点综合排版并复制");
                    });
                }
                if (entry.content && /\b([1-9]|1[0-9]|20)\b/.test(entry.content)) {
                    addSilent("①", "序号数字转圈号 (1 -> ①) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertNumberSymbols(raw, "circled");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已转换为圈号数字并复制");
                    });
                }
                if (entry.content && /[①-⑳⑴-⒇]/.test(entry.content)) {
                    addSilent("🔢", "圈号数字转普通阿拉伯数字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const converted = convertNumberSymbols(raw, "digits");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", "已转换为普通数字并复制");
                    });
                }
                if (entry.content && /```[\s\S]*?```/.test(entry.content)) {
                    addSilent("💻", "仅提取所有代码块并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const code = extractCodeBlocksFromMarkdown(raw);
                        await this.deps.copyProviderPayload(code);
                        this.deps.notify?.("info", "已提取全部纯代码块并复制");
                    });
                }
                if (entry.content && /^#{1,6}\s+/m.test(entry.content)) {
                    addSilent("📑", "转换各级标题为嵌套缩进列表并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const list = convertHeadingsToList(raw, "headings_to_list");
                        await this.deps.copyProviderPayload(list);
                        this.deps.notify?.("info", "已将标题转为嵌套列表并复制");
                    });
                    addSilent("🔢", "为各级标题编排递增层级序号并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const numbered = numberMarkdownHeadings(raw, { mode: "number" });
                        await this.deps.copyProviderPayload(numbered);
                        this.deps.notify?.("info", "已编排标题层级序号并复制");
                    });
                    addSilent("🧹", "一键剥离标题层级数字序号并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stripped = numberMarkdownHeadings(raw, { mode: "strip" });
                        await this.deps.copyProviderPayload(stripped);
                        this.deps.notify?.("info", "已剥离标题数字序号并复制");
                    });
                }
                if (entry.content && entry.content.includes("|") && entry.content.includes("\n")) {
                    addSilent("🔄", "转置 Markdown 表格行列并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const transposed = transposeMarkdownTable(raw);
                        await this.deps.copyProviderPayload(transposed);
                        this.deps.notify?.("info", "已转置表格行列并复制");
                    });
                    addSilent("✨", "美化对齐 Markdown 表格列宽并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const beautified = beautifyMarkdownTable(raw);
                        await this.deps.copyProviderPayload(beautified);
                        this.deps.notify?.("info", "已美化对齐表格列宽并复制");
                    });
                }
                if (entry.content && (entry.content.trim().startsWith("{") || entry.content.trim().startsWith("["))) {
                    addSilent("🔍", "提取 JSON 顶层键名并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const keys = queryJsonPath(raw, "keys");
                        await this.deps.copyProviderPayload(keys);
                        this.deps.notify?.("info", `已提取 JSON 键名并复制`);
                    });
                }
                if (entry.content && entry.content.length > 5 && !entry.content.includes("|")) {
                    addSilent("💡", "包装为 Callout 提示块 (> [!NOTE]) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const callout = formatMarkdownCallout(raw, "NOTE");
                        await this.deps.copyProviderPayload(callout);
                        this.deps.notify?.("info", "已包装为 Callout 提示块并复制");
                    });
                }
                if (entry.content && /\[[ xX]\]/.test(entry.content)) {
                    addSilent("📊", "度量任务生成进度条指示器并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stats = calculateTaskProgress(raw);
                        const bar = formatTaskProgressBar(stats.completed, stats.total);
                        await this.deps.copyProviderPayload(bar);
                        this.deps.notify?.("info", `已生成任务进度条 (${stats.percent}%) 并复制`);
                    });
                }
                if (entry.content && entry.content.includes("\n") && /\d+/.test(entry.content)) {
                    addSilent("🔍", "仅保留包含数值 >= 100 的行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const filtered = filterNumericRangeLines(raw, 100);
                        await this.deps.copyProviderPayload(filtered);
                        this.deps.notify?.("info", "已筛选数值 >= 100 行并复制");
                    });
                }
                if (entry.content && /\d+(?:MB|GB|KB|TB|kg|g|km|cm|mm|GHz|MHz|kHz|Hz|Mbps|Gbps|ms|kW|MW)\b/.test(entry.content)) {
                    addSilent("📏", "规范数字与度量单位间距并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const formatted = formatUnitSpacing(raw);
                        await this.deps.copyProviderPayload(formatted.result);
                        this.deps.notify?.("info", `已规范 ${formatted.spacedCount} 处数字单位间距并复制`);
                    });
                }
                if (entry.content && entry.content.length > 5 && !entry.content.includes("\n")) {
                    addSilent("🀄", "仅提取纯汉字字符并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = filterCharacterSet(raw, "chinese-only");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", `已提取 ${res.length} 个汉字并复制`);
                    });
                    addSilent("🔤", "仅提取纯字母与数字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = filterCharacterSet(raw, "alphanumeric-only");
                        await this.deps.copyProviderPayload(res);
                        this.deps.notify?.("info", `已提取 ${res.length} 个字母数字并复制`);
                    });
                }
                addSilent("🆔", "生成紧凑唯一 NanoID (10位) 并复制", async () => {
                    const id = generateNanoId(10);
                    await this.deps.copyProviderPayload(id);
                    this.deps.notify?.("info", `已生成 NanoID: ${id}`);
                });
                if (entry.content && /^[+-]?\d{1,12}$/.test(entry.content.trim())) {
                    addSilent("🔤", "数字转英文拼写单词并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const words = numberToEnglishWords(raw.trim());
                        if (words) {
                            await this.deps.copyProviderPayload(words);
                            this.deps.notify?.("info", `英文拼写：${words}`);
                        }
                    });
                }
                if (entry.content && /['’]/.test(entry.content) && /[a-zA-Z]/.test(entry.content)) {
                    addSilent("📝", "英文日常缩写展开为正式词态并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = expandEnglishContractions(raw);
                        if (res.expandedCount > 0) {
                            await this.deps.copyProviderPayload(res.result);
                            this.deps.notify?.("info", `已展开 ${res.expandedCount} 处英文缩写并复制`);
                        }
                    });
                }
                if (entry.content && !entry.content.includes("\n") && /^[a-zA-Z]+$/.test(entry.content.trim())) {
                    addSilent("🔤", "单词转复数 (Plural) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const plural = pluralizeText(raw.trim(), "plural");
                        await this.deps.copyProviderPayload(plural);
                        this.deps.notify?.("info", `复数形式：${plural}`);
                    });
                    addSilent("🔤", "单词转单数 (Singular) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const singular = pluralizeText(raw.trim(), "singular");
                        await this.deps.copyProviderPayload(singular);
                        this.deps.notify?.("info", `单数形式：${singular}`);
                    });
                }
                if (entry.content && !entry.content.includes("\n") && (entry.content.includes(":") || entry.content.includes("：")) && (entry.content.includes(",") || entry.content.includes("，") || entry.content.includes("、"))) {
                    addSilent("🎲", "加权随机抽取一项并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const picked = pickWeightedOption(raw);
                        if (picked) {
                            await this.deps.copyProviderPayload(picked);
                            this.deps.notify?.("info", `抽取结果：${picked}`);
                        }
                    });
                }
                if (entry.content && (/^#[0-9a-fA-F]{3,8}$/.test(entry.content.trim()) || /^rgba?\(/.test(entry.content.trim()))) {
                    addSilent("🎨", "颜色格式转换 (HEX ⇋ RGB) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const clean = raw.trim();
                        const isHex = clean.startsWith("#");
                        const converted = convertColorFormat(clean, isHex ? "rgb" : "hex");
                        await this.deps.copyProviderPayload(converted);
                        this.deps.notify?.("info", `已转换颜色格式：${converted}`);
                    });
                }
                if (entry.content && !entry.content.includes("\n") && (entry.content.includes("_") || entry.content.includes("-") || /^[a-z]+[A-Z]/.test(entry.content.trim()))) {
                    addSilent("🔤", "标识符转人类可读短语并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const phrase = humanizeIdentifier(raw);
                        await this.deps.copyProviderPayload(phrase);
                        this.deps.notify?.("info", `自然短语：${phrase}`);
                    });
                }
                if (entry.content && !entry.content.includes("\n") && /[a-zA-Z0-9\s_-]{4,}/.test(entry.content.trim())) {
                    addSilent("🔗", "转为 URL/Git 连字符别名 (Slug) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const slug = slugifyText(raw);
                        if (slug) {
                            await this.deps.copyProviderPayload(slug);
                            this.deps.notify?.("info", `已生成 Slug 别名：${slug}`);
                        }
                    });
                }
                if (entry.content && /\d+.*[,，\s].*\d+/.test(entry.content.trim())) {
                    addSilent("🧮", "高级统计分析 (中位数/方差) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stats = calculateStats(raw);
                        if (stats.count > 0) {
                            await this.deps.copyProviderPayload(stats.result);
                            this.deps.notify?.("info", `统计分析：${stats.result}`);
                        }
                    });
                }
                if (entry.content && /^(19\d\d|20\d\d)$/.test(entry.content.trim())) {
                    addSilent("🧧", "公历年转干支生肖并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const lunar = getChineseZodiacAndStemBranch(raw.trim());
                        await this.deps.copyProviderPayload(lunar.full);
                        this.deps.notify?.("info", `农历年份：${lunar.full}`);
                    });
                }
                if (entry.content && entry.content.trim().length > 30) {
                    addSilent("🔎", "检测高频重复词组短语并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const rep = extractRepeatedPhrases(raw, {minCount: 2, minLength: 2, maxLength: 4});
                        if (rep.items.length > 0) {
                            await this.deps.copyProviderPayload(rep.result);
                            this.deps.notify?.("info", `已检出 ${rep.items.length} 个重复短语并复制`);
                        } else {
                            this.deps.notify?.("info", "未检测到重复词组短语");
                        }
                    });
                }
                if (entry.content && entry.content.trim().length > 40) {
                    addSilent("📑", "提取精要摘要 (120字) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const summary = extractExecutiveSummary(raw, 120);
                        if (summary) {
                            await this.deps.copyProviderPayload(summary);
                            this.deps.notify?.("info", "已提取精要摘要并复制");
                        }
                    });
                }
                if (entry.content && /^\d{10,13}$/.test(entry.content.trim())) {
                    addSilent("⏱", "时间戳转相对时间并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const rel = formatRelativeTime(raw.trim());
                        if (rel) {
                            await this.deps.copyProviderPayload(rel);
                            this.deps.notify?.("info", `相对时间：${rel}`);
                        }
                    });
                }
                if (entry.content && entry.content.trim().length > 20) {
                    addSilent("📊", "统计词频分布并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const freq = countWordFrequency(raw, {topN: 5, ignoreStopWords: true});
                        if (freq.items.length > 0) {
                            await this.deps.copyProviderPayload(freq.result);
                            this.deps.notify?.("info", `已统计 ${freq.totalWords} 个单词的高频词并复制`);
                        }
                    });
                }
                if (entry.content && /^(\S+\s+){4,6}\S+$/.test(entry.content.trim())) {
                    addSilent("⏰", "解释 Cron 定时表达式并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const exp = explainCronExpression(raw.trim());
                        if (exp) {
                            await this.deps.copyProviderPayload(exp);
                            this.deps.notify?.("info", `已解释 Cron 表达式：${exp}`);
                        }
                    });
                }
                if (entry.content && /[\u4e00-\u9fa5]/.test(entry.content)) {
                    addSilent("🀄", "简体转繁体并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = convertChineseVariant(raw, "s2t");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已转换 ${res.convertedCount} 字为繁体并复制`);
                    });
                    addSilent("🀄", "繁体转简体并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = convertChineseVariant(raw, "t2s");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已转换 ${res.convertedCount} 字为简体并复制`);
                    });
                }
                if (entry.content && /^[IVXLCDM]+$/i.test(entry.content.trim())) {
                    addSilent("🏛", "罗马数字转阿拉伯数字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const arabic = romanToArabic(raw.trim());
                        if (arabic !== null) {
                            await this.deps.copyProviderPayload(String(arabic));
                            this.deps.notify?.("info", `已转换为阿拉伯数字 ${arabic} 并复制`);
                        }
                    });
                } else if (entry.content && /^\d{1,4}$/.test(entry.content.trim()) && Number(entry.content.trim()) >= 1 && Number(entry.content.trim()) <= 3999) {
                    addSilent("🏛", "阿拉伯数字转罗马数字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const roman = arabicToRoman(Number(raw.trim()));
                        if (roman) {
                            await this.deps.copyProviderPayload(roman);
                            this.deps.notify?.("info", `已转换为罗马数字 ${roman} 并复制`);
                        }
                    });
                }
                if (entry.content && entry.content.trim().length > 1 && !entry.content.includes("\n")) {
                    addSilent("🔄", "字符逆序反转并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const reversed = reverseText(raw);
                        await this.deps.copyProviderPayload(reversed);
                        this.deps.notify?.("info", "已反转字符并复制");
                    });
                }
                if (entry.content && (entry.content.includes("**") || entry.content.includes("`") || entry.content.includes("# ") || entry.content.includes("> "))) {
                    addSilent("📄", "剥离 Markdown 格式为纯文本并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const plain = stripMarkdownFormatting(raw);
                        await this.deps.copyProviderPayload(plain);
                        this.deps.notify?.("info", "已剥离 Markdown 格式为纯文本并复制");
                    });
                }
                if (entry.content && /^\d{3,12}$/.test(entry.content.trim())) {
                    addSilent("💾", "字节转易读容量单位并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const sizeStr = formatByteSize(raw.trim());
                        if (sizeStr) {
                            await this.deps.copyProviderPayload(sizeStr);
                            this.deps.notify?.("info", `已转换容量格式为 ${sizeStr} 并复制`);
                        }
                    });
                }
                if (entry.content && !entry.content.includes("\n") && (entry.content.includes(",") || entry.content.includes("，") || entry.content.includes(";"))) {
                    addSilent("↵", "逗号/分号拆为多行并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const splitted = splitTextToLines(raw);
                        await this.deps.copyProviderPayload(splitted);
                        this.deps.notify?.("info", "已拆分为多行并复制");
                    });
                }
                if (entry.content && /^[￥$]?\s*\d+(\.\d+)?$/.test(entry.content.trim())) {
                    addSilent("￥", "金额转中文大写汉字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const cny = formatChineseCurrency(raw);
                        if (cny) {
                            await this.deps.copyProviderPayload(cny);
                            this.deps.notify?.("info", `已转换为中文大写金额并复制：${cny}`);
                        }
                    });
                }
                if (entry.content && entry.content.trim().length > 3) {
                    addSilent("🔤", "提取首字母缩写 (Initials) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const initials = extractInitials(raw);
                        if (initials) {
                            await this.deps.copyProviderPayload(initials);
                            this.deps.notify?.("info", `已提取首字母缩写 ${initials} 并复制`);
                        }
                    });
                }
                if (entry.content && (entry.content.includes("=") || (entry.content.includes(":") && entry.content.includes("\n")))) {
                    const propRes = propertiesToJson(entry.content);
                    if (propRes.ok && propRes.count > 0) {
                        addSilent("🌐", `键值对转 JSON 并复制 (${propRes.count}项)`, async () => {
                            await this.deps.copyProviderPayload(propRes.result);
                            this.deps.notify?.("info", `已转换 ${propRes.count} 项键值对为 JSON 并复制`);
                        });
                    }
                }
                if (entry.content && entry.content.trim().startsWith("{")) {
                    const jsonPropRes = jsonToProperties(entry.content);
                    if (jsonPropRes.ok && jsonPropRes.count > 0) {
                        addSilent("🌐", `JSON 转键值对 (Properties) 并复制 (${jsonPropRes.count}项)`, async () => {
                            await this.deps.copyProviderPayload(jsonPropRes.result);
                            this.deps.notify?.("info", `已转换 ${jsonPropRes.count} 项 JSON 属性为键值对并复制`);
                        });
                    }
                }
                if (entry.content && (/\d{11}/.test(entry.content) || /@/.test(entry.content))) {
                    addSilent("🔒", "敏感信息掩码脱敏并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const masked = maskSensitiveText(raw, "auto");
                        await this.deps.copyProviderPayload(masked);
                        this.deps.notify?.("info", "已脱敏手机/邮箱敏感信息并复制");
                    });
                }
                if (entry.content && (entry.content.includes(":") && (entry.content.includes("{") || entry.content.includes(",")))) {
                    addSilent("🔣", "属性名转双引号规范 (JSON) 并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const res = normalizeObjectQuotes(raw, "to-json");
                        await this.deps.copyProviderPayload(res.result);
                        this.deps.notify?.("info", `已转换 ${res.convertedCount} 处属性引号并复制`);
                    });
                }
                if (entry.content && entry.content.length > 50) {
                    addSilent("✂", "截断前 50 字并复制", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const truncated = truncateText(raw, 50);
                        await this.deps.copyProviderPayload(truncated);
                        this.deps.notify?.("info", "已截断前 50 字并复制");
                    });
                }
                const hasVariables = (entry.varCount ?? 0) > 0 || (entry.content || "").includes("{{xlc:");
                if (hasVariables) {
                    addSilent("📋", "复制剥离变量后的纯正文", async () => {
                        const raw = entry.content || await this.deps.preview(entry.id) || "";
                        const stripped = stripAllVariables(raw, true);
                        await this.deps.copyProviderPayload(stripped);
                        this.deps.notify?.("info", "已复制剥离变量标记后的纯正文");
                    });
                }
                silentTarget = sec2;
                const useCount = this.usageCounts.get(entry.id) ?? 0;
                if (useCount > 0 && this.deps.resetItemUsage) {
                    addSilent("↺", this.deps.t("resetItemUsage", String(useCount)), async () => {
                        const ok = this.deps.resetItemUsage?.(entry.id);
                        if (ok) {
                            this.usageCounts.delete(entry.id);
                            void this.refreshPreservingPosition();
                        }
                    }, "xlc-menu-item", this.deps.t("resetItemUsage", String(useCount)));
                }
                // 加入连续取用队列（解决单条必须进多选的断点）
                const addQueueLabel = "加入连续取用队列";
                addSilent("📋", isMobile ? addQueueLabel : appendCommandHotkeyHint(addQueueLabel, "pasteQueueNext"), async () => {
                    const content = await this.resolveEntryFullText(entry);
                    const queue = getActivePasteQueue();
                    queue.add({
                        id: entry.id,
                        title: entry.title || entry.summary || "未命名",
                        content,
                        itemType: entry.itemType,
                    });
                    this.syncQueueChipRef?.();
                    this.deps.notify?.("info", `已加入连续取用队列（当前共 ${queue.size()} 项）`);
                }, "xlc-menu-item", appendCommandHotkeyHint("加入连续取用队列，可在菜单中依次取用", "pasteQueueNext"));
                // 删除 = 危险动作，固定语义红（样式层区分；确认弹窗不变）
                addSilent("🗑", this.deps.t("delete"), () => this.deps.deleteItem(entry.id), "xlc-menu-item xlc-menu-item--danger", isMobile ? this.deps.t("delete") : `${this.deps.t("delete")} (Alt+Delete)`);
            }
            // 插入到指定文档（菜单内联文档选择器；无活动编辑器场景的主路径）
            const toDocBtn = this.menuButton("⤓", this.deps.t("insertToDoc"), "xlc-menu-item", () => {
                let sec = menu.querySelector<HTMLElement>(".xlc-menu-pickdoc");
                if (sec) {
                    sec.remove();
                    return;
                }
                sec = document.createElement("div");
                sec.className = "xlc-menu-sec xlc-menu-pickdoc";
                sec.style.flexDirection = "column";
                const input = document.createElement("input");
                input.className = "b3-text-field xlc-pickdoc-input";
                input.dataset.xlcControl = "dialog.pickdoc.input";
                input.placeholder = this.deps.t("insertToDocPick");
                input.setAttribute("aria-label", this.deps.t("insertToDocPick"));
                input.setAttribute("autocomplete", "off");
                let docDebounce: ReturnType<typeof setTimeout> | null = null;
                // Enter 选第一个命中；↑↓ 在输入框内移动光标不被菜单级 keydown 劫持（R138）
                input.addEventListener("keydown", (ev) => {
                    ev.stopPropagation();
                    if (isImeComposing(ev)) return;
                    if (ev.key === "Enter") {
                        ev.preventDefault();
                        if (docDebounce) {
                            clearTimeout(docDebounce);
                            docDebounce = null;
                            runDocSearch(input.value);
                        }
                        const first = sec.querySelector<HTMLButtonElement>(".xlc-pickdoc-hit");
                        first?.click();
                    }
                });
                sec.appendChild(input);
                let seq = 0;
                const searchStatus = document.createElement("div");
                searchStatus.className = "xlc-pickdoc-empty";
                searchStatus.setAttribute("role", "status");
                searchStatus.setAttribute("aria-live", "polite");
                sec.appendChild(searchStatus);
                const runDocSearch = (keyword: string): void => {
                    const mySeq = ++seq;
                    const k = keyword.trim();
                    sec!.querySelectorAll(".xlc-pickdoc-hit").forEach((el) => el.remove());
                    sec!.querySelectorAll(".xlc-pickdoc-empty").forEach((el) => el.remove());
                    if (!k) {
                        searchStatus.remove();
                        return;
                    }
                    if (!searchStatus.isConnected) sec!.appendChild(searchStatus);
                    searchStatus.className = "xlc-pickdoc-empty";
                    searchStatus.textContent = this.deps.t("docPickerLoading");
                    searchStatus.setAttribute("aria-busy", "true");
                    void this.deps.searchDocs(k).then((hits) => {
                        if (mySeq !== seq) return;
                        searchStatus.setAttribute("aria-busy", "false");
                        // 无匹配反馈（R120）：不再静默无反应
                        if (hits.length === 0) {
                            searchStatus.className = "xlc-pickdoc-empty";
                            searchStatus.textContent = this.deps.t("docPickerEmpty");
                            return;
                        }
                        searchStatus.remove();
                        for (const hit of hits.slice(0, 5)) {
                            sec!.appendChild(this.menuButton("⤓", hit.hPath || hit.name || hit.id, "xlc-menu-item xlc-pickdoc-hit", async () => {
                                this.menuDismiss?.();
                                this.menuDismiss = null;
                                await this.insertEntryWithVars(entry, (fills) => this.deps.insertToDoc(entry.id, hit.id, hit.hPath, fills));
                            }));
                        }
                    }).catch((err) => {
                        if (mySeq !== seq) return;
                        searchStatus.className = "xlc-pickdoc-empty xlc-status--error";
                        searchStatus.setAttribute("aria-busy", "false");
                        searchStatus.textContent = formatKernelErrorForUser(err, "搜索文档失败，请稍后重试");
                        const retry = document.createElement("button");
                        retry.type = "button";
                        retry.className = "b3-button xlc-btn-ghost xlc-pickdoc-retry";
                        retry.dataset.xlcControl = "dialog.pickdoc.retry";
                        retry.textContent = this.deps.t("retry");
                        retry.addEventListener("click", () => {
                            if (docDebounce) {
                                clearTimeout(docDebounce);
                                docDebounce = null;
                            }
                            runDocSearch(input.value);
                        });
                        searchStatus.appendChild(document.createTextNode(" "));
                        searchStatus.appendChild(retry);
                    });
                };
                input.addEventListener("input", () => {
                    if (docDebounce) clearTimeout(docDebounce);
                    docDebounce = setTimeout(() => {
                        docDebounce = null;
                        runDocSearch(input.value);
                    }, 200);
                });
                const actions2 = menu.querySelectorAll(".xlc-menu-sec");
                actions2[actions2.length - 1]?.before(sec);
                input.focus();
            });
            sec2.appendChild(toDocBtn);
            menu.appendChild(sec2);
            // 预览盒挂在次级分区之后（原型屏 2 顺序：标题 → 动作 → AI → 次级 → 预览）
            menu.appendChild(previewBox);
        };

        const buildTransformView = (viewLabel: string, transformLabel: string): void => {
            // 变换态：预览盒显示结果 + 插变换/复制变换/插原文/存为新条目/返回
            const lbl = document.createElement("div");
            lbl.className = "xlc-menu-lbl";
            lbl.textContent = viewLabel;
            menu.appendChild(lbl);
            appendMediaHint();
            const box = document.createElement("pre");
            box.className = "xlc-menu-preview xlc-menu-preview--muted";
            box.textContent = this.deps.t("aiWorking");
            menu.appendChild(box);
            const sec = document.createElement("div");
            sec.className = "xlc-menu-sec";
            // 结果未就绪（AI 处理中）时结果类操作禁用——防止插入空块
            const resultButtons: HTMLButtonElement[] = [];
            const syncReady = (): void => {
                const ready = Boolean(box.dataset.transformed);
                for (const b of resultButtons) b.disabled = !ready;
            };
            const insertBtn = this.menuButton("＋", this.deps.t("aiInsertTransformed"), "xlc-menu-item", async () => {
                const transformed = box.dataset.transformed ?? "";
                if (!transformed) return;
                const execution = this.deps.insertRaw(transformed, this.insertTarget ?? undefined);
                this.destroy();
                await execution;
            });
            const copyBtn = this.menuButton("⧉", this.deps.t("aiCopyTransformed"), "xlc-menu-item", async () => {
                // 复制的是「变换结果」本体（此前误复制条目原文，R77 修正）
                const transformed = box.dataset.transformed ?? "";
                if (!transformed) return;
                await this.deps.copyText(transformed);
            });
            resultButtons.push(insertBtn, copyBtn);
            sec.appendChild(insertBtn);
            sec.appendChild(copyBtn);
            syncReady();
            (menu as HTMLElement & {syncTransformReady?: () => void}).syncTransformReady = syncReady;
            sec.appendChild(this.menuButton("↩", this.deps.t("aiInsertOriginal"), "xlc-menu-item", async () => {
                // 与「插入变换结果」「存为新条目」一致：执行即关弹窗，防菜单残留导致重复插入（R137）
                const execution = this.runActionFor(entry);
                this.destroy();
                await execution;
            }));
            const saveBtn = this.menuButton("🗎", this.deps.t("saveTransformed"), "xlc-menu-item", async () => {
                const transformed = box.dataset.transformed ?? "";
                if (!transformed) return;
                this.destroy();
                await this.deps.saveTransformed(entry.id, transformLabel, transformed);
            });
            resultButtons.push(saveBtn);
            sec.appendChild(saveBtn);
            syncReady();
            menu.appendChild(sec);
            const secBack = document.createElement("div");
            secBack.className = "xlc-menu-sec";
            secBack.appendChild(this.menuButton("←", this.deps.t("more"), "xlc-menu-item", () => {
                ++this.transformSeq;
                this.cleanupTransformThinking();
                rebuild(buildDefault);
            }));
            menu.appendChild(secBack);
            // 把最终文本挂到 dataset 供按钮使用（runTransformView 完成后填充并解除结果按钮禁用）
            (menu as HTMLElement & {applyTransform?: (text: string) => void}).applyTransform = (text: string): void => {
                box.dataset.transformed = text;
                box.textContent = text.slice(0, 800);
                box.classList.remove("xlc-menu-preview--muted", "xlc-menu-preview--thinking");
                (menu as HTMLElement & {syncTransformReady?: () => void}).syncTransformReady?.();
            };
        };

        const runTransformView = async (run: (signal: AbortSignal) => Promise<{ok: true; text: string} | {ok: false; message: string}>, gen: number, label = "AI智能变换"): Promise<void> => {
            const box = menu.querySelector<HTMLElement>(".xlc-menu-preview");
            this.cleanupTransformThinking();
            const controller = new AbortController();
            this.transformAbort = controller;
            let thinkingHandle: ReturnType<typeof mountLvAiThinkingCard> | null = null;
            if (box) {
                box.classList.add("xlc-menu-preview--thinking");
                box.classList.remove("xlc-status--error");
                const siyuanAiLabel = resolveCommonAiDestination().label;
                thinkingHandle = mountLvAiThinkingCard(box, {
                    scenario: "transform",
                    compact: true,
                    title: label,
                    subtitle: `去向：${siyuanAiLabel}`,
                    cancelLabel: `⏹ ${this.deps.t("cancel")}`,
                    signal: controller.signal,
                    onCancel: () => {
                        controller.abort();
                    },
                });
                this.transformThinkingHandle = thinkingHandle;
            }
            let result: {ok: true; text: string} | {ok: false; message: string};
            try {
                result = await run(controller.signal);
            } catch (err) {
                result = controller.signal.aborted
                    ? {ok: false, message: this.deps.t("aiCancelled")}
                    : {ok: false, message: formatKernelErrorForUser(err, "AI 变换失败，请稍后重试")};
            } finally {
                if (this.transformThinkingHandle === thinkingHandle) {
                    thinkingHandle?.done();
                    this.transformThinkingHandle = null;
                } else {
                    thinkingHandle?.destroy();
                }
                if (this.transformAbort === controller) {
                    this.transformAbort = null;
                }
                box?.classList.remove("xlc-menu-preview--thinking");
            }
            if (gen !== this.transformSeq) return; // 连点两个变换：先返回的旧结果直接丢弃（R138）
            const apply = (menu as HTMLElement & {applyTransform?: (text: string) => void}).applyTransform;
            if (!controller.signal.aborted && result.ok) {
                apply?.(result.text);
            } else {
                if (box) {
                    const isCancelled = controller.signal.aborted;
                    box.textContent = isCancelled ? this.deps.t("aiCancelled") : (!result.ok ? result.message : this.deps.t("aiCancelled"));
                    box.classList.toggle("xlc-status--error", !isCancelled);
                    const retry = document.createElement("button");
                    retry.type = "button";
                    retry.className = "b3-button xlc-btn-ghost xlc-transform-retry";
                    retry.dataset.xlcControl = "dialog.transform.retry";
                    retry.textContent = this.deps.t("retry");
                    retry.addEventListener("click", () => {
                        const retryGen = ++this.transformSeq;
                        box.classList.remove("xlc-status--error");
                        retry.remove();
                        void runTransformView(run, retryGen, label);
                    });
                    box.appendChild(document.createTextNode(" "));
                    box.appendChild(retry);
                }
            }
        };

        rebuild(buildDefault);
        // 桌面沿用弹窗内相对定位；手机端挂到 body 顶层，避免被宿主通知卡（z=1200）压住头部。
        const mobilePortal = this.deps.isMobile();
        const host = mobilePortal
            ? document.body
            : ((this.dialog?.element.querySelector(".xlc-dialog")) ?? this.dialog?.element ?? document.body);
        if (mobilePortal) menu.classList.add("xlc-menu--mobile-portal");
        host.appendChild(menu);
        if (mobilePortal) {
            const hostZ = Number((window as any).siyuan?.zIndex) || 0;
            menu.style.zIndex = String(resolveMobilePortalMenuZIndex(hostZ));
        }
        // Esc 关闭动作菜单（键盘可达性）；stopPropagation 隔离宿主 Dialog 的全局 Esc，
        // 防止「只想关菜单」时整个弹窗被连带关闭（R112）
        const escHandler = (e: KeyboardEvent) => {
            if (isImeComposing(e)) {
                e.stopPropagation();
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                this.menuDismiss?.();
                this.menuDismiss = null;
                this.restoreFocusToSearch();
            }
        };
        menu.addEventListener("keydown", escHandler);
        // ↑↓ 在菜单项间移动焦点（键盘全链路；Enter 由焦点按钮原生触发，循环滚动）
        const focusMenuItem = (offset: number): void => {
            const items = Array.from(menu.querySelectorAll<HTMLElement>(".xlc-menu-item"));
            if (items.length === 0) return;
            const current = items.indexOf(document.activeElement as HTMLElement);
            const next = items[((current + offset) % items.length + items.length) % items.length];
            next?.focus();
        };
        menu.addEventListener("keydown", (e) => {
            if (isImeComposing(e)) {
                e.stopPropagation();
                return;
            }
            if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                focusMenuItem(1);
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                focusMenuItem(-1);
            } else if (e.key === "Home" || e.key === "End") {
                const items = Array.from(menu.querySelectorAll<HTMLElement>(".xlc-menu-item"));
                if (items.length === 0) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === "Home") items[0]?.focus();
                else items[items.length - 1]?.focus();
            } else if (e.key === "Tab") {
                // 菜单为模态浮层：Tab/Shift+Tab 在菜单项间循环（不逃逸到弹窗底层）
                e.preventDefault();
                e.stopPropagation();
                focusMenuItem(e.shiftKey ? -1 : 1);
            }
        });
        const dismiss = (e: Event) => {
            if (!menu.contains(e.target as Node)) {
                ++this.transformSeq;
                this.cleanupTransformThinking();
                menu.remove();
                this.menuDismiss = null;
                document.removeEventListener("pointerdown", dismiss, true);
                this.restoreFocusToSearch();
            }
        };
        // destroy() 时兜底清理（弹窗经键盘关闭而菜单未点掉的场景）
        this.menuDismiss = () => {
            ++this.transformSeq;
            this.cleanupTransformThinking();
            menu.remove();
            document.removeEventListener("pointerdown", dismiss, true);
        };
        document.addEventListener("pointerdown", dismiss, true);
        menu.querySelector<HTMLElement>(".xlc-menu-item")?.focus();
    }

export async function showCopyFormatMenu(this: DialogRuntime, anchor: HTMLElement, entry: SearchEntry): Promise<void> {
        this.menuDismiss?.();
        this.menuDismiss = null;

        const menu = document.createElement("div");
        menu.className = "xlc-menu xlc-copy-format-menu";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", "多格式复制菜单");

        const formats: Array<{kind: ItemCopyFormat; icon: string; title: string; desc: string}> = [
            {kind: "text", icon: "📄", title: "纯净文本 (无格式)", desc: "剥离 Markdown 符号，适用于微信聊天/钉钉"},
            {kind: "wechat-html", icon: "🌐", title: "微信富文本 HTML", desc: "带排版样式，复制后粘贴到微信公众号/邮件"},
            {kind: "markdown", icon: "📝", title: "原始 Markdown", desc: "保留完整 Markdown 反引号与标记"},
            {kind: "blockref", icon: "🔗", title: "思源块引用语法", desc: "生成 ((id '标题')) 原生块引用"},
        ];

        for (const fmt of formats) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "xlc-menu-item";
            btn.setAttribute("role", "menuitem");
            btn.dataset.xlcControl = `copy-format.${fmt.kind}`;
            const ic = document.createElement("span");
            ic.className = "xlc-menu-icon";
            ic.setAttribute("aria-hidden", "true");
            ic.textContent = fmt.icon;

            const titleEl = document.createElement("strong");
            titleEl.textContent = fmt.title;

            const subEl = document.createElement("div");
            subEl.className = "xlc-menu-sub";
            subEl.textContent = fmt.desc;

            btn.append(ic, titleEl, subEl);
            btn.addEventListener("click", async () => {
                this.menuDismiss?.();
                let fullContent = entry.content || entry.summary || "";
                if (typeof this.deps.preview === "function") {
                    try {
                        const kd = await this.deps.preview(entry.id);
                        if (kd) fullContent = kd;
                    } catch {}
                }
                const formatted = formatItemContent(fullContent, fmt.kind, {
                    id: resolveEntryBlockId(entry) || entry.id,
                    title: entry.title,
                });
                let success = false;
                if (fmt.kind === "wechat-html" && formatted.html) {
                    success = await writeRichClipboard(formatted.text, formatted.html);
                } else {
                    success = await this.deps.copyText(formatted.text);
                }
                if (success) {
                    lvNotify.inline(anchor, "已复制");
                    this.scheduleAutoClose(350);
                } else {
                    this.deps.notify?.("error", this.deps.t("copyFailed"));
                }
            });
            menu.appendChild(btn);
        }

        const rect = anchor.getBoundingClientRect();
        menu.style.position = "fixed";
        menu.style.inset = "auto";
        menu.style.right = "auto";
        menu.style.bottom = "auto";
        menu.style.zIndex = String(resolveMiniPreviewZIndex((window as any).siyuan?.zIndex));
        document.body.appendChild(menu);
        const measured = menu.getBoundingClientRect();
        const menuW = measured.width || Math.min(290, Math.max(180, window.innerWidth - 16));
        const menuH = measured.height || 240;
        const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
        const spaceBelow = window.innerHeight - rect.bottom - 14;
        const spaceAbove = rect.top - 14;
        const placeBelow = spaceBelow >= menuH || spaceBelow >= spaceAbove;
        const availableH = Math.max(120, placeBelow ? spaceBelow : spaceAbove);
        menu.style.maxHeight = `${availableH}px`;
        const effectiveH = Math.min(menuH, availableH);
        const clampedTop = placeBelow
            ? Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - effectiveH - 8))
            : Math.max(8, rect.top - effectiveH - 6);
        menu.style.left = `${clampedLeft}px`;
        menu.style.top = `${clampedTop}px`;
        menu.style.transformOrigin = placeBelow ? "0 0" : "0 100%";

        const onDocClick = (ev: MouseEvent) => {
            if (!menu.contains(ev.target as Node)) {
                this.menuDismiss?.();
            }
        };
        const onDocKey = (ev: KeyboardEvent) => {
            if (isImeComposing(ev)) return;
            if (ev.key === "Escape") {
                this.menuDismiss?.();
            }
        };
        const bindTimer = setTimeout(() => {
            if (!menu.isConnected) return;
            document.addEventListener("click", onDocClick);
            document.addEventListener("keydown", onDocKey);
        }, 10);

        this.menuDismiss = () => {
            clearTimeout(bindTimer);
            document.removeEventListener("click", onDocClick);
            document.removeEventListener("keydown", onDocKey);
            menu.remove();
            this.menuDismiss = null;
        };
    }

export async function showClipCleanMenu(this: DialogRuntime, text: string, anchorEl: HTMLElement): Promise<void> {
        const {compactWhitespaceAndLines, formatPanguSpacing, stripMarkdownFormatting, stripUrlTrackingParams, toggleMarkdownBlockquote, tsvToMarkdownTable} = await loadClipboardTools();
        const menu = new Menu("xlc-clip-clean-menu");
        menu.addItem({
            icon: "iconEdit",
            label: this.dualT("dualPanel.cleanBlankLines", "去除多余换行与首尾空行"),
            click: () => {
                const cleaned = compactWhitespaceAndLines(text).result;
                void this.handleCleanResult(cleaned, this.dualT("dualPanel.cleanedBlankLines", "已去除多余换行与空行"));
            },
        });
        menu.addItem({
            icon: "iconLink",
            label: this.dualT("dualPanel.cleanTrackingParams", "去除 URL 跟踪参数 (UTM/spm)"),
            click: () => {
                const cleaned = stripUrlTrackingParams(text).result;
                void this.handleCleanResult(cleaned, this.dualT("dualPanel.cleanedTrackingParams", "已去除 URL 跟踪参数"));
            },
        });
        menu.addItem({
            icon: "iconFont",
            label: this.dualT("dualPanel.cleanPanguSpacing", "中英文间添加盘古空格"),
            click: () => {
                const cleaned = formatPanguSpacing(text).result;
                void this.handleCleanResult(cleaned, this.dualT("dualPanel.cleanedPanguSpacing", "已添加盘古空格"));
            },
        });
        const table = tsvToMarkdownTable(text);
        if (table) {
            menu.addItem({
                icon: "iconTable",
                label: this.dualT("dualPanel.cleanTsvToTable", "制表符转 Markdown 表格 ({rows}行×{cols}列)", {rows: table.rowCount, cols: table.colCount}),
                click: () => {
                    void this.handleCleanResult(table.result, this.dualT("dualPanel.cleanedTsvToTable", "已转为 Markdown 表格 ({rows}行)", {rows: table.rowCount}));
                },
            });
        }
        menu.addItem({
            icon: "iconQuote",
            label: this.dualT("dualPanel.cleanToBlockquote", "转为 Markdown 引用块 (> )"),
            click: () => {
                const cleaned = toggleMarkdownBlockquote(text).result;
                void this.handleCleanResult(cleaned, this.dualT("dualPanel.cleanedBlockquote", "已转为引用块"));
            },
        });
        menu.addItem({
            icon: "iconFormat",
            label: this.dualT("dualPanel.cleanStripMarkdown", "清除 Markdown 格式 (纯文本化)"),
            click: () => {
                const cleaned = stripMarkdownFormatting(text);
                void this.handleCleanResult(cleaned, this.dualT("dualPanel.cleanedStripMarkdown", "已清除 Markdown 格式"));
            },
        });
        const rect = anchorEl.getBoundingClientRect();
        menu.open({
            x: rect.left,
            y: rect.bottom + 4,
            isLeft: true,
        });
    }

export async function handleCleanResult(this: DialogRuntime, cleanedText: string, actionDesc: string): Promise<void> {
        if (!cleanedText) return;
        this.deps.addClipboardHistory?.(cleanedText);
        await this.deps.copyText(cleanedText);
        this.deps.notify?.("info", this.dualT("dualPanel.cleanResultCopied", "{action}，已复制到剪贴板，可直接粘贴或点按插入", {action: actionDesc}));
        this.renderClipPanelContent();
    }

export async function runPrimary(this: DialogRuntime, entry: SearchEntry): Promise<void> {
        const cleanQuery = this.lastQueryText.replace(/^\?+/, "").trim();
        if (cleanQuery) this.deps.addRecentQuery?.(cleanQuery);
        if (this.primaryBusy || this.varFormOpen) return;
        this.actionDispatched = true;
        if ((entry as any)?.isSample) {
            this.primaryBusy = true;
            this.syncPaneActions();
            try {
                const txt = entry.content || entry.summary || entry.title || "";
                const ok = await this.deps.copyProviderPayload(txt);
                if (ok) {
                    if (!this.pinWindow) this.destroy();
                    this.deps.notify?.("info", "已插入示例话术内容");
                }
            } finally {
                this.primaryBusy = false;
                this.syncPaneActions();
            }
            return;
        }
        if (this.deps.defaultActionMode === "copy") {
            this.primaryBusy = true;
            this.syncPaneActions();
            try {
                const cachedInstant = this.instantPlainCache.get(entry.id) ?? entry.instantText;
                const useInstant = !entry.isOmni
                    && typeof cachedInstant === "string"
                    && cachedInstant.length > 0
                    && (entry.varCount ?? 0) === 0
                    && !hasDynamicMacros(cachedInstant)
                    && !cachedInstant.includes("{{xlc:snippet:");
                const raw = useInstant
                    ? cachedInstant
                    : (entry.isOmni ? await this.resolveEntryFullText(entry) : await this.deps.preview(entry.id));
                const plain = useInstant ? cachedInstant : kramdownToPlainText(raw || entry.summary || "");
                const ok = await this.deps.copyProviderPayload(plain);
                if (ok) {
                    if (!entry.isOmni) {
                        try { this.deps.recordUsage?.(entry.id); } catch {}
                    }
                    if (this.deps.autoMinimizeOnDone) {
                        this.destroy();
                        this.deps.notify?.("info", this.deps.t("globalQuickMiniDone"));
                    } else {
                        if (!this.pinWindow) this.destroy();
                        this.deps.notify?.("info", "已复制条目内容到剪贴板");
                    }
                }
            } finally {
                this.primaryBusy = false;
                this.syncPaneActions();
            }
            return;
        }
        if (this.deps.defaultActionMode === "openSource") {
            this.primaryBusy = true;
            this.syncPaneActions();
            try {
                if (!this.pinWindow) this.destroy(true);
                if (entry.isOmni && this.deps.openDocBlock) {
                    await this.deps.openDocBlock(resolveEntryBlockId(entry) || entry.id);
                } else {
                    await this.deps.openSource(entry.id);
                }
            } finally {
                this.primaryBusy = false;
                this.syncPaneActions();
            }
            return;
        }
        await this.insertEntryWithVars(entry, (fills) => this.runActionFor(entry, fills));
    }

export async function runActionFor(this: DialogRuntime, entry: SearchEntry, fills?: Record<string, string>, overrideMode?: InsertMode): Promise<unknown> {
        // 全域检索条目未入库索引，按真实物理块 ID 或 getBlockKramdown 真身直接上屏
        if (entry.isOmni) {
            if (overrideMode === "insert-embed") {
                const targetBlockId = resolveEntryBlockId(entry);
                return this.deps.insertProviderPayload(buildEmbedBlock(targetBlockId), this.insertTarget ?? undefined);
            }
            if (overrideMode === "insert-ref") {
                const targetBlockId = resolveEntryBlockId(entry);
                const anchor = (entry.title || entry.summary || "引用").slice(0, 50).replace(/[\r\n]+/g, " ");
                return this.deps.insertProviderPayload(buildBlockRef(targetBlockId, anchor), this.insertTarget ?? undefined);
            }
            let finalContent = await this.resolveEntryFullText(entry);
            const vault = new LiteralVault(finalContent);
            if (fills) {
                finalContent = expandAsks(finalContent, fills, (v) => vault.seal(v));
            }
            finalContent = vault.unseal(applyAskDefaults(stripCursorToken(finalContent)));
            return this.deps.insertProviderPayload(finalContent, this.insertTarget ?? undefined);
        }
        // 定向插入模式（文档树入口）：插入到指定文档而非活动编辑器
        if (this.insertTarget) {
            const target = this.insertTarget;
            const insertMode = overrideMode === "insert-embed" || overrideMode === "insert-ref" || overrideMode === "insert-content"
                ? overrideMode
                : "insert";
            return this.deps.insertToDoc(entry.id, target.docId, target.hPath, fills, insertMode);
        }
        const mode: InsertMode = overrideMode || (entry.itemType === "blockref" ? "insert-ref" : "insert");
        return fills
            ? this.deps.runActionWithFills(entry.id, mode, fills)
            : this.deps.runAction(entry.id, mode);
    }

export async function runProviderInsert(this: DialogRuntime, row: ProviderRow): Promise<boolean> {
        if (this.primaryBusy || this.varFormOpen) return false;
        this.actionDispatched = true;
        this.primaryBusy = true;
        this.syncPaneActions();
        try {
            const ok = await this.deps.insertProviderPayload(row.payload, this.insertTarget ?? undefined);
            if (ok) {
                if (!this.pinWindow) this.destroy();
                else this.deps.notify?.("info", "已插入（窗口已固定，可连续选择）");
            }
            return Boolean(ok);
        } finally {
            this.primaryBusy = false;
            this.syncPaneActions();
        }
    }

export async function resolveEntryFullText(this: DialogRuntime, entry: SearchEntry): Promise<string> {
        if ((entry as any).isSample) return entry.content || entry.summary || entry.title || "";
        if (entry.isOmni && !entry.id.startsWith("xlc-clip-") && isBlockId(resolveEntryBlockId(entry)) && typeof this.deps.preview === "function") {
            try {
                const full = await this.deps.preview(entry.id);
                if (full) return full;
            } catch {}
            return entry.content || entry.summary || entry.title || "";
        }
        if (entry.content) return entry.content;
        if (typeof this.deps.preview === "function") {
            try {
                const full = await this.deps.preview(entry.id);
                if (full) return full;
            } catch {}
        }
        return entry.summary || entry.title || "";
    }

export async function quickCopyEntry(this: DialogRuntime, entry: SearchEntry): Promise<boolean> {
        const isLibItem = !entry.isOmni && !(entry as any).isSample;
        const cachedInstant = this.instantPlainCache.get(entry.id) ?? entry.instantText;
        if (
            isLibItem
            && typeof cachedInstant === "string"
            && cachedInstant.length > 0
            && (entry.varCount ?? 0) === 0
            && !hasDynamicMacros(cachedInstant)
            && !cachedInstant.includes("{{xlc:snippet:")
        ) {
            const ok = await this.deps.copyText(cachedInstant);
            if (ok) {
                try { this.deps.recordUsage?.(entry.id); } catch {}
            }
            return ok;
        }
        const raw = await this.resolveEntryFullText(entry);
        let text = raw;
        if (isLibItem && (hasDynamicMacros(raw) || raw.includes("{{xlc:snippet:"))) {
            if (this.deps.expandMacrosForCopy) {
                text = await this.deps.expandMacrosForCopy(entry, raw);
            } else {
                const vault = new LiteralVault(raw);
                const enabled = this.deps.placeholdersEnabled?.() ?? true;
                const expanded = applyPlaceholders(
                    raw,
                    new Date(),
                    enabled,
                    null,
                    (v) => vault.seal(v),
                    (v) => vault.unseal(v),
                );
                text = vault.unseal(expanded);
            }
        } else if (isLibItem && (entry.varCount ?? 0) === 0 && raw) {
            const clean = entry.itemType === "text" ? extractCleanPayload(raw) : raw;
            this.instantPlainCache.set(entry.id, clean);
        }
        const ok = await this.deps.copyText(text);
        if (ok && isLibItem) {
            try { this.deps.recordUsage?.(entry.id); } catch {}
        }
        return ok;
    }

export function warmTopInstantCopyCache(this: DialogRuntime): void {
        const candidates = (this.results || []).filter((r) => !r.isOmni && !(r as any).isSample);
        for (const e of candidates) {
            if (typeof e.instantText === "string" && e.instantText.length > 0 && (e.varCount ?? 0) === 0) {
                this.instantPlainCache.set(e.id, e.instantText);
            }
        }
        if (typeof this.deps.preview !== "function") return;
        const usage = this.usageCounts;
        const pinnedIds = new Set(this.deps.getPinnedTopChips?.() ?? []);
        const top5 = candidates
            .filter((e) => (e.varCount ?? 0) === 0 && !this.instantPlainCache.has(e.id))
            .sort((a, b) => {
                const pa = pinnedIds.has(a.id) ? 1 : 0;
                const pb = pinnedIds.has(b.id) ? 1 : 0;
                if (pb !== pa) return pb - pa;
                const ua = usage.get(a.id) ?? 0;
                const ub = usage.get(b.id) ?? 0;
                if (ub !== ua) return ub - ua;
                return (b.updatedAt || 0) - (a.updatedAt || 0);
            })
            .slice(0, 5);
        for (const entry of top5) {
            if (entry.content && !hasDynamicMacros(entry.content) && !entry.content.includes("{{xlc:snippet:")) {
                const clean = entry.itemType === "text" ? extractCleanPayload(entry.content) : entry.content;
                this.instantPlainCache.set(entry.id, clean);
                continue;
            }
            void Promise.resolve(this.deps.preview(entry.id)).then((full) => {
                if (this.isDestroying || !full) return;
                if (!hasDynamicMacros(full) && !full.includes("{{xlc:snippet:")) {
                    const clean = entry.itemType === "text" ? extractCleanPayload(full) : full;
                    this.instantPlainCache.set(entry.id, clean);
                }
            }).catch(() => {});
        }
    }

export async function copyTargetEntry(this: DialogRuntime, entry: SearchEntry): Promise<boolean> {
        if (entry.isOmni) {
            const full = await this.resolveEntryFullText(entry);
            return await this.deps.copyProviderPayload(full);
        }
        const res = await this.deps.runAction(entry.id, "copy");
        return res.ok;
    }

export function promoteClipToCommon(this: DialogRuntime, text: string): void {
        const clean = (text ?? "").trim();
        if (!clean) return;
        const parsed = parseSnippetAnnotations(clean);
        const firstLine = clean.split(/[\r\n]+/)[0]?.slice(0, 30) || this.dualT("dualPanel.clipFallbackTitle", "剪贴板片段");
        const entry: SearchEntry = {
            id: `xlc-clip-now-${Date.now()}`,
            blockId: "",
            libraryDocId: "",
            title: parsed.title ? `📋 ${parsed.title}` : `📋 ${firstLine}`,
            content: clean,
            summary: clean.slice(0, 100).replace(/[\s\r\n]+/g, " "),
            itemType: inferTypeFromText(clean),
            category: "常用",
            tags: ["剪贴板"],
            alias: "",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            isOmni: true,
        };
        if (this.deps.promoteClipboardEntry) {
            const allEntries = this.getPromoteLibraryEntries();
            const catSource = allEntries.length > 0 ? allEntries : this.results;
            const existingCategories = Array.from(new Set(catSource.map((r) => r.category).filter(Boolean)));
            const lastCategory = this.deps.getFilters().category || "常用";
            openPromoteClipDialog({
                t: this.deps.t,
                entry,
                categories: existingCategories,
                defaultCategory: lastCategory,
                entries: allEntries.length > 0 ? allEntries : this.results,
                notify: this.deps.notify,
                onPromote: async (payload) => {
                    const ok = await this.deps.promoteClipboardEntry!(entry, payload);
                    if (ok) {
                        this.deps.notify?.("info", this.dualT("dualPanel.savedAsSnippetPayload", "已将剪贴板内容存为常用语「{title}」", {title: payload.title}));
                        void this.refresh();
                    }
                    return ok;
                },
            });
        } else if (this.deps.createFromOmni) {
            void this.deps.createFromOmni(entry).then((ok) => {
                if (ok) {
                    this.deps.notify?.("info", this.dualT("dualPanel.savedAsSnippetEntry", "已将剪贴板内容存为常用语「{title}」", {title: entry.title}));
                    void this.refresh();
                }
            });
        } else {
            this.deps.newItem(firstLine);
        }
    }

export async function insertClipDirect(this: DialogRuntime, text: string): Promise<boolean> {
        const trimmed = (text ?? "").trim();
        if (!trimmed) {
            this.deps.notify?.("error", this.dualT("dualPanel.clipEmptyError", "剪贴板内容为空"));
            return false;
        }
        try {
            const ok = await this.deps.insertRaw(trimmed, this.insertTarget ?? undefined);
            if (ok) {
                this.deps.notify?.("info", this.dualT("dualPanel.clipInserted", "已将剪贴板内容插入到当前文档"));
                if (!this.pinWindow) {
                    this.destroy();
                }
            } else {
                // 2026-11-21 走查修复：插入失败原先静默（点「⤓ 插入当前」无任何反馈，误以为已插入）
                this.deps.notify?.("error", this.dualT("dualPanel.insertNoCursorError", "插入失败：请确认当前文档中有可用光标后重试"));
            }
            return ok;
        } catch (e) {
            this.deps.notify?.("error", formatKernelErrorForUser(e, "插入失败，请稍后重试"));
            return false;
        }
    }

export function saveClipToCommonViaForm(this: DialogRuntime, text: string): void {
        const clean = (text ?? "").trim();
        if (!clean) return;
        const parsed = parseSnippetAnnotations(clean);
        const cleanText = parsed.cleanText || clean;
        const firstLine = cleanText.split(/[\r\n]+/)[0]?.slice(0, 60).trim() || "剪贴板条目";
        const entry: SearchEntry = {
            id: `xlc-clip-home-${Date.now()}`,
            blockId: "",
            libraryDocId: "",
            title: parsed.title || firstLine,
            content: clean,
            summary: cleanText.slice(0, 100).replace(/[\s\r\n]+/g, " "),
            itemType: inferTypeFromText(cleanText),
            category: "常用",
            tags: Array.from(new Set(["剪贴板", ...parsed.tags].filter(Boolean))),
            alias: "",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            isOmni: true,
        };
        if (this.deps.captureOmniWithForm) {
            this.deps.captureOmniWithForm(entry);
        } else if (this.deps.newWithContent) {
            this.deps.newWithContent(cleanText, {title: parsed.title || firstLine});
        } else {
            this.deps.newItem(parsed.title || firstLine);
        }
    }

export function updateClipboardPauseButtonState(this: DialogRuntime, btn: HTMLButtonElement, compact: boolean): void {
        const paused = Boolean(this.deps.isClipboardPaused?.());
        const remMs = this.deps.getClipboardPausedRemainingMs?.() ?? 0;
        const mins = Math.max(1, Math.ceil(remMs / 60_000));
        btn.setAttribute("aria-pressed", paused ? "true" : "false");
        if (paused) {
            const labelRaw = this.deps.t("clipboardPausedResume", String(mins));
            const label = labelRaw && labelRaw !== "clipboardPausedResume" ? labelRaw : `▶ 已暂停 (${mins}分) · 点击恢复`;
            const tipRaw = this.deps.t("clipboardPausedResumeTip", String(mins));
            const tip = tipRaw && tipRaw !== "clipboardPausedResumeTip" ? tipRaw : `剪贴板记录已暂停（剩余约 ${mins} 分钟），点击立即恢复`;
            btn.textContent = compact ? "▶" : label;
            btn.title = tip;
            btn.setAttribute("aria-label", tip);
        } else {
            const label = this.dualT("clipboardPause15m", "⏸ 暂停记录 15 分钟");
            const tip = this.dualT("clipboardPause15mTip", "暂停记录剪贴板历史 15 分钟（保护敏感复制）");
            btn.textContent = compact ? "⏸" : label;
            btn.title = tip;
            btn.setAttribute("aria-label", tip);
        }
        btn.classList.toggle("xlc-clip-pause-btn--active", paused);
    }

export function buildClipboardPauseButton(this: DialogRuntime, compact = false): HTMLButtonElement {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = compact ? "b3-button b3-button--text xlc-clip-tool-btn xlc-clip-pause-btn" : "xlc-history-clear xlc-clip-pause-btn";
        btn.dataset.xlcControl = "clipboard.pause-15m";
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const res = this.deps.toggleClipboardPause15m?.();
            this.syncClipboardPauseButtons();
            if (res?.paused) {
                this.deps.notify?.("info", this.dualT("clipboardPausedNotice", "已暂停剪贴板历史记录 15 分钟（期间复制内容不会入库）"));
            } else {
                this.deps.notify?.("info", this.dualT("clipboardResumedNotice", "已恢复剪贴板历史记录"));
            }
        });
        this.clipboardPauseButtons.add(btn);
        this.updateClipboardPauseButtonState(btn, compact);
        return btn;
    }

export function syncClipboardPauseButtons(this: DialogRuntime): void {
        for (const btn of this.clipboardPauseButtons) {
            if (!btn.isConnected) {
                this.clipboardPauseButtons.delete(btn);
                continue;
            }
            const compact = btn.classList.contains("xlc-clip-tool-btn");
            this.updateClipboardPauseButtonState(btn, compact);
        }
    }

export async function insertEntryEmbedOrRef(this: DialogRuntime, entry: SearchEntry, kind: "embed" | "ref"): Promise<void> {
        const targetBlockId = resolveEntryBlockId(entry);
        if (!isBlockId(targetBlockId)) {
            this.deps.notify?.("error", kind === "embed" ? "无法嵌入：未关联有效块 ID" : "无法引用：未关联有效块 ID");
            return;
        }
        this.actionDispatched = true;
        await this.runActionFor(entry, undefined, kind === "embed" ? "insert-embed" : "insert-ref");
        if (!this.pinWindow) this.destroy();
    }

export function positionMenuNearAnchor(this: DialogRuntime, menu: HTMLElement, host: Element, anchor?: HTMLElement): void {
        if (!anchor || this.deps.isMobile() || (typeof window !== "undefined" && window.innerWidth <= 640)) {
            return;
        }
        if (!host || typeof anchor.getBoundingClientRect !== "function" || typeof (host as HTMLElement).getBoundingClientRect !== "function") {
            return;
        }
        const hostEl = host as HTMLElement;
        const anchorRect = anchor.getBoundingClientRect();
        const hostRect = hostEl.getBoundingClientRect();
        if (!anchorRect || !hostRect || anchorRect.width <= 0 || hostRect.width <= 0) return;
        const menuRect = menu.getBoundingClientRect();
        const menuW = menuRect.width || 220;
        const menuH = menuRect.height || 200;
        const hostW = hostEl.clientWidth || hostRect.width || window.innerWidth;
        const hostH = hostEl.clientHeight || hostRect.height || window.innerHeight;
        const relLeft = Math.max(8, Math.min(anchorRect.left - hostRect.left, hostW - menuW - 8));
        const spaceBelow = hostRect.bottom - anchorRect.bottom - 8;
        const spaceAbove = anchorRect.top - hostRect.top - 8;
        const placeBelow = spaceBelow >= menuH || spaceBelow >= spaceAbove;
        const relTop = placeBelow
            ? Math.max(8, Math.min(anchorRect.bottom - hostRect.top + 6, hostH - menuH - 8))
            : Math.max(8, anchorRect.top - hostRect.top - menuH - 6);
        menu.style.position = "absolute";
        menu.style.left = `${relLeft}px`;
        menu.style.top = `${relTop}px`;
        menu.style.right = "auto";
        menu.style.bottom = "auto";
        menu.style.transformOrigin = placeBelow ? "0 0" : "0 100%";
    }

export function menuButton(this: DialogRuntime, icon: string, label: string, cls: string, run: () => void | Promise<unknown>): HTMLButtonElement {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = cls;
        btn.setAttribute("role", "menuitem");
        if (typeof btn.setAttribute === "function") {
            btn.setAttribute("aria-label", label);
        }
        const ic = document.createElement("span");
        ic.className = "xlc-menu-ic";
        if (typeof ic.setAttribute === "function") {
            ic.setAttribute("aria-hidden", "true");
        }
        ic.textContent = icon;
        btn.appendChild(ic);
        btn.appendChild(document.createTextNode(label));
        btn.addEventListener("click", () => void run());
        return btn;
    }
