// 只复用酒馆已经交给本轮的开场表单和深度资料。原聊天只用于核对归属，不作为发包内容。
const HeminiFormHistory = (() => {
  // 页面只作为已提交表单的文字资料。按原串切片，绝不挂载 DOM 或请求资源。
  // 只动容器中标签之间的行首缩进，保护属性、标签正文、输入值和图标。
  function compactLayout(page) {
    const token = /<!--[\s\S]*?-->|<!doctype html>|<(\/?)([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/iy;
    const stack = [], output = [];
    let cursor = 0;
    for (;;) {
      const at = page.indexOf('<', cursor);
      if (at < 0) break;
      token.lastIndex = at;
      const match = token.exec(page);
      if (!match) return page;
      let [tag, closing, name] = match;
      name = name?.toLowerCase();
      const parent = stack.at(-1);
      if ((parent === 'textarea' || parent === 'title') && (!closing || name !== parent)) return page;
      const gap = page.slice(cursor, at);
      const indent = /^(?:head|body|div|header|form|details)$/.test(parent) && /^[\r\n\t ]+$/.test(gap);
      output.push(indent ? gap.replace(/\n[ \t]+/g, '\n') : gap);
      if (closing) {
        if (stack.pop() !== name) return page;
      } else if (name) {
        if (/^(?:svg|math|xmp|plaintext|noembed)$/.test(name) || stack.length > 96) return page;
        if (!/^(?:meta|link|input|br|hr|img|area|base|col|embed|source|track|wbr)$/.test(name) && !tag.endsWith('/>'))
          stack.push(name);
        if (parent === 'head' && (/^<meta\s+name="viewport"\s+content="[\w=., \t-]+"\s*\/?>$/i.test(tag) ||
            /^<link\s+rel="stylesheet"\s+href="https?:\/\/[^"<>\s]+"\s*\/?>$/i.test(tag))) tag = '';
        if (name === 'div' || name === 'form' || name === 'input') {
          // 整段跳过引号里的文字，不能把 placeholder、title 中的属性示例当成属性。
          tag = tag.replace(/"[^"]*"|'[^']*'|[ \t](?:style="padding: *\d[\d. pxemr%]*;?"|onsubmit="return false;?"|autocomplete="off")(?=[\s/>])/gi,
            part => /^[ \t]/.test(part) ? '' : part);
        }
      }
      output.push(tag);
      cursor = token.lastIndex;
    }
    if (stack.length) return page;
    output.push(page.slice(cursor));
    return output.join('');
  }
  // 只接受完整、独占开场的交互表单。仅操作请求副本，不挂载、解析或执行页面。
  function readForm(text) {
    if (typeof text !== 'string' || text.length < 4096 || text.length > 256000 ||
        !/^\s*\x60{3}html[ \t]*\r?\n\s*<!doctype html>\s*<html(?:\s[^<>]*)?>/i.test(text) ||
        !/<\/html>\s*\x60{3}(?:\s*<StatusPlaceHolderImpl\s*\/>)?\s*$/i.test(text) ||
        text.split('\x60\x60\x60', 4).length !== 3 ||
        /<%|%>|\{\{|<\s*(?:iframe|template|noscript|pre|code|UpdateVariable|think(?:ing)?|story_body|game)\b|data:[^\s,]{1,128};base64,/i.test(text)) return;
    const expected = ['html','head','style','/style','/head','body','form','/form','script','/script','/body','/html'];
    const positions = [];
    for (const part of text.matchAll(/<(\/?)(html|head|style|body|script|form)(?=[\s/>])[^<>]*>/ig)) {
      if (expected[positions.length] !== part[1] + part[2].toLowerCase() || /\/\s*>$/.test(part[0])) return;
      positions.push({ at: part.index, end: part.index + part[0].length });
    }
    if (positions.length !== expected.length) return;
    const element = i => text.slice(positions[i].at, positions[i].end);
    const inside = i => text.slice(positions[i].end, positions[i + 1].at);
    if (!/^<style>$/i.test(element(2)) || !/^<script>$/i.test(element(8)) ||
        !/<(?:input|textarea|select)\b/i.test(inside(6)) ||
        !/\b(?:triggerSlash|sendUserMessage|createChatMessages|send_textarea)\b/.test(inside(8))) return;
    const compact = text.slice(0, positions[2].at) + text.slice(positions[3].end, positions[8].at) + text.slice(positions[9].end);
    if (text.length - compact.length < 2048) return;
    return { compact, fields: inside(6).replace(/\s+/g, ' '), script: inside(8) };
  }

  // 不能仅凭第一楼有网页就把下一句当表单。首尾、段落、非重叠的内文标记都须来自同一页。
  function submitted(value, script) {
    if (typeof value !== 'string' || value.length < 72 || value.length > 8192 ||
        !/[\r\n]/.test(value) || /<%|%>|\{\{|<script\b|data:[^\s,]{1,128};base64,/i.test(value)) return false;
    // 表单可能用一个完整的 Markdown 围栏承载选项。只核对边界，提交内容逐字保留。
    if (value.includes('\x60\x60\x60') && (value.split('\x60\x60\x60', 4).length !== 3 ||
        !/^\x60{3}[\w-]*[ \t]*\r?\n[\s\S]*?\n\x60{3}[ \t]*\r?$/m.test(value))) return false;
    const s = value.trim();
    if (s.length < 72) return false;
    const head = s.slice(0, 8), tail = s.slice(-8);
    if (head === tail || !script.includes(head) || !script.includes(tail)) return false;
    let hit;
    for (let i = 8; i + 16 <= Math.min(s.length - 8, 1032); i += 16) {
      const part = s.slice(i, i + 16);
      if (!/[\p{L}\p{N}]/u.test(part) || part === hit || !script.includes(part)) continue;
      if (hit != null) return true;
      hit = part;
    }
    return false;
  }
  const plain = msg => typeof msg?.content === 'string' &&
    Object.keys(msg).every(k => k === 'role' || k === 'content');
  // MVU 在 SETTINGS_READY 清除行尾状态栏占位。仅容许末尾这一次删除，
  // 实际发包仍取酒馆的最终内容，不能从原楼补回已被其他插件删除的内容。
  const sameOpening = (pinned, current) => pinned === current ||
    (typeof pinned === 'string' && pinned === current + '\n<StatusPlaceHolderImpl/>');
  // 开启合并系统消息后，深度编号不再可靠。只处理仍在原位的开场，
  // 不补回被隐藏的楼层，不改动任何其他消息或工具。
  function compactMerged(ctx, rows, draft, floor, report) {
    const pin = draft.mergedPage, origin = ctx.chat?.[0], player = ctx.chat?.[floor];
    const i = rows.findIndex(r => r.msg.role !== 'system'), m = rows[i]?.msg;
    if (!pin || m !== pin.msg || m.role !== 'assistant' || !plain(m) || !sameOpening(pin.text,m.content) ||
        !origin || origin.is_user || origin.is_system || origin.extra?.media?.length ||
        (origin.swipes?.length && origin.swipes[origin.swipe_id ?? 0] !== origin.mes) ||
        floor < 1 || !player?.is_user || player.is_system || player.extra?.media?.length ||
        (floor === 1 && (rows[i+1]?.msg.role !== 'user' || rows[i+1].msg.content !== player.mes))) return;
    const saved = readForm(origin.mes);
    if (!saved || (floor === 1 && !submitted(player.mes,saved.script))) return;
    const page = readForm(m.content);
    if (!page || page.fields !== saved.fields) return;
    const content = compactLayout(page.compact);
    rows[i].msg = { ...m, content };
    rows[i].layer = '开场表单';
    rows[i].category = 'history';
    report.saved += m.content.length - content.length;
    report.mergedForm = i;
  }
  // ST 把开场前的深度规则计入 chatHistory。仅接受原位、可逐条核实的系统消息。
  function openingOffset(messages, pins, index) {
    for (let i = index - 1; i >= 0; --i) {
      const msg = messages[i], pin = pins.get(msg);
      if (!pin || msg.role !== 'system' || pin.role !== 'system' || pin.text !== msg.content) return -1;
      if (pin.id === 'newMainChat') {
        for (let j = i + 1; j < index; ++j) {
          if (pins.get(messages[j]).id !== 'chatHistory-' + (j - i)) return -1;
        }
        return index - i - 1;
      }
      if (!plain(msg)) return -1;
    }
    return -1;
  }
  // 后续轮次可能已经隐藏表单提交。只验证仍在发包里的开场，不读取或补回首次提交。
  function earlier(ctx, messages, draft, index) {
    const page = messages[index], pin = draft.pins?.get(page), origin = ctx.chat?.[0];
    if (!pin || page.role !== 'assistant' || !plain(page) || pin.role !== 'assistant' ||
        !sameOpening(pin.text,page.content) || !origin || origin.is_user || origin.is_system ||
        origin.extra?.media?.length || (origin.swipes?.length && origin.swipes[origin.swipe_id ?? 0] !== origin.mes)) return;
    const offset = openingOffset(messages,draft.pins,index);
    if (offset < 0 || pin.id !== 'chatHistory-' + (offset+1)) return;
    const saved = readForm(origin.mes), current = saved && readForm(page.content);
    if (current && current.fields === saved.fields) return compactLayout(current.compact);
  }
  // 第二轮起表单提交可能已由角色卡隐藏。只精简仍在请求里的原开场；
  // 不重新配对，不恢复历史，不移动中间的系统条目。
  function follow(ctx, messages, turn, draft) {
    const player = ctx.chat?.[turn.floor];
    if (!(turn.floor > 1) || !player?.is_user || player.is_system || player.extra?.media?.length ||
        turn.automatic || !draft?.valid || draft.packets?.length ||
        draft.automatic || draft.mixed || draft.ambiguous) return;
    const index = messages.findIndex(m => m.role !== 'system');
    const page = messages[index];
    if (!page || page.role !== 'assistant' || page.content?.length < 4096) return;
    const compact = earlier(ctx, messages, draft, index);
    if (!compact || compact.length >= page.content.length) return;
    const copy = messages.slice();
    copy[index] = { ...page, content: compact };
    return { messages: copy, index, saved: page.content.length - compact.length };
  }
  function describeFollow(report, snap, follow) {
    const {index, messages, saved} = follow;
    if (follow.first) report.channel.form = true;
    else report.channel.formHistory = true;
    report.saved = (report.saved || 0) + saved;
    snap.toolForm = true;
    snap.wire = null;
    delete report.lcp;
    delete report.bytes;
    const row = report.layout?.[index], m = report.metrics;
    if (row && m) {
      const text = messages[index].content, tokens = AstraContext.cost(text);
      const delta = tokens - (row.tokens || 0);
      m.chars = Math.max(0, m.chars - saved);
      m.estimate = Math.max(0, m.estimate + delta);
      if (m.breakdown) m.breakdown[row.category] = (m.breakdown[row.category] || 0) + delta;
      Object.assign(row, {source:'开场表单', chars:text.length, tokens});
    }
    const view = report.preview?.messages;
    if (Array.isArray(view) && view[index]?.role === 'assistant' && (!follow.first || view[index+1]?.role === 'user')) {
      view[index] = { role:'assistant', content:'〔表单内容已省略〕' };
      if (follow.first) view[index+1] = { role:'user', content:'〔玩家提交已省略〕' };
    } else if (report.preview) delete report.preview;
    report.notes.push('已从本轮开场表单副本省去样式和脚本，原页面和历史顺序保留。');
  }

  function verify(ctx, messages, turn, draft, pair) {
    if (!pair || turn.floor !== 1 || turn.automatic || draft.mixed || draft.ambiguous ||
        ctx.chat.length > (turn.type === 'normal' ? 2 : 3) || ctx.chat[2]?.is_user || ctx.chat[2]?.is_system) return;
    const { input, source, at } = pair, index = at - 2, page = messages[index];
    const origin = ctx.chat[0], first = draft.pins.get(page);
    const offset = openingOffset(messages, draft.pins, index);
    if (offset < 0 || page?.role !== 'assistant' || !plain(page) || !plain(input) || (source && !plain(source)) ||
        first?.id !== 'chatHistory-' + (offset + 1) || first.role !== 'assistant' || !sameOpening(first.text, page.content) ||
        draft.pins.get(input)?.id !== 'chatHistory-' + (offset + 2) || (source && draft.pins.get(source)?.id !== 'chatHistory-' + (offset + 3)) ||
        messages.some((m, i) => (i < index || i > at) && m.role !== 'system') ||
        !origin || origin.is_user || origin.is_system || origin.extra?.media?.length || ctx.chat[1].extra?.media?.length ||
        (origin.swipes?.length && origin.swipes[origin.swipe_id ?? 0] !== origin.mes)) return;
    const original = readForm(origin.mes);
    if (!original || !submitted(input.content, original.script)) return;
    const outgoing = readForm(page.content);
    if (!outgoing || outgoing.fields !== original.fields) return;
    outgoing.compact = compactLayout(outgoing.compact);
    return { index, page, outgoing };
  }

  // 所有聊天补全连接均可原位精简。没有深度世界书时，末条必须正是玩家本轮提交。
  // 不合并消息，不写入工具或改变角色。已识别的配对继续使用工具通道原有格式。
  function compact(ctx, messages, turn, draft, pair) {
    if (!draft?.valid || draft.packets?.length || draft.automatic || draft.ambiguous || draft.mixed) return;
    if (turn.floor > 1) return follow(ctx, messages, turn, draft);
    if (turn.floor !== 1) return;
    if (!pair) {
      const last = messages.findLastIndex(m => m.role !== 'system');
      const input = messages[last], player = ctx.chat?.[1], pin = draft.pins?.get(input);
      if (input?.role !== 'user' || !player?.is_user || player.is_system || player.mes !== input.content ||
          pin?.role !== 'user' || pin.text !== input.content) return;
      pair = { input, at:last + 1 };
    }
    const match = verify(ctx, messages, turn, draft, pair);
    if (!match) return;
    const {index, page, outgoing} = match;
    const copy = messages.slice();
    copy[index] = { ...page, content:outgoing.compact };
    return { messages:copy, index, saved:page.content.length - outgoing.compact.length, first:true };
  }

  function plan(ctx, messages, turn, draft, pair) {
    if (!pair?.source) return;
    const match = verify(ctx, messages, turn, draft, pair);
    if (!match) return;
    const {input, source, at} = pair, {index, page, outgoing} = match;
    // 第一条非系统消息仍须是酒馆的 user 消息。只允许已核实的本轮资料在此处起头。
    // 历史仅配对一次，工具返回显式标注发言人。绝不对已保存的表单再次执行动作。
    const { opening, result, args, response } = HeminiTurnHistory.pair('soliumbra_reply', 'turn_form_1', outgoing.compact, input.content);
    const saved = page.content.length + input.content.length - args.length - response.length;
    if (saved < 1024 || JSON.stringify([page, input]).length <= JSON.stringify([opening, result]).length) return;
    const copy = messages.slice();
    copy.splice(index, 3, source, opening, result);
    return { messages: copy, at, form: { index, saved } };
  }

  function describe(report, snap, packed) {
    const { index, saved } = packed.form, [world, page, result] = packed.messages.slice(index, index + 3);
    const args = page.tool_calls[0].function.arguments;
    report.channel.form = true;
    report.saved = (report.saved || 0) + saved;
    snap.toolForm = true;
    // 旧的纯文本前缀不能代表带有工具历史的实际请求。也不保留原页面的字节副本。
    snap.wire = null;
    delete report.lcp;
    delete report.bytes;
    const layout = report.layout;
    if (Array.isArray(layout) && layout[packed.at]) {
      layout.splice(index, 3,
        { zone: 2, role: 'user', source: '本轮世界书', chars: world.content.length, category: 'lore', tokens: AstraContext.cost(world.content) },
        { zone: 2, role: 'assistant', source: '开场表单', chars: args.length, category: 'history', tokens: AstraContext.cost(args) },
        { zone: 2, role: 'tool', source: '玩家提交', chars: result.content.length, category: 'turn', tokens: AstraContext.cost(result.content) });
    }
    const view = report.preview?.messages;
    if (Array.isArray(view) && view[packed.at]?.role === 'user') {
      view.splice(index, 3, view[packed.at],
        { role: 'assistant', content: '〔表单内容已省略〕' }, { role: 'tool', content: '〔玩家提交已省略〕' });
    } else if (report.preview) delete report.preview;
    const m = report.metrics;
    if (m) {
      m.chars = Math.max(0, (m.chars || 0) - saved);
      m.tools = (m.tools || 0) + 2;
      if (m.breakdown && Array.isArray(layout)) {
        m.breakdown = {};
        for (const { category, tokens } of layout)
          if (tokens && category) m.breakdown[category] = (m.breakdown[category] || 0) + tokens;
      }
      m.estimate = packed.messages.reduce((sum, item) => sum + AstraContext.cost(item === page ? args : item.content), 0);
    }
    report.notes.push('本轮已核对开场表单和玩家提交，原页面保留在聊天中。用量估算未计工具定义和封装。');
  }
  return { plan, earlier, describe, compact, compactMerged, describeFollow };
})();
