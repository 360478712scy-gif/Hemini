// 酒馆“把消息文字变成页面内容”这条流水线的本地复刻（照 SillyTavern 1.19.0 源码抄写）。
// 只用于本地预览和自测，结论以真实酒馆为准。
//
// 对应的酒馆源码位置：
//   public/scripts/extensions/regex/engine.js  runRegexScript
//   public/scripts/utils.js                    regexFromString
//   public/scripts/power-user.js               fixMarkdown
//   public/script.js                           messageFormatting / reloadMarkdownProcessor
//   public/scripts/showdown-underscore.js      markdownUnderscoreExt
//   public/scripts/chats.js                    encodeStyleTags / decodeStyleTags / addDOMPurifyHooks
//
// DOMPurify（HTML 净化）需要浏览器环境，这里只复刻其中“给类名加 custom- 前缀”的那一步。

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ST_ROOT = process.env.ST_ROOT || path.join(os.homedir(), 'Desktop', 'SillyTavern');

let libs;
/** 借用酒馆自带的 showdown（Markdown 转换）和 css-tools（样式解析）；找不到就返回 null。 */
export async function loadLibs() {
  if (libs !== undefined) return libs;
  try {
    const require = createRequire(path.join(ST_ROOT, 'package.json'));
    const showdown = require('showdown');
    const cssPath = path.join(ST_ROOT, 'node_modules/@adobe/css-tools/dist/esm/adobe-css-tools.mjs');
    if (!fs.existsSync(cssPath)) throw new Error('css-tools not found');
    const cssMod = await import(pathToFileURL(cssPath).href);
    const css = cssMod.default ?? cssMod;
    libs = { showdown, css };
  } catch (error) {
    libs = null;
  }
  return libs;
}

export function regexFromString(input) {
  try {
    const m = input.match(/(\/?)(.+)\1([a-z]*)/i);
    if (m[3] && !/^(?!.*?(.).*?\1)[gmixXsuUAJ]+$/.test(m[3])) return RegExp(input);
    return new RegExp(m[2], m[3]);
  } catch {
    return undefined;
  }
}

/** 正则替换这一步（不含宏替换）。 */
export function runRegexScript(script, rawString) {
  if (!script || script.disabled || !script.findRegex || !rawString) return rawString;
  const findRegex = regexFromString(script.findRegex);
  if (!findRegex) return rawString;
  return rawString.replace(findRegex, function (match) {
    const args = [...arguments];
    const replaceString = script.replaceString.replace(/{{match}}/gi, '$0');
    return replaceString.replaceAll(/\$(\d+)|\$<([^>]+)>/g, (_, num, groupName) => {
      if (num) {
        match = args[Number(num)];
      } else if (groupName) {
        const groups = args[args.length - 1];
        match = groups && typeof groups === 'object' && groups[groupName];
      }
      if (!match) return '';
      let out = match;
      for (const t of script.trimStrings ?? []) out = out.replaceAll(t, '');
      return out;
    });
  });
}

const isOdd = (n) => n % 2 !== 0;
const countOccurrences = (s, ch) => s.split(ch).length - 1;

export function fixMarkdown(text, forDisplay) {
  const format = /([*_]{1,2})([\s\S]*?)\1/gm;
  const matches = [];
  let match;
  while ((match = format.exec(text)) !== null) matches.push(match);
  let newText = text;
  for (let i = matches.length - 1; i >= 0; i--) {
    const matchText = matches[i][0];
    const replacementText = matchText.replace(/(\*|_)([\t    -   　﻿]+)|([\t    -   　﻿]+)(\*|_)/g, '$1$4');
    newText = newText.slice(0, matches[i].index) + replacementText + newText.slice(matches[i].index + matchText.length);
  }
  if (!forDisplay) return newText;
  const splitText = newText.split('\n');
  for (let index = 0; index < splitText.length; index++) {
    const line = splitText[index];
    for (const char of ['*', '"']) {
      if (line.includes(char) && isOdd(countOccurrences(line, char))) {
        splitText[index] = line.trimEnd() + char;
      }
    }
  }
  return splitText.join('\n');
}

