// 历史配对只改发送副本。一个已发生的助手回复和紧随其后的玩家输入占用原来的两个位置。
// 不添加第二个可调用的工具，不补发被正则、上下文裁剪、历史清理或插件删掉的内容。
const HeminiTurnHistory = (() => {
  // 只标注已经发生的轮次。PG 对历史和新请求使用同一名称时，实测会直接回普通文字。
  // 该名称不注册到酒馆，也不出现在可调用的 tools 中。
  const archiveName = 'hemini_history';
  function pair(name, id, text, input) {
    const args = JSON.stringify({ game_content: text });
    const response = JSON.stringify({ role: 'user', user_input: input });
    const opening = { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: args } }] };
    const result = { role: 'tool', name, tool_call_id: id, content: response };
    return { opening, result, args, response };
  }
  const plain = m => m.content.trim() && Object.keys(m).every(k => k === 'role' || k === 'content') &&
    !/<%|%>|data:[^\s,]{1,128};base64,|<(?:script|iframe|!doctype|html)\b/i.test(m.content);
  const history = (r, role) => r && !r.owner && !r.world && /^chatHistory-\d+$/.test(r.id) &&
    r.msg.role === role && plain(r.msg);

  // 转接端可能单独提取系统规则。检查提取后的回合边界，原消息和规则位置不动。
  function validBoundaries(messages) {
    let prev;
    for (const m of messages) {
      if (m.tool_calls && (m.role !== 'assistant' || (prev !== 'user' && prev !== 'tool'))) return false;
      if (m.role === 'system') continue;
      prev = m.role;
    }
    return true;
  }

  function plan(ctx, data, turn, draft, status) {
    const rows = draft.pairRows, messages = data.messages, report = turn.report;
    const skip = why => { status.pairSkip = why; };
    if (turn.floor < 2) return skip('保留开场和首次发言');
    if (ctx.ToolManager?.tools?.some(t => (t?.name || t?.toFunctionOpenAI?.()?.function?.name) === archiveName))
      return skip('已有同名工具');
    if (!draft.valid || !rows || rows.length !== messages.length || rows.some((r,i) => r.msg !== messages[i]) ||
        !Object.getOwnPropertyDescriptor(data, 'messages')?.writable)
      return skip('消息来源不完整');
    const last = rows.findLastIndex(r => r.msg.role !== 'system' && !r.world);
    const first = rows.findIndex(r => r.msg.role === 'user' && !r.world);
    if (first < 0 || first >= last - 1 || !history(rows[first], 'user'))
      return skip('保留开场和首次发言');
    const available = Number(ctx.chatCompletionSettings.openai_max_context) -
      AstraContext.outputLimit(data) - report.metrics?.estimate;
    if (!Number.isFinite(available) || available < 2048) return skip('上下文余量不足');
    const copy = messages.slice(), changes = [];
    let extra = 0;
    // 从真实的当前玩家楼倒推。遇到深度插入、连续发言、具名消息或已隐藏的楼层就停。
    // 不跨过中间楼层寻找搭档。当前轮无法配对时完全沿用原请求。
    for (let at = last, floor = turn.floor; at - 1 > first && floor > 0; at -= 2, floor -= 2) {
      const a = rows[at - 1], b = rows[at], player = ctx.chat[floor], reply = ctx.chat[floor - 1];
      if (!history(a,'assistant') || !history(b,'user') ||
          b.id !== 'chatHistory-' + (Number(a.id.slice('chatHistory-'.length)) + 1) ||
          !player?.is_user || player.is_system || player.mes !== b.msg.content ||
          !reply || reply.is_user || reply.is_system || reply.extra?.media?.length || player.extra?.media?.length) break;
      const { opening, result, args, response } = pair(archiveName, 'turn_hm_' + floor, a.msg.content, b.msg.content);
      // 为 JSON 转义和每组的两条封装留余量。只看当轮，不长期保存序列化副本。
      extra += 128 + args.length + response.length - a.msg.content.length - b.msg.content.length;
      if (extra > available - 1024) {
        if (!changes.length) return skip('上下文余量不足');
        break;
      }
      copy[at - 1] = opening;
      copy[at] = result;
      changes.push({ at: at - 1, chars: args.length, tokens: AstraContext.cost(args) },
        { at, chars: response.length, tokens: AstraContext.cost(response) });
    }
    if (!changes.length) return skip('当前发言与上一条回复无法逐条核对');
    if (!validBoundaries(copy)) return skip('工具记录前缺少可核对的玩家发言');
    return { messages: copy, changes };
  }
  function describe(report, snap, changes) {
    const m = report.metrics;
    report.channel.pairs = changes.length / 2;
    // 原始前缀比较已不代表转换后的工具参数。不向预览、日志或旧轮快照泄露工具内容。
    snap.toolHistory = true;
    snap.wire = null;
    delete report.lcp;
    delete report.bytes;
    m.tools += changes.length;
    for (const { at, chars, tokens } of changes) {
      const item = report.layout[at], answer = item.role === 'assistant';
      const role = answer ? 'assistant' : 'tool';
      m.chars += chars - item.chars;
      m.estimate += tokens - item.tokens;
      m.breakdown[item.category] = (m.breakdown[item.category] || 0) + tokens - item.tokens;
      Object.assign(item, { chars, tokens, role, source: answer ? '已配对回复' : '已配对发言' });
      if (report.preview) report.preview.messages[at] = { role, content: '〔工具内容已省略〕' };
    }
    report.notes.push('估算包含配对内容，不含工具定义和外层封装。');
  }
  return { pair, plan, describe, validBoundaries };
})();
