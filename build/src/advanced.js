function heminiPgBaseModel(model) {
  const found = /^(?:抗截断-|假流式-)?(pg-gemini-[\w.-]+)$/i.exec(String(model || '').trim());
  return found ? found[1].toLowerCase() : '';
}

// 所有改变排布、外部格式或产生额外调用的功能均需单独启用。
const HeminiAdvanced = (() => {
  const originals = /* @own-text */{};
  const switches = {
    prefix: ['固定规则前移', '在消息顺序可核对时将固定规则移到历史前，可能影响文风。能否命中缓存由渠道决定。'],
    hooks: ['卡片核对项', '让模型参考卡片作者的检查清单，会增加本轮指令。'],
    world: ['世界书分流', '把临时触发的资料放到对话后面，可能改变模型关注的重点。'],
    worldDelta: ['世界书增量更新', '将触发条目放在对话之后，新增或改动的条目排在同组末尾。每轮保留全部有效资料。可以单独开启。'],
    stableCache: ['稳定对话前缀', '比较相邻两轮开头相同的消息数。能否命中缓存由服务商决定。'],
    pluginSplit: ['插件资料分流', '将能核对来源的摘要和检索资料放在对话之后，按用途分开发送卡片资料。可能改变模型关注的重点。'],
    deepWorld: ['加深世界书扫描', '普通关键词最多回看 6 楼。尊重单条深度、关闭扫描和更深的全局设置。可能触发更多条目。'],
    keepState: ['保留最近状态', '总结时保留最近可识别的状态栏、插图、变量更新和当前候选的变量记录。出现新记录后，旧楼可正常归档。'],
    echoRadar: ['跨轮词频雷达', '发送前统计最近 5 楼的高频描写词，提醒模型更换表达。'],
    mindShield: ['心声物理隔离', '发送前额外清理最新一楼历史中的心声块，防止角色跨楼偷听上一楼心声变全知（不改动原聊天记录）。'],
    depth: ['深度条目后移', '让自带的第二层提醒更靠近本轮回复，可能影响原有节奏。'],
    structured: ['卡片指定结构', '按卡片约定的格式回复，方便读取数据。渠道不支持时可能报错。'],
    retrieval: ['本地检索提示', '接受适配器已算好的条目编号调整排序。不加载模型，也不联网。'],
    reconnect: ['断流后续写一次', '需适配器确认断流，最多多发一次请求。点停后不续写。'],
  };
  const plain = m => m.role === 'system' && typeof m.content === 'string' &&
    Object.keys(m).every(key => key === 'role' || key === 'content');
  // 只复用已核对的出厂原文。用户宏、开关、覆盖关系和同文冲突仍逐轮检查。
  const verified = new WeakMap();
  // 篇幅条目的旧出厂原文，依次为 1.0.1～1.1.2 和 1.1.3～1.1.4。
  const pastWords = ['425.1669652446.63108662', '395.2640084443.2940390317', '182.3758284425.1859253003'];
  function factoryText(p) {
    const last = verified.get(p);
    if (last && last.id === p.identifier && last.text === p.content) return true;
    const stamp = heminiStamp(p.content);
    if (stamp !== originals[p.identifier] && !(p.identifier === 'hemini_word_count_2000' && pastWords.includes(stamp)) && !HeminiWords.generated(p)) return false;
    verified.set(p, { id: p.identifier, text: p.content, stamp });
    return true;
  }
  function catalog(settings, enabled, user, overrides) {
    const known = new Map(), occupied = new Set();
    for (const p of settings.prompts) {
      if (!p || !p.content || typeof p.content !== 'string') continue;
      const id = p.identifier, value = p.content.replace(/\{\{user\}\}/g, () => user).trim();
      if (occupied.has(value)) known.set(value, null);
      else if (enabled[p.identifier] === true && p.role === 'system' && !overrides.has(id) && Object.hasOwn(originals, id)
        && !value.includes('{{') && factoryText(p)) known.set(value, p);
      occupied.add(value);
    }
    return known;
  }
  // Depth 注入在酒馆中会失去 identifier。必须同时核对原文、角色、位置、顺序和唯一性。
  function identify(rows, known) {
    const seen = new Set(), conflicts = new Set();
    for (const r of rows) {
      if (!r.id || !plain(r.msg)) continue;
      const p = known.get(r.msg.content.trim());
      if (!p) continue;
      r.factory = verified.get(p);
      if (seen.has(p)) conflicts.add(p);
      seen.add(p);
      if (r.id === p.identifier && p.injection_position !== 1) r.owner = p.identifier;
      if (/^chatHistory-\d+$/.test(r.id) && /^hemini_r18_/.test(p.identifier) &&
        p.injection_position === 1 && p.injection_depth === 2 &&
        p.injection_order >= 900 && p.injection_order <= 904) r.depth = p;
    }
    for (const r of rows) if (r.depth && !conflicts.has(r.depth)) r.owner = r.depth.identifier;
  }

  // 只允许整组移动经过对照的出厂排列。正文标记留在最后，历史内的深度规则不挪位置。
  // 即使某个自定义条目恰好长得一样，只要归属、字段、顺序或边界不吻合，整轮保留原样。
  const everyFixed = ['hemini_word_count_2000', 'hemini_agency_semi', 'hemini_echo_player',
    'hemini_pace_normal', 'hemini_high_dialogue', 'craft_anti_cliche_kinematics', 'hemini_modern_diction', 'hemini_anti_ceo', 'style_1_bright_shuangwen',
    'addon_guided_options', 'addon_scene_clock', 'addon_speaker_mark', 'hemini_slate_cot'];
  function prefix(rows, data, report) {
    // 人物头像、防霸总化可以关掉；明快爽文现在默认关着，从旧版升上来的可能还开着。这一轮没有哪一条，就按没有它的排列对
    const fixedOrder = everyFixed.filter(id => !['addon_speaker_mark', 'style_1_bright_shuangwen', 'hemini_anti_ceo'].includes(id) || rows.some(r => r.owner === id));
    if (data.custom_prompt_post_processing || data.stream !== true ||
        !Number.isFinite(data.max_tokens) || data.max_tokens < 8192 || data.stop?.length ||
        !['normal', 'swipe', 'regenerate'].includes(report.type) || rows.at(-1)?.owner !== 'hemini_dynamic_guard') return rows;
    const first = rows.findIndex(r => r.id === 'newMainChat');
    const start = rows.length - 1 - fixedOrder.length;
    // 旧宿主可能仍保留篇幅在前的出厂排列。只整组前移，保留实际条目顺序。
    if (rows[start]?.owner !== HeminiWords.id) fixedOrder.push(fixedOrder.shift());
    if (first < 1 || rows.findLastIndex(r => r.id === 'newMainChat') !== first ||
        start <= first + 1 || rows[start - 1].msg.role !== 'user' ||
        !fixedOrder.every((id, i) => rows[start + i].owner === id)) return rows;
    for (let i = 0; i < start; ++i) {
      const r = rows[i], m = r.msg;
      if (typeof m.content !== 'string' || Object.keys(m).some(k => k !== 'content' && k !== 'role')) return rows;
      if (i <= first) {
        if (m.role !== 'system' || (r.owner !== 'main' && r.owner !== 'craft_character_stance_speech' &&
            !['personaDescription', 'charDescription', 'charPersonality', 'scenario', 'newMainChat'].includes(r.id))) return rows;
      } else if (!HeminiDiagnostics.isHistory(r) ||
        (!['assistant', 'user'].includes(m.role) && (!r.depth || r.owner !== r.depth.identifier))) return rows;
    }
    report.prefixed = fixedOrder.length;
    return [...rows.slice(0, first), ...rows.slice(start, -1), ...rows.slice(first, start), rows.at(-1)];
  }

  function splitWorld(row, entries) {
    if (!plain(row.msg) || !entries?.length || entries.length > 256) return null;
    const pos = row.id === 'worldInfoBefore' ? 0 : row.id === 'worldInfoAfter' ? 1 : -1;
    if (pos < 0) return null;
    const group = entries.filter(e => e?.position === pos).sort((a, b) => b.order - a.order).reverse();
    if (!group.length || group.some(e => typeof e.content !== 'string' || !e.content.trim() || e.disable ||
        e.content.length > 48000 || e.role > 0 || e.outletName || e.group || e.vectorized ||
        AstraContext.sourceTag('', e.content) || /<%|{{|<script\b|hemini:think|registerThinkingStep/i.test(e.content))) return null;
    const join = parts => parts.map(e => e.content).join('\n');
    if (join(group) !== row.msg.content || group.some(e => typeof e.constant !== 'boolean')) return null;
    const fixed = group.filter(e => e.constant), active = group.filter(e => !e.constant);
    if (!active.length) return {entries:group,active:null};
    const part = (list, suffix) => ({ ...row, id: row.id + suffix, msg: { ...row.msg, content: join(list) } });
    return { fixed: fixed.length ? part(fixed, '') : null, active: part(active, '/active'), entries: group };
  }

  function relocate(rows, entries, cfg, report, group) {
    const head = [], world = [], depth = [];
    for (const r of rows) {
      if (cfg.depth && r.depth && r.owner) { depth.push(r); continue; }
      if ((cfg.world || group) && /^worldInfo(Before|After)$/.test(r.id)) {
        const parts = splitWorld(r, entries);
        const active = parts && (group?.(r,parts) || (cfg.world && parts.active));
        if (active) {
          if (parts.fixed) head.push(parts.fixed);
          world.push(active);
          continue;
        }
        report.notes.push('世界书含常驻项、宏、插件内容或来源未完全匹配，保留原位置。');
      }
      head.push(r);
    }
    report.moved = world.length + depth.length;
    return { rows: head, tail: [...world, ...depth] };
  }

  function hasFormat(data) {
    return ['tools', 'tool_choice', 'function_call', 'functions', 'json_schema', 'response_format',
      'responseSchema', 'responseMimeType'].some(k => data[k] != null);
  }

  // 卡作者需要自行处理 JSON 的显示。没有兼容声明便不设置格式，绝不追加文本指令。
  function schema(data, packets, report) {
    const offered = packets.filter(p => p.schema === 1 && p.handlesResponse === true && p.outputSchema);
    if (!offered.length) return;
    const skip = () => { report.notes.push('已有工具、格式冲突或渠道未适配，保留原请求格式。'); };
    if (offered.length !== 1 || hasFormat(data) || !['openai', 'makersuite', 'vertexai'].includes(data.chat_completion_source)) return skip();
    const s = offered[0].outputSchema;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(s.name || '') || s.value?.type !== 'object' || !s.value.properties) return skip();
    try {
      const text = JSON.stringify(s.value);
      if (text.length > 12000 || /"(?:__proto__|constructor|\$ref)"\s*:/.test(text)) return skip();
      return { name: s.name, value: JSON.parse(text), strict: s.strict !== false, returnInvalid: true };
    } catch { return skip(); }
  }

  function canContinue(turn, ctx, last, manual = false) {
    const o = turn.result;
    const trigger = manual ? !turn.authorized && ['transport_error','length_limit'].includes(o.classification) :
      turn.authorized && o.upstream === 'disconnect';
    return trigger && !turn.retried && turn.type === 'normal' && !turn.restricted && !turn.automatic &&
      o.ended && o.bodyPresent && o.rendered && !o.stopped && !o.conflict &&
      // 正文途中断流，末尾的选项常常还没到。缺整块附加信息不影响已收到的纯正文。
      !o.malformed.length && !o.possibleRefusal && !o.tool && !o.suspectedLoss && !o.recoveredChars &&
      ctx.powerUserSettings?.auto_continue?.enabled === false && !ctx.groupId && typeof ctx.generate === 'function' &&
      !ctx.powerUserSettings?.auto_swipe && !last.extra?.refusal && !last.extra?.blocked && !last.refusal &&
      ctx.chat.at(-1) === last && !last.is_user && !last.is_system && !last.swipe_id && !(last.swipes?.length > 1) &&
      !last.extra?.tool_invocations && !last.extra?.tool_calls && !last.variables && !last.extra?.variables &&
      !HeminiTurnState.engineBits(last,turn.stateKeys) &&
      !last.extra?.image && !last.extra?.media?.length && !D.querySelector('.mes .edit_textarea, .mes .reasoning_edit_textarea, dialog[open]') &&
      last.mes?.length === o.storedChars && heminiStamp(last.mes) === turn.replyStamp &&
      !/<(?:UpdateVariable|StatusPlaceHolderImpl|tool_|events|options|summary|tableEdit|JSONPatch)\b/i.test(last.mes) &&
      !D.querySelector('#send_textarea')?.value?.trim() && !D.getElementById('mes_stop')?.offsetParent;
  }
  return { switches, plain, factoryText, catalog, identify, prefix, splitWorld, relocate, hasFormat, schema, canContinue };
})();