/** 给引号里的台词包 <q>。legacy=true 时用旧版写法（不会跳过 <style>）。 */
export function wrapQuotes(mes, { legacy = false } = {}) {
  mes = mes.replace(/<([^>]+)>/g, (_, contents) => '<' + contents.replace(/"/g, '￾') + '>');
  const re = legacy
    ? /```[\s\S]*?```|``[\s\S]*?``|`[\s\S]*?`|(".*?")|(“.*?”)|(«.*?»)|(「.*?」)|(『.*?』)|(＂.*?＂)/gm
    : /<style>[\s\S]*?<\/style>|```[\s\S]*?```|~~~[\s\S]*?~~~|``[\s\S]*?``|`[\s\S]*?`|(".*?")|(“.*?”)|(«.*?»)|(「.*?」)|(『.*?』)|(＂.*?＂)/gim;
  mes = mes.replace(re, (match, p1, p2, p3, p4, p5, p6) => {
    if (p1) return `<q>"${p1.slice(1, -1)}"</q>`;
    if (p2) return `<q>“${p2.slice(1, -1)}”</q>`;
    if (p3) return `<q>«${p3.slice(1, -1)}»</q>`;
    if (p4) return `<q>「${p4.slice(1, -1)}」</q>`;
    if (p5) return `<q>『${p5.slice(1, -1)}』</q>`;
    if (p6) return `<q>＂${p6.slice(1, -1)}＂</q>`;
    return match;
  });
  return mes.replace(/￾/g, '"');
}

const markdownUnderscoreExt = () => [{
  type: 'output',
  regex: new RegExp('(<code(?:\\s+[^>]*)?>[\\s\\S]*?<\\/code>|<style(?:\\s+[^>]*)?>[\\s\\S]*?<\\/style>)|\\b(?<!_)_(?!_)(.*?)(?<!_)_(?!_)\\b', 'gi'),
  replace: (match, tagContent, italicContent) => {
    if (tagContent) return match;
    if (italicContent) return '<em>' + italicContent + '</em>';
    return match;
  },
}];

export function makeHtml(showdown, mes) {
  const converter = new showdown.Converter({
    emoji: true,
    literalMidWordUnderscores: true,
    parseImgDimensions: true,
    tables: true,
    underline: true,
    simpleLineBreaks: true,
    strikethrough: true,
    disableForced4SpacesIndentedSublists: true,
    extensions: [markdownUnderscoreExt()],
  });
  return converter.makeHtml(mes).trim();
}

/** 样式改写：给选择器加 .mes_text 前缀、给类名加 custom-。legacy=true 时用旧版的简单改法。 */
export function rewriteStyles(css, html, { legacy = false, mediaAllowed = false, prefix = '.mes_text ' } = {}) {
  const sanitizeSimpleSelector = (selector) => selector.split(/\s+/).map((part) =>
    part.replace(/\.([\w-]+)/g, (match, className) => className.startsWith('custom-') ? match : `.custom-${className}`),
  ).join(' ');
  const sanitizeSelector = (selector) => {
    if (legacy) {
      return selector.split(' ').map((v) => v.startsWith('.') ? '.custom-' + v.substring(1) : v).join(' ');
    }
    const pseudoRegex = /:(has|not|where|is|matches|any)\(([^)]+)\)/g;
    selector = selector.replace(pseudoRegex, (match, pseudoClass, content) => `:${pseudoClass}(${sanitizeSimpleSelector(content)})`);
    return sanitizeSimpleSelector(selector);
  };
  const sanitizeRule = (rule) => {
    if (Array.isArray(rule.selectors)) {
      for (let i = 0; i < rule.selectors.length; i++) {
        if (rule.selectors[i]) rule.selectors[i] = prefix + sanitizeSelector(rule.selectors[i]);
      }
    }
    if (!mediaAllowed && Array.isArray(rule.declarations) && rule.declarations.length > 0) {
      rule.declarations = rule.declarations.filter((d) => !d.value.includes('://'));
    }
  };
  const sanitizeRuleSet = (ruleSet) => {
    if (Array.isArray(ruleSet.selectors) || Array.isArray(ruleSet.declarations)) sanitizeRule(ruleSet);
    if (Array.isArray(ruleSet.rules)) {
      ruleSet.rules = ruleSet.rules.filter((rule) => rule.type !== 'import');
      for (const mediaRule of ruleSet.rules) sanitizeRuleSet(mediaRule);
    }
  };
  const errors = [];
  const out = html.replaceAll(/<style>(.+?)<\/style>/gims, (_, style) => {
    try {
      const roundTripped = decodeURIComponent(encodeURIComponent(style)).replaceAll(/<br\/>/g, '');
      const ast = css.parse(roundTripped);
      if (ast?.stylesheet) sanitizeRuleSet(ast.stylesheet);
      return `<style>${css.stringify(ast)}</style>`;
    } catch (error) {
      errors.push(String(error));
      return `CSS ERROR: ${error}`;
    }
  });
  return { html: out, errors };
}

/** DOMPurify 钩子里“给 class 加前缀”的那一步。 */
export function prefixClasses(html) {
  return html.replace(/\sclass="([^"]*)"/g, (_, value) => {
    const next = value.split(' ').map((v) => (v.startsWith('fa-') || v.startsWith('note-') || v === 'monospace') ? v : 'custom-' + v).join(' ');
    return ` class="${next}"`;
  });
}

/**
 * 整条显示流水线：正则 → 自动修 Markdown → 引号包 <q> → Markdown 转 HTML → 样式改写 + 类名前缀。
 * 返回各阶段结果，方便定位是哪一步出的问题。
 */
export async function renderForDisplay(text, script, { legacy = false, autoFixMarkdown = true } = {}) {
  const lib = await loadLibs();
  const stages = {};
  stages.regex = runRegexScript(script, text);
  stages.fixed = autoFixMarkdown ? fixMarkdown(stages.regex, true) : stages.regex;
  stages.quoted = wrapQuotes(stages.fixed, { legacy });
  if (!lib) {
    stages.libsMissing = true;
    stages.html = stages.quoted;
    return stages;
  }
  stages.markdown = makeHtml(lib.showdown, stages.quoted);
  const styled = rewriteStyles(lib.css, stages.markdown, { legacy });
  stages.cssErrors = styled.errors;
  stages.html = prefixClasses(styled.html);
  return stages;
}
