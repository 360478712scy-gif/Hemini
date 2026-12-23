// @hemini-tool-body 2
// 工具正文只负责本轮传输。酒馆负责发包、停止、流式渲染、候选、事件和存档。
// 对应 ST 1.19 public/scripts/openai.js sendOpenAIRequest 和 script.js StreamingProcessor.generate。
const HeminiToolBody = (() => {
  const name = 'soliumbra_reply';
  // 原独立脚本在切换预设时可能仍被父页面持有。只提示，不注销别人的函数或处理器。
  function legacyActive(ctx) {
    try {
      const legacy = W.__heminiToolChannelRuntime;
      if (typeof legacy?.handler !== 'function' || typeof legacy?.dispose !== 'function') return false;
      return ctx?.ToolManager?.tools?.some(t => {
        const fn = t?.name ? t : t?.toFunctionOpenAI?.()?.function;
        if (fn?.name !== name) return false;
        const properties = fn.parameters?.properties ?? t.toFunctionOpenAI?.()?.function?.parameters?.properties;
        return properties?.think_nya?.type === 'string' && properties?.game_content?.type === 'string';
      }) === true;
    } catch { return false; }
  }
  // 早期独立脚本把回调挂在酒馆主窗口。它的 dispose 使用 off，本机 ST 只有
  // removeListener，重复加载会累积多个旧回调。只清理核对过的本项目旧实现。
  function retireLegacy(ctx) {
    try {
      const old = W.__heminiToolChannelRuntime;
      if (!old || typeof old.handler !== 'function' || typeof old.dispose !== 'function' ||
          (ctx.streamingProcessor && !ctx.streamingProcessor.isFinished)) return false;
      const scripts = ctx.chatCompletionSettings?.extensions?.tavern_helper?.scripts;
      if (!Array.isArray(scripts) || !scripts.some(s => s?.enabled !== false &&
          typeof s.content === 'string' && /^\/\/ @hemini-tool-body 2\r?$/m.test(s.content)) ||
          scripts.some(s => s?.enabled !== false && /^\s*const RUNTIME_KEY = '__heminiToolChannelRuntime';\s*$/m.test(s?.content))) return false;
      const es = ctx.eventSource, key = ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY;
      const list = es?.events?.[key], remove = es?.removeListener || es?.off;
      const stampFn = fn => heminiStamp(Function.prototype.toString.call(fn).replace(/\r\n?/g,'\n'));
      if (!Array.isArray(list) || !list.includes(old.handler) || typeof remove !== 'function' ||
          stampFn(old.handler) !== '604.1961529900.2147844958' || stampFn(old.dispose) !== '131.315902356.1728267604') return false;
      const tools = ctx.ToolManager?.tools;
      if (!Array.isArray(tools)) return false;
      const matches = tools.filter(t => (t.name || t.toFunctionOpenAI?.()?.function?.name) === name);
      if (matches.length > 1) return false;
      const tool = matches[0];
      if (tool && (tool.displayName !== 'Hemini · 工具通道' || tool.stealth !== true ||
          heminiStamp(JSON.stringify(tool.toFunctionOpenAI().function)) !== '267.698011685.237060167' ||
          typeof ctx.unregisterFunctionTool !== 'function')) return false;
      const stale = list.filter(fn => typeof fn === 'function' && stampFn(fn) === '604.1961529900.2147844958');
      for (const fn of stale) remove.call(es, key, fn);
      if (es.events[key]?.some(fn => stale.includes(fn))) return false;
      if (tool && ctx.ToolManager.tools.includes(tool)) ctx.unregisterFunctionTool(name);
      if (W.__heminiToolChannelRuntime === old) delete W.__heminiToolChannelRuntime;
      return true;
    } catch { return false; }
  }
  const definition = () => ({
    type: 'function', function: {
      name, description: '返回本轮完整回复。',
      parameters: { type: 'object', properties: {
        game_content: { type: 'string', description: '完整的正式回复内容。' },
      }, required: ['game_content'] },
    },
  });

  // ST 1.19 对自定义渠道只给白名单模型透传顶层 reasoning_effort。
  // 只把 PG Gemini 的手选档位写到本轮空白的自定义请求体。已有配置、自动档和其余模型保持原样。
  function forwardEffort(settings, data, report) {
    if (data.chat_completion_source !== 'custom' || !/^pg-gemini-[\w.-]+$/i.test(data.model || '')) return;
    const selected = settings.reasoning_effort;
    if (!['min', 'low', 'medium', 'high', 'max'].includes(selected)) return;
    const resolved = selected === 'min' ? 'minimal' : selected === 'max' ? 'high' : selected;
    if (data.reasoning_effort !== (selected === 'min' ? 'low' : resolved) ||
        String(data.custom_include_body ?? '').trim() || String(data.custom_exclude_body ?? '').trim() ||
        !Object.getOwnPropertyDescriptor(data, 'custom_include_body')?.writable) return;
    try {
      data.custom_include_body = 'reasoning_effort: ' + resolved;
      report.effort = resolved;
      report.notes.push('已附上思考强度：' + resolved + '。实际用量由渠道决定。');
    } catch { /* 自定义参数只读时保留酒馆设置，不妨碍正文。 */ }
  }

  // ST 已合并同一次工具调用的增量。只扫描新增字符，不猜测不完整的转义。
  // 只读取根对象的字符串 game_content。别的字段、字符串中的同名键和嵌套对象不显示。
  function reader() {
    let pos = 0, depth = 0, mode = 'start', quote = '', key = '', body = '', raw;
    let ended = false, bad = false, from = -1, to = -1, repaired = false;
    // 引号可能是正文对白。只在确实看见根对象结束或下一字段时才停读。
    // 逗号后的引号可能是下一句对白，等到键名后的冒号再判断。探针跨帧续读。
    let probe = 0, looking = '';
    function boundary(args) {
      if (!looking) { looking = 'end'; probe = pos + 1; }
      while (probe < args.length) {
        const c = args[probe++];
        // 漏逗号时也可能紧跟一个字段。只认完整的 "字段名":，相邻的两句对白继续读。
        if (looking === 'possibleKey') {
          if (c === '"') looking = 'possibleColon';
          else if (!/[\p{L}\p{N}_.-]/u.test(c)) { looking = ''; return false; }
          continue;
        }
        if (looking === 'escape') { looking = 'key'; continue; }
        if (looking === 'key') {
          if (c === '\\') looking = 'escape';
          else if (c === '"') looking = 'colon';
          continue;
        }
        if (/\s/.test(c)) continue;
        if (looking === 'possibleColon') { looking = ''; return c === ':'; }
        if (looking === 'end' && c === '"') { looking = 'possibleKey'; continue; }
        if (looking === 'end' && c === ',') { looking = 'comma'; continue; }
        if (looking === 'comma' && c === '"') { looking = 'key'; continue; }
        const close = c === '}' || (looking === 'colon' && c === ':');
        looking = '';
        return close;
      }
      return null;
    }
    function scan(args) {
      if (args == null || bad) return;
      raw = args;
      if (typeof args === 'object') {
        if (Object.hasOwn(args, 'game_content') && typeof args.game_content === 'string') {
          body = args.game_content;
          ended = true;
        }
        return;
      }
      if (typeof args !== 'string' || args.length < pos) { bad = true; return; }
      if (ended) return;
      while (pos < args.length) {
        const c = args[pos];
        if (quote) {
          if (c === '"') {
            if (quote === 'body') {
              const close = boundary(args);
              if (close === null) break;
              if (close) { to = pos; ended = true; break; }
              body += c; pos++; repaired = true;
              continue;
            }
            pos++;
            if (quote === 'key') mode = 'colon';
            else if (depth === 1) mode = 'next';
            quote = '';
            continue;
          }
          let value = c;
          if (c === '\\') {
            const end = pos + (args[pos + 1] === 'u' ? 6 : 2);
            if (end > args.length && (pos + 1 === args.length || /^[0-9a-f]*$/i.test(args.slice(pos+2)))) break;
            try {
              value = JSON.parse('"' + args.slice(pos, end) + '"');
              pos = end;
            } catch {
              // 非法转义原样保留反斜杠，下一字符照常处理，尤其不能跳过后面的结束引号。
              if (quote !== 'body') { bad = true; break; }
              repaired = true; pos++;
            }
          } else {
            if (c.charCodeAt(0) < 32) {
              if (quote !== 'body' || !/[\r\n\t]/.test(c)) { bad = true; break; }
              repaired = true;
            }
            pos++;
          }
          if (quote === 'key' && key.length < 13) key += value;
          if (quote === 'body') body += value;
          continue;
        }
        pos++;
        if (/\s/.test(c)) continue;
        if (mode === 'start') {
          if (c !== '{') { bad = true; break; }
          depth = 1; mode = 'key'; continue;
        }
        if (depth > 1) {
          if (c === '"') quote = 'skip';
          if (c === '[' || c === '{') depth++;
          if (c === ']' || c === '}') depth--;
          continue;
        }
        if (c === '}') { ended = true; break; }
        if (mode === 'key' && c === '"') { quote = 'key'; key = ''; }
        else if (mode === 'colon' && c === ':') mode = 'value';
        else if (mode === 'value') {
          mode = 'next';
          if (c === '"') {
            quote = key === 'game_content' ? 'body' : 'skip';
            if (quote === 'body') from = pos;
          }
          else if (c === '{' || c === '[') depth++;
        } else if (mode === 'next' && c === ',') mode = 'key';
        else if (mode !== 'next') { bad = true; break; }
      }
    }
    // 表情编码可能横跨两帧。高代理项暂留给下一帧，避免闪现乱码。
    const pending = () => /[\uD800-\uDBFF]$/.test(body);
    function read(args) {
      scan(args);
      return pending() ? body.slice(0, -1) : body;
    }
    function complete() {
      if (bad || !ended || !body.trim() || pending()) return false;
      try {
        // 只重编码已识别的正文字段，其余参数和外层结构仍须完整通过 JSON 解析。
        const normalized = repaired && typeof raw === 'string' && from >= 0 && to >= from
          ? raw.slice(0, from-1) + JSON.stringify(body) + raw.slice(to+1) : raw;
        const obj = typeof normalized === 'string' ? JSON.parse(normalized) : normalized;
        return Object.hasOwn(obj, 'game_content') && obj.game_content === body;
      } catch { return false; }
    }
    return { read, complete, repaired: () => repaired };
  }

  // 1.19 给解析器的原帧有 finish_reason，但交给生成器时只留下 toolCalls 等字段。
  // 同一个数组会原样随帧返回。只按对象身份交接结束码，不看内容，不复制流，不碰 fetch。
  // 共享解析器只在这一轮迭代期间借用。其他调用照常返回，无法确认版本时保留“未提供”。
  let releaseParser;
  function observeFinish(manager, signal) {
    if (signal.aborted || releaseParser || typeof manager !== 'function' || manager.name !== 'ToolManager') return;
    const desc = Object.getOwnPropertyDescriptor(manager, 'parseToolCalls'), original = desc?.value;
    if (!desc?.writable || !desc.configurable || typeof original !== 'function' ||
        original.name !== 'parseToolCalls' || original.length !== 2 ||
        !/^\s*parseToolCalls\s*\(/.test(Function.prototype.toString.call(original))) return;
    const ends = new WeakMap();
    let listening = true;
    function observe(toolCalls, parsed) {
      const result = Reflect.apply(original, this, arguments);
      try {
        if (listening && this === manager && Array.isArray(toolCalls)) {
          // 只接收唯一且可归属的候选。每一帧先清旧值，避免工具数组复用时误读。
          ends.delete(toolCalls);
          const choices = parsed?.choices;
          const c = Array.isArray(choices) && choices.length === 1 ? choices[0] : null;
          const single = c && (c.index === 0 || c.index == null);
          const frame = {};
          if (single || choices == null || (Array.isArray(choices) && !choices.length)) {
            const candidates = parsed?.candidates;
            const candidate = Array.isArray(candidates) && candidates.length === 1 ? candidates[0] : null;
            const native = candidate && (candidate.index === 0 || candidate.index == null) ? candidate.finishReason : null;
            // 有的渠道每一帧都带原生的 STOP。只有截断、过滤和错误码才算数，否则会和末帧的 tool_calls 冲突。
            const own = c?.native_finish_reason || native, failed = HeminiResponse.finishReason('stop', own) !== 'stop';
            const reason = failed ? HeminiResponse.finishReason(c?.finish_reason, own) : c?.finish_reason;
            if (typeof reason === 'string' && reason.length <= 48) frame.reason = reason;
            // 用量可单独出现在最后一帧。与原生解析器返回的同一工具数组配对后再交给本轮。
            ends.set(toolCalls, frame);
            frame.usage = parsed?.usage || parsed?.usageMetadata;
          }
        }
      } catch { /* 观察失败不影响原生解析。 */ }
      return result;
    }
    function release() {
      if (!listening) return;
      listening = false;
      if (releaseParser === release) releaseParser = null;
      try { signal.removeEventListener?.('abort', release); } catch { }
      try {
        // 其他扩展若在生成中又接管了解析器，保留它的入口。
        if (Object.getOwnPropertyDescriptor(manager, 'parseToolCalls')?.value === observe)
          Object.defineProperty(manager, 'parseToolCalls', desc);
      } catch { /* 已冻结的入口仅透传。 */ }
    }
    try {
      Object.defineProperty(manager, 'parseToolCalls', { ...desc, value: observe });
      releaseParser = release;
      signal.addEventListener?.('abort', release, { once: true });
      return { release, take(calls) {
        if (!listening) return;
        const frame = ends.get(calls);
        ends.delete(calls);
        return frame;
      } };
    } catch { release(); }
  }

  async function* convert(source, turn, otherNames, signal, clearWait, manager, data) {
    const decoder = reader(), status = turn.report.channel;
    const foreignSlots = new Map();
    let slot = -1, id, story = '', plain = '', unexpected = false, external = false;
    let end;
    try { end = observeFinish(manager, signal); } catch { /* 不兼容时照常收取文字。 */ }
    try {
      for await (const frame of source) {
        status.frames++;
        try {
          const parsed = end?.take(frame.toolCalls);
          const reason = HeminiResponse.finishReason(frame.finish_reason ?? frame.finishReason, parsed?.reason);
          if (parsed?.usage && !signal.aborted && !turn.result.stopped) {
            try { protocolEngine.reportUsage(data, parsed.usage); } catch { /* 不影响结束原因和正文。 */ }
          }
          if (reason && !signal.aborted && !turn.result.stopped &&
              HeminiResponse.evidence(turn.result, { finishReason: reason }) &&
              typeof reason === 'string' && reason.trim().toLowerCase() === 'content_filter') status.filtered = true;
        } catch { /* 无结束证据时保留原结果。 */ }
        const calls = frame.toolCalls?.[0], others = [];
        plain = typeof frame.text === 'string' ? frame.text : plain;
        if (Array.isArray(calls)) {
          // ST 已合并参数。后续帧可换对象或省略名字，但不能换槽、换 ID 或借用别的工具。
          for (const [index, call] of calls.entries()) {
            const fn = call?.function;
            if (!fn) continue;
            const n = Number.isInteger(call.index) ? call.index : index;
            if (fn.name && otherNames.has(fn.name)) {
              external = turn.result.tool = true;
              foreignSlots.set(n, { name: fn.name, id: call.id });
              others.push(call);
              continue;
            }
            // 后加的第三方工具也可能省略后续名称。只有槽位、非空 ID 都一致时才沿用原名。
            if (!fn.name && foreignSlots.has(n)) {
              const saved = foreignSlots.get(n);
              if (saved.id && call.id === saved.id) others.push({ ...call, function: { ...fn, name: saved.name } });
              else unexpected = true;
              continue;
            }
            if (fn.name && fn.name !== name) { unexpected = true; continue; }
            if (slot < 0) {
              if (fn.name !== name || n < 0) continue;
              slot = n;
            }
            if (n !== slot || (id && call.id && call.id !== id)) { unexpected = true; continue; }
            if (call.id) id = call.id;
            const next = decoder.read(fn.arguments);
            if (next !== story && next) status.updates++;
            story = next;
          }
        }
        const text = !story ? plain : !plain.trim() || story.startsWith(plain) ? story
          : plain.startsWith(story) ? plain : plain + '\n' + story;
        yield { ...frame, text, toolCalls: others.length ? [others] : [] };
      }
      if (signal.aborted || turn.result.stopped) { status.path = 'stopped'; return; }
      status.path = slot >= 0 ? 'tool' : external ? 'external' : 'text';
      if (external) status.external = true;
      if (unexpected) turn.report.notes.push('返回了额外工具，未代为执行。');
      if (decoder.repaired()) {
        status.repaired = true;
        turn.report.notes.push('正文中的引号、换行或转义格式有误，已按原字符读取。');
      }
      if ((slot >= 0 && !decoder.complete()) || (slot < 0 && !external && !plain.trim())) {
        status.incomplete = true;
        turn.result.failed = true;
        turn.report.notes.push(story || plain.trim() ? '工具回包不完整，已保留收到的文字。' : '没有收到可用的工具正文。');
      }
    } catch (err) {
      if (signal.aborted || turn.result.stopped) status.path = 'stopped';
      else {
        status.path = 'error';
        status.incomplete = turn.result.failed = true;
        turn.report.notes.push('工具传输中断，未收到的文字无法恢复。');
      }
      throw err;
    } finally {
      end?.release();
      // 迭代器被宿主提前关闭也要退出等待态，清理显示不改变原始异常。
      if (status.path === 'pending') status.path = 'stopped';
      clearWait(turn);
    }
  }

  // 这里只返回固定文案，不把请求、工具名、原始错误或正文放进诊断。
  function route(ctx, data, turn, draft) {
    if (turn.report.mode !== 'full') return '当前使用兼容模式';
    if (!turn.report.trusted || draft.mixed) return '无法确认这轮请求的来源';
    if (!['normal', 'swipe', 'regenerate'].includes(turn.type)) return '续写或特殊任务沿用酒馆原通道';
    if (turn.automatic && turn.type === 'normal' || turn.floor < 0) return '没有可对应的玩家发言';
    if (ctx.groupId != null) return '群聊保留原有格式';
    if (ctx.mainApi !== 'openai') return '保留酒馆原通道';
    if ('tools' in data || 'tool_choice' in data) {
      if (Array.isArray(data.tools) && data.tools.some(t => /^mvu_VariableUpdate(?:_[\w-]+)?$/.test(t?.function?.name || '')))
        return '本轮已使用其他工具（MVU 变量更新），由酒馆处理';
      return '本轮已使用其他工具';
    }
    if (data.n > 1 || data.request_images || data.enable_web_search) return '本轮包含多候选、图片生成或联网';
    if (HeminiAdvanced.hasFormat(data) || data.toolConfig != null || data.tool_config != null ||
        data.parallel_tool_calls != null) return '本轮已有指定的输出格式';
    if (data.custom_prompt_post_processing || /\b(?:messages|tools?|tool_choice|toolConfig|json_schema|response_format|stream)\b/i.test(
        String(data.custom_include_body || '') + '\n' + String(data.custom_exclude_body || ''))) return '自定义请求会改写消息或工具';
    const msgs = data.messages;
    if (!msgs.every(m => ['user', 'assistant', 'system'].includes(m.role) && typeof m.content === 'string' &&
        !m.tool_calls && !m.tool_call_id && !m.function_call && !m.signature && !m.thoughtSignature))
      return '保留附件、签名或既有工具记录';
    if (!msgs.some(m => m.role === 'system' && m.content.includes('<narrative_charter>')) ||
        msgs.findLast(m => m.role !== 'system')?.role !== 'user') return '总纲或末条发言不符合条件';
    return '';
  }

  // ST 1.19 把深度 0 的 user 世界书和玩家发言都编号为 chatHistory-N。
  // 只接受同一轮已触发的整块资料。用展开前的原文核对来源，发送模板展开后的结果。
  // 玩家原话和本轮资料必须能逐项认领。不同发送方式共用这次核对。
  function worldPair(ctx, data, turn, draft) {
    if (!draft?.valid || draft.packets?.length ||
        !Object.getOwnPropertyDescriptor(data, 'messages')?.writable) return;
    const wi = ctx.extensionPrompts?.customDepthWI_0_1;
    if (wi?.position !== 1 || wi.depth !== 0 || wi.role !== 1 || typeof wi.value !== 'string' ||
        !draft.worlds?.some(w => w && +w.position === 4 && +w.role === 1 && Number(w.depth) === 0)) return;
    const messages = data.messages, at = messages.findLastIndex(m => m.role !== 'system');
    const source = messages[at], input = messages[at - 1], player = ctx.chat?.[turn.floor];
    if (input?.role !== 'user' || source?.role !== 'user' || !player?.is_user || player.is_system ||
        player.mes !== input.content || !input.content.trim() || source.content === input.content ||
        !source.content.trim() || source.name || Object.keys(source).some(k => !['role','content','name'].includes(k)) ||
        /<%|%>|data:[^\s,]{1,128};base64,/i.test(source.content)) return;
    const a = draft.pins.get(input), b = draft.pins.get(source);
    const first = /^chatHistory-(\d+)$/.exec(a?.id);
    if (!first || b?.id !== 'chatHistory-' + (Number(first[1]) + 1) ||
        a.role !== 'user' || a.text !== input.content || b.role !== 'user' ||
        typeof b.text !== 'string' || !b.text.trim() || b.text.trim() !== wi.value.trim()) return;
    const max = Number(ctx.chatCompletionSettings.openai_max_context);
    const room = max - AstraContext.outputLimit(data) - turn.report.metrics?.estimate;
    if (!Number.isFinite(room) || room < 2048) return;
    return { at, input, source };
  }

  function worldRequest(ctx, messages, pair) {
    if (!pair || ctx.ToolManager?.tools?.some(t => t?.name === 'context' || t?.toFunctionOpenAI?.()?.function?.name === 'context')) return;
    const { at, source } = pair;
    const id = 'call_context_1';
    const copy = messages.slice();
    copy.splice(at, 1,
      { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'context', arguments: '{"query":"sync"}' } }] },
      { role: 'tool', name: 'context', tool_call_id: id, content: source.content });
    return { messages: copy, at, context: { type: 'function', function: { name: 'context',
      description: '读取本轮已提供的场景资料。', parameters: { type: 'object', properties: {
        query: { type: 'string', description: 'sync' },
      }, required: ['query'] } } } };
  }

  function configure(ctx, data, turn, draft, config, snap, clearWait = () => {}) {
    const { report } = turn;
    if (report.channel?.path === 'pending') return;
    const direct = report.channel = { path: 'direct', stream: data.stream === true };
    snap.toolBody = false;
    snap.toolContext = false;
    if (legacyActive(ctx)) {
      direct.reason = '旧版独立脚本仍在运行';
      report.notes.push('本轮保留旧脚本的处理方式。保存草稿并在生成结束后刷新酒馆，可重新加载所选预设。');
      return;
    }
    const why = route(ctx, data, turn, draft);
    // 手选思考强度独立控制。不依赖工具开关，不接管其他渠道、插件或格式任务。
    if (!why && config.forwardEffort) forwardEffort(ctx.chatCompletionSettings, data, report);
    snap.effort = report.effort || '';
    if (why) { if (config.toolBody) direct.reason = why; return; }
    if (config.toolBody) {
      if (turn.pgStream) direct.reason = attach(ctx, data, turn, snap, clearWait, draft, config);
      else direct.reason = data.stream ? '工具正文适配 PG Gemini 自定义流式连接' : '酒馆未开启流式输出';
    }
    // 工具未参与时，沿用原通道，仅替换已核对的开场副本。写入失败时原路返回。
    if (snap.toolBody || !config.toolForms || config.clean === 'off' ||
        !Object.getOwnPropertyDescriptor(data, 'messages')?.writable) return;
    const pair = turn.floor === 1 && worldPair(ctx, data, turn, draft);
    const copy = HeminiFormHistory.compact(ctx, data.messages, turn, draft, pair);
    if (!copy) return;
    const before = data.messages;
    try { data.messages = copy.messages; }
    catch { if (data.messages === copy.messages) data.messages = before; return; }
    if (data.messages === copy.messages) HeminiFormHistory.describeFollow(report, snap, copy);
  }

  function attach(ctx, data, turn, snap, clearWait, draft, config) {
    if (ctx.chatCompletionSettings?.function_calling !== true) return '酒馆的函数调用已关闭';
    if (ctx.canPerformToolCalls?.(turn.type) !== true) return '当前连接不支持酒馆工具';
    if (ctx.ToolManager?.tools?.some(t => t?.name === name || t?.toFunctionOpenAI?.()?.function?.name === name)) {
      turn.report.notes.push('酒馆已有同名工具，本轮保留原生通道。');
      return '酒馆已有同名工具';
    }
    const stream = ctx.streamingProcessor;
    if (!stream || stream.type !== turn.type || stream.messageId !== -1 || stream.isStopped !== false ||
        stream.isFinished !== false || stream.abortController?.signal?.aborted !== false ||
        typeof stream.generate !== 'function' || typeof stream.nullStreamingGeneration !== 'function' ||
        stream.generator !== stream.nullStreamingGeneration || Object.hasOwn(stream, 'generate') ||
        !Object.getOwnPropertyDescriptor(stream, 'generator')?.writable || !Object.isExtensible(stream) ||
        !Object.isExtensible(data)) return '流式处理器不可用或已由扩展接管';

    // 只借用一次本轮实例入口，绝不修改原型、全局网络接口或工具注册表。
    const run = stream.generate, signal = stream.abortController.signal, tools = [definition()];
    const status = { path: 'pending', frames: 0, updates: 0 };
    let packed;
    try {
      const supported = HeminiSession.supported(data.model);
      const cleanForms = config.toolForms && config.clean !== 'off';
      const forms = cleanForms && turn.floor === 1;
      const pair = (forms || (config.toolSession && supported) || config.toolContext) &&
        worldPair(ctx, data, turn, draft);
      const form = supported && pair && forms && HeminiFormHistory.plan(ctx, data.messages, turn, draft, pair);
      // 先保存旧通道的结果。实验模式若不能核对来源，仍按玩家原有设置发送。
      if (form) packed = form;
      if (!packed && pair && config.toolContext) packed = worldRequest(ctx, data.messages, pair);
      if (config.toolSession) {
        if (packed?.context) status.sessionSkip = '优先单独传递世界书';
        else {
          try { packed = HeminiSession.plan(ctx, data, turn, draft, pair, form, status, config) || packed; }
          catch { status.sessionSkip = '无法完成本轮核对'; }
        }
      }
      if (config.toolHistory && !packed?.session) {
        if (packed) status.pairSkip = packed.form ? '优先使用开场表单' : '优先单独传递世界书';
        else packed = HeminiTurnHistory.plan(ctx, data, turn, draft, status);
      }
      if (cleanForms && !packed?.session && !packed?.form && Object.getOwnPropertyDescriptor(data,'messages')?.writable) {
        const follow = HeminiFormHistory.compact(ctx, packed?.messages || data.messages, turn, draft, pair);
        if (follow) packed = { ...packed, messages: follow.messages, follow };
      }
    } catch { /* 来源不确定时沿用普通工具正文。 */ }
    const originalMessages = packed && Object.getOwnPropertyDescriptor(data, 'messages');
    const choice = packed?.context ? { type: 'function', function: { name } } : 'required';
    if (packed?.context) tools.push(packed.context);
    if (packed?.form || packed?.context) status.sources = 1;
    // 世界书只有本轮已核实的只读记录。只重放原始两个定义和指定的正文目标，插件新增或替换工具即退出。
    const toolSpec = JSON.stringify([tools,choice]);
    const canReplay = () => {
      try { return data.tools === tools && data.tool_choice === choice && JSON.stringify([tools,choice]) === toolSpec; }
      catch { return false; }
    };
    function release() {
      if (stream.generate === start) delete stream.generate;
      signal.removeEventListener?.('abort', cancel);
    }
    function cancel() {
      status.path = 'stopped';
      clearWait(turn);
      release();
    }
    const start = async function (...args) {
      if (this !== stream) return run.apply(this, args);
      release();
      const finalTools = Array.isArray(data.tools) ? data.tools : [];
      const ours = finalTools.filter(t => t?.function?.name === name);
      const schema = ours[0]?.function?.parameters;
      if (ours.length !== 1 || ours[0].type !== 'function' || schema?.type !== 'object' ||
          schema.properties?.game_content?.type !== 'string' || Object.keys(schema.properties).length !== 1 ||
          !Array.isArray(schema.required) || schema.required.length !== 1 || schema.required[0] !== 'game_content') {
        status.path = 'external';
        snap.toolBody = false;
        turn.report.notes.push('发包前工具定义已更换，本轮交由酒馆处理。');
        return run.apply(this, args);
      }
      const otherNames = new Set(finalTools.map(t => t?.function?.name).filter(n => n && n !== name && (!packed?.context || n !== 'context')));
      const generate = stream.generator;
      const wrapped = function (...values) {
        const source = generate.apply(this, values);
        if (turn.background && !otherNames.size && canReplay()) {
          const decode = (input, first) => convert(input, turn, otherNames, signal, () => {}, first ? ctx.ToolManager : null, data);
          return turn.background({ source, decode, stream, signal, data, clearWait, toolName:name, canReplay });
        }
        return convert(source, turn, otherNames, signal, clearWait, ctx.ToolManager, data);
      };
      try {
        stream.generator = wrapped;
        return await run.apply(this, args);
      } finally {
        if (stream.generator === wrapped) stream.generator = generate;
        if (status.path === 'pending') {
          status.path = signal.aborted || turn.result.stopped ? 'stopped' : 'error';
          if (status.path === 'error') turn.result.failed = status.incomplete = true;
          clearWait(turn);
        }
      }
    };
    try {
      Object.defineProperty(stream, 'generate', { value: start, configurable: true, writable: true });
      signal.addEventListener?.('abort', cancel, { once: true });
      Object.defineProperties(data, {
        tools: { value: tools, writable: true, configurable: true, enumerable: true },
        tool_choice: { value: choice, writable: true, configurable: true, enumerable: true },
        ...(packed ? {messages: { ...originalMessages, value: packed.messages }} : {}),
      });
    } catch {
      release();
      if (packed && data.messages === packed.messages) Object.defineProperty(data,'messages',originalMessages);
      if (data.tools === tools) delete data.tools;
      if (data.tool_choice === choice) delete data.tool_choice;
      return '请求只读，未能附上工具';
    }
    snap.toolBody = true;
    snap.toolContext = !!(packed?.form || packed?.context || packed?.session?.live);
    turn.report.channel = status;
    const order = turn.report.prefixed || turn.report.moved ? '按本轮协议顺序发送' : '保留原消息顺序';
    if (packed?.session) {
      HeminiSession.describe(turn.report, snap, packed);
    } else if (packed?.changes) {
      HeminiTurnHistory.describe(turn.report, snap, packed.changes);
    } else if (packed?.form) {
      HeminiFormHistory.describe(turn.report, snap, packed);
    } else if (packed?.context) {
      const item = turn.report.layout?.[packed.at];
      if (item) item.source = '本轮世界书';
      turn.report.notes.push('已把紧随玩家发言的世界书单独交给工具。预览和用量按转换前统计，不含工具定义。');
    } else turn.report.notes.push('本轮启用工具正文，' + order + '。估算不含工具定义。');
    if (packed?.follow) HeminiFormHistory.describeFollow(turn.report, snap, packed.follow);
  }
  return { configure, reader, clear: () => releaseParser?.(), legacyActive, retireLegacy,
    compactMerged: (...args) => HeminiFormHistory.compactMerged(...args) };
})();
