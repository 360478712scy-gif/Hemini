// 只复用酒馆已经交给本轮的开场表单和深度资料。原聊天只用于核对归属，不作为发包内容。
const HeminiFormHistory = (() => {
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
  function plan(ctx, messages, turn, draft, pair) {
    if (!pair || turn.floor !== 1 || turn.automatic || draft.mixed || draft.ambiguous ||
        ctx.chat.length > (turn.type === 'normal' ? 2 : 3) || ctx.chat[2]?.is_user || ctx.chat[2]?.is_system) return;
    const { input, source, at } = pair, index = at - 2, page = messages[index];
    const origin = ctx.chat[0], first = draft.pins.get(page);
    const offset = openingOffset(messages, draft.pins, index);
    if (offset < 0 || page?.role !== 'assistant' || !plain(page) || !plain(input) || !plain(source) ||
        first?.id !== 'chatHistory-' + (offset + 1) || first.role !== 'assistant' || first.text !== page.content ||
        draft.pins.get(input)?.id !== 'chatHistory-' + (offset + 2) || draft.pins.get(source)?.id !== 'chatHistory-' + (offset + 3) ||
        messages.some((m, i) => (i < index || i > at) && m.role !== 'system') ||
        !origin || origin.is_user || origin.is_system || origin.extra?.media?.length || ctx.chat[1].extra?.media?.length ||
        (origin.swipes?.length && origin.swipes[origin.swipe_id ?? 0] !== origin.mes)) return;
    const original = readForm(origin.mes);
    if (!original || !submitted(input.content, original.script)) return;
    const outgoing = readForm(page.content);
    if (!outgoing || outgoing.fields !== original.fields) return;
    // 第一条非系统消息仍须是酒馆的 user 消息。只允许已核实的本轮资料在此处起头。
    // 历史仅配对一次，工具返回显式标注发言人。绝不对已保存的表单再次执行动作。
    const id = 'turn_form_1', name = 'soliumbra_reply';
    const args = JSON.stringify({ game_content: outgoing.compact });
    const response = JSON.stringify({ role: 'user', user_input: input.content });
    const opening = { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: args } }] };
    const result = { role: 'tool', name, tool_call_id: id, content: response };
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
        { zone: 2, role: 'user', source: '本轮世界书', chars: world.content.length },
        { zone: 2, role: 'assistant', source: '开场表单', chars: args.length },
        { zone: 2, role: 'tool', source: '玩家提交', chars: result.content.length });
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
      m.estimate = packed.messages.reduce((sum, item) => sum + AstraContext.cost(item === page ? args : item.content), 0);
    }
    report.notes.push('本轮已核对开场表单和玩家提交，原页面保留在聊天中。用量估算未计工具定义和封装。');
  }
  return { plan, describe };
})();
