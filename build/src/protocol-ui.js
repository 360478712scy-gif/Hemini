// 潮痕 · 请求回执。沿用设置页票根、文字、纸纹与滑块，最长相同前缀用一把刻尺表示。
function createProtocolUI(semantic) {
  const id = 'hemini-protocol-host';
  const tabs = { health: '本轮诊断', logs: '错误日志', packet: '消息预览', routing: '资料去向' };
  const modes = { full: '满血', lite: '兼容', off: '原生' };
  const levels = { off: '关闭', light: '轻度', standard: '标准', deep: '深度' };
  const reasons = { unknown: '未提供', stop: '正常结束', length: '达到上限', blocked: '服务端拦截',
    error: '连接异常', disconnect: '连接中断', tool: '调用工具' };
  const retryLabels = { running: '正在同楼重抽', received: '已收到新回复', repeat: '重试次数已用完，仍未收到正文',
    pending: '等待酒馆完成上一轮', budget: '等待时间不足，保留已有回复',
    interrupted: '重试已中断', failed: '未收到可用的新回复', timeout: '未收到文字，已停止重试' };
  const part = { clock: '时间栏', options: '选项', think: '思考块', thinking: '思考块', mind: '心声',
    mind_veil: '遮盖心声', mind_log: '独白', updatevariable: '变量更新', events: '事件' };
  const role = { system: '设定', user: '用户', assistant: '角色', tool: '工具', other: '其他' };
  const friendly = {
    main: '总纲', personaDescription: '用户设定', charDescription: '角色描述', charPersonality: '角色性格',
    scenario: '场景', dialogueExamples: '对话示例', worldInfoBefore: '前置世界书', worldInfoAfter: '后置世界书',
    newMainChat: '对话起点', newChat: '对话起点', hemini_memory_summary: '剧情档案',
    hemini_slate_cot: '思维链', hemini_cot_full_mode: '完整思维链', hemini_dynamic_guard: '正文标记',
    hemini_high_dialogue: '对白', craft_character_stance_speech: '人物立场', craft_anti_cliche_kinematics: '自然文笔', hemini_modern_diction: '现代白话',
    addon_guided_options: '行动选项', addon_scene_clock: '时间栏', addon_speaker_mark: '人物头像', addon_story_summary: '剧情摘要', addon_mvu_force: '状态栏、插图与 MVU 同步', hemini_pov_dual: '双视角',
    hemini_echo_player: '复述玩家对话', hemini_word_count_2000: '篇幅',
  };
  const displayName = key => friendly[key] || (/^hemini_r18/.test(key) ? '亲密档位' : /^hemini_pace/.test(key) ? '推进速度' :
    /^hemini_pov/.test(key) ? '叙事视角' : /^hemini_bilingual/.test(key) ? '双语写作' : /^style_/.test(key) ? '文风' : /^hemini_agency/.test(key) ? '叙事控制' :
    /^hemini_mind/.test(key) ? '内心模式' : key);
  let api, host, root, releaseTheme, restoreFocus, tab = 'health', index = 0;
  const serviceLabel = o => o?.apologyOnly ? HeminiRetryCopy.apology :
    o?.explanationOnly ? HeminiRetryCopy.explanation : o?.pgNotice ? HeminiRetryCopy.notice : '';
  const label = r => r?.retry === 'timeout' ? '重试等待超时' :
    (r?.result?.classification==='possible_refusal' && serviceLabel(r.result)) ||
    HeminiResponse.labels[r?.result?.classification] || '等待发言';
  function channelName(r) {
    const c = r?.channel;
    if (!c) return '';
    const direct = c.stream ? '直出流式' : '普通直出';
    if (c.path === 'direct') return c.reason ? '已回退到酒馆原通道 · ' + c.reason : direct;
    if (c.path === 'pending' && c.sent === false) return '工具调用 · 等待酒馆发包';
    if (c.path === 'pending') return c.updates ? '工具调用 · 正在接收文字' : '工具调用 · 等待文字';
    if (c.path === 'tool') return '工具调用 · ' + (!c.updates ? '未收到可用正文' : c.incomplete ? '部分收到' : c.updates > 1 ? '分次到达' : '整段到达');
    if (c.path === 'text' && c.shared && !c.incomplete) return '与插件共用工具 · 模型返回普通文字';
    if (c.path === 'text') return c.incomplete ? '已请求工具 · 未收到可用回复' : '已请求工具 · 只收到普通文字';
    if (c.path === 'external') return '酒馆原通道 · 其他工具接管';
    return c.path === 'stopped' ? '工具调用 · 已停止' : '工具调用 · 接收中断';
  }
  const btn = (cmd, text, cls = 'quiet', attr = '') => '<button type="button" class="' + cls + '" data-p="' + esc(cmd) + '" ' + attr + '>' + esc(text) + '</button>';
  const head = title => '<div class="sec-lbl">' + esc(title) + '</div>';
  const line = (title, desc, end, stack = false) => '<div class="set-row' + (stack ? ' stack-sm' : '') +
    '"><div class="set-copy"><span class="set-title"><b>' + esc(title) + '</b></span>' +
    (desc ? '<small>' + esc(desc) + '</small>' : '') + '</div>' + end + '</div>';
  const note = text => '<p class="p-note">' + esc(text) + '</p>';
  const field = (title, value) => '<div class="p-row"><span>' + esc(title) + '</span><p>' + esc(String(value)) + '</p></div>';
  const fold = (title, body) => '<details class="fold"><summary><span>' + esc(title) + '</span></summary><div class="fold-body">' + body + '</div></details>';
  const group = (...parts) => '<div class="p-caption">' + parts.filter(Boolean).map(s => '<span>' + esc(s) + '</span>').join('') + '</div>';
  const sw = (name, value, title, locked) => toggleSwitch(name, value, title, locked).replace('data-act=', 'data-p=');

  const oldScriptNotice = () => HeminiToolBody?.legacyActive(adapter.getST()) ?
    '旧版独立脚本仍在运行，可能接管当前预设。请在本轮回复结束后刷新酒馆。' : '';
  // 每项设置各给一行，摆在哪一页、收在哪一组由面板决定。用不了的时候说明缺什么，不留一个灰按钮让人猜。
  function parts(locked) {
    const { config: c, canRepair, routeLayout } = api.snapshot(true);
    const full = c.mode === 'full', off = c.mode === 'off';
    const needFull = '需将「消息整理」设为「满血」。';
    const row = (key, desc, control, stack) => '<div class="set-row' + (stack ? ' stack' : '') + '" data-setting="' + key + '">' +
      '<div class="set-copy"><span class="set-title"><b>' + esc(titleOf(key)) + '</b></span><small>' + esc(desc) + '</small></div>' + control + '</div>';
    const action = (name, text, disabled = false) => '<button type="button" class="plain sm" data-act="protocol|' + name + '"' +
      (locked || disabled ? ' disabled' : '') + '>' + esc(text) + '</button>';
    const seg = (name, key, items, value, disabled = false, note = '') => {
      const now = items.find(x => x[0] === value);
      return '<div class="set-row stack" data-setting="' + key + '"><div class="set-copy"><span class="set-title"><b>' + esc(titleOf(key)) +
        '</b></span><small>' + esc(hintOf(key)) + '</small></div><div class="pick"><div class="opts" role="radiogroup" aria-label="' + esc(titleOf(key)) + '">' +
        items.map(([id, copy, shut], i) => '<button type="button" class="opt-b" role="radio" aria-checked="' + (value === id) + '" data-name="' + esc(titleOf(copy)) + '" data-act="protocol|' + name + '|' + id + '"' +
          (locked || disabled || shut ? ' disabled' : '') + ((now ? value !== id : i) ? ' tabindex="-1"' : '') + '><i class="o"></i><b>' + esc(titleOf(copy)) + '</b><small>' + esc(hintOf(copy)) + '</small></button>').join('') +
        '</div>' + (note ? '<p class="picked">' + esc(note) + '</p>' : '') + '</div></div>';
    };
    const flag = (key, id = key, ready = full, why = needFull) =>
      row(id, ready ? hintOf(id) : why, toggleSwitch('protocol|flag|' + key, !!c[key], titleOf(id), locked || !ready));
    const memory = full ? c.memory : 'all', trim = off ? 'off' : c.mode === 'lite' && c.clean === 'deep' ? 'standard' : c.clean;
    const models = semantic.state(), linked = [models.embed && titleOf('embed'), models.rank && titleOf('rank')].filter(Boolean).join('、');
    const out = {
      protocol: seg('mode', 'protocol', [['full','modeFull'],['lite','modeLite'],['off','modeOff']], c.mode),
      retry: flag('apologyRetry', 'retry', !off, '「消息整理」为「原生」时不可用，请改为「兼容」或「满血」。'),
      formatRepair: flag('formatRepair', 'formatRepair', canRepair, '当前酒馆未提供所需接口，沿用原有显示。'),
      errorLog: row('errorLog', logLine() || hintOf('errorLog'), '<div class="row-acts">' +
        (heminiErrorLog.list().length ? action('logSave', '导出最近一份') : '') + action('open|logs', '查看') + '</div>'),
      long: seg('memory', 'long', [['auto','balanced'],['focus','lean'],['all','whole']], memory, !full, full ? '' : needFull),
      clean: seg('clean', 'clean', [['off','cleanupOff'],['light','cleanupLight'],['standard','cleanupStandard'],['deep','cleanupDeep',!full]], trim, off,
        off ? '「消息整理」为「原生」，使用酒馆默认方式发送。' : ''),
      scenes: flag('scenes', 'scenes', full && memory !== 'all' && trim !== 'off', full ? '需将「历史剧情范围」设为「均衡」或「精简」，并启用「历史消息精简」。' : needFull),
      semantic: row('semantic', !full ? needFull : linked ? '已接入' + linked + (models.embed ? '，已缓存 ' + models.size + ' 条向量。' : '。') +
        (memory === 'all' ? '「完整」模式已包含全部纪要，无需检索。' : '') : hintOf('semantic'), action('models', linked ? '管理' : '接入')),
      isolate: flag('isolate', 'isolate', !off, '「原生」模式下不可用。'),
      context: flag('context'),
      retrieval: flag('retrieval', 'retrieval', full && c.context, full ? '需先开启「角色资料筛选」。' : needFull),
      protocolReset: row('protocolReset', hintOf('protocolReset'), action('defaults', '重置')),
    };
    for (const key of Object.keys(HeminiAdvanced.switches)) if (key !== 'retrieval') out[key] = flag(key);
    if (Object.hasOwn(c, 'toolBody')) {
      out.toolBody = flag('toolBody');
      const needBody = !full ? needFull : !c.toolBody ? '请先开启「工具调用」。' : '';
      out.lightRoute = flag('lightRoute', 'lightRoute', !needBody, needBody);
      const disabled = needBody || (!c.lightRoute ? '请先开启「防路由」。' : routeLayout == null ? '请先打开单人聊天。' : '');
      const label = routeLayout ? '排版 ' + routeLayout : routeLayout == null ? '未选择聊天' : '默认';
      const line = heminiLines.status();
      const connectionHint = line?.on ? '当前连接为「' + line.name + '」。' : line ? '' : '可在酒馆的「API 连接」中添加其他连接。';
      out.routeRefresh = row('routeRefresh', connectionHint + (disabled ? disabled + '随后可更换排版。' : hintOf('routeRefresh')),
        '<div data-layout="' + esc(label) + '"><div class="row-acts">' +
        '<button type="button" class="plain sm" data-act="switchLine"' + (locked || !line || heminiLines.busy ? ' disabled' : '') + '>切换连接</button>' +
        action('routeLayout|next', '更换排版', !!disabled) +
        (routeLayout ? action('routeLayout|restore', '恢复默认') : '') + '</div></div>', true);
    }
    return out;
  }
  const logLine = () => {
    const logs = heminiErrorLog.list(), last = logs[0];
    return last ? '已记录 ' + logs.length + ' 份，最近一次：' + heminiErrorLog.when(last.at).slice(5, 16) + '，' + last.title + '。' : '';
  };
  // 右页用的一张小结：上一条回复怎么样，这一轮发了些什么。
  function brief() {
    const { records, config: c, connected } = api.snapshot(), r = records[0], old = oldScriptNotice();
    const off = c.mode === 'off';
    const bad = ['length_limit', 'transport_error', 'wait_timeout', 'retry_timeout', 'provider_blocked', 'possible_refusal', 'empty', 'malformed_output', 'render_loss'].includes(r?.result?.classification);
    return {
      mode: c.mode, config: c, connected, notice: old, has: !!r, bad,
      title: old ? '旧版脚本还在运行' : !connected || off ? '使用酒馆默认方式发送' : r ? label(r) : '暂无记录',
      text: old || (!connected ? '当前酒馆未提供所需接口。' : off ? '「消息整理」为「原生」，暂无记录。' :
        r ? [channelName(r), r.retry ? retryLabels[r.retry] : ''].filter(Boolean).join('，') : '发送消息后，此处将显示发送方式、接收结果和重试情况。'),
      meter: r && !off && r.metrics ? meter(r) : '',
      logs: heminiErrorLog.list().slice(0, 3),
    };
  }

  function scale(percent) {
    const pos = Math.max(0, Math.min(100, percent));
    const ticks = Array.from({ length: 41 }, (_, i) => '<line x1="' + i * 2.5 + '%" x2="' + i * 2.5 + '%" y1="' +
      (i % 10 === 0 ? 3 : i % 2 ? 12 : 8) + '" y2="18" stroke="' + (2.5 * i <= pos ? 'var(--k)' : 'var(--line3)') + '"/>').join('');
    return '<div class="p-scale"><div><strong>' + pos + '</strong><small>%</small></div>' +
      '<svg aria-hidden="true" focusable="false" stroke-width="1"><line x1="0" x2="100%" y1="18" y2="18" stroke="var(--line3)"/>' +
      ticks + '<line x1="' + pos + '%" x2="' + pos + '%" y1="0" y2="22" stroke-width="3" stroke="var(--k)"/></svg></div>';
  }
  function meter(r) {
    const m = r.metrics, u = r.usage;
    const labels = { preset:'预设', history:'过往对话', memory:'剧情档案', lore:'世界书与资料',
      card:'角色与开场', turn:'本轮发言', other:'其他' };
    const parts = Object.entries(m.breakdown).sort((a,b) => b[1] - a[1]);
    const fmt = n => Number(n).toLocaleString('zh-CN');
    const reported = u ? group(u.input != null ? '输入 ' + fmt(u.input) : '', u.output != null ? '输出 ' + fmt(u.output) : '',
      u.cached == null ? '缓存未提供' : '缓存读取 ' + fmt(u.cached) + (u.input ? ' · ' + (u.cached / u.input * 100).toFixed(1) + '%' : '')) : '';
    return (r.words ? note('本轮正文目标 ' + r.words.min + '～' + r.words.max + ' 字') : '') + head('本轮输入 · 约 ' + fmt(m.estimate) + ' Token') +
      (parts.length ? '<div class="p-meter" aria-hidden="true">' + parts.map(([k,n]) =>
        '<i class="p-' + k + '" style="flex:' + n + '"></i>').join('') + '</div>' +
        '<div class="p-legend">' + parts.map(([k,n]) =>
          '<span><i class="p-' + k + '"></i>' + labels[k] + ' <b>' + fmt(n) + '</b></span>').join('') + '</div>' : '') +
      (reported ? head(r.background?'最后一次服务商回执 · Token':'服务商回执 · Token') + reported : note(hintOf('noUsage')));
  }
  function delivery(r) {
    const s = heminiErrorLog.stats?.(r.id);
    if (!s?.counts.total) return '';
    const { row, counts: n } = s;
    const labels = { ok:'收到正文', blocked:'服务商拦截', refusal:'疑似文本拒答', http:'接口错误', network:'连接失败',
      service:'服务错误', timeout:'超时', cut:'断流', length:'达到上限', empty:'空回复', lost:'显示异常',
      malformed:'格式异常', tool:'工具未完成正文', unknown:'未确认结束', stopped:'已停止' };
    const change = (a,b) => a === b ? b || '未提供' : (a || '未提供') + ' → ' + (b || '未提供');
    const titles = { model:'模型', version:'版本', provider:'服务商' };
    const drift = (s.changed || []).map(d => field('上次 → 本次 · ' + titles[d.key], change(d.a, d.b))).join('');
    const receipt = row ? group('发送 ' + row.count + ' 次', '首次 · ' + labels[row.first], '最终 · ' + labels[row.last]) +
      fold('模型与服务商回执', field('请求模型', change(row.start.requested, row.end.requested)) +
        field('返回模型', change(row.start.model, row.end.model)) +
        ((row.start.version && row.start.version !== row.start.model) || (row.end.version && row.end.version !== row.end.model) ? field('模型版本', change(row.start.version, row.end.version)) : '') +
        field('返回服务商', change(row.start.provider, row.end.provider)) +
        note('同一轮内，箭头左侧为首次发送，右侧为末次发送。渠道可能使用别名，仅凭名称无法确认节点。')) +
      (drift ? fold('与上次请求该模型相比，首次回执有变化', drift) : '') : '';
    const ratio = value => value + ' / ' + n.total;
    return receipt + fold('当前聊天 · 最近 ' + n.total + ' 轮', field('首次收到正文', ratio(n.ok)) +
      field('首次服务商拦截', ratio(n.blocked)) + field('首次疑似文本拒答', ratio(n.refusal)) +
      field('首次出错或截断', ratio(n.errors)) + (n.other ? field('首次未确认正文', ratio(n.other)) : '') +
      field('最终收到正文', ratio(n.final)) + note('共发送 ' + n.requests + ' 次，含重试。仅统计当前页面记录的主对话，主动停止不计入。'));
  }
  function health(r) {
    const o = r.result, m = r.metrics, first = r.lcp?.first;
    // 结束标记说明连接是否传完，不能单凭 stop 判断写出了正文。
    const uncertain = o.classification==='possible_refusal' && !serviceLabel(o);
    const ended = HeminiResponse.completion(o,r.channel)==='stop';
    const partial = r.channel?.incomplete && !o.stopped && ['unknown','tool','stop'].includes(o.upstream);
    const endText = r.channel?.emptyStop && ended ? '接口正常结束，但没返回正文' : partial ? (r.channel.path==='error' ? '流式传输或解析中断' : '工具回包不完整') :
      !ended ? reasons[o.upstream] : serviceLabel(o) ? '仅收到服务提示，未收到正文' :
      uncertain ? '服务已结束回复，请核对原文' : o.upstream==='tool' ? '工具已回传完整数据' : reasons[o.upstream];
    const retryText = uncertain && r.retry==='received' ? '疑似拒答，已保留原回复' : retryLabels[r.retry];
    const seconds = ms => ms < 100 ? '不足 0.1 秒' : (ms / 1000).toFixed(1) + ' 秒';
    const flag = o.upstream === 'blocked' || o.possibleRefusal ? '' : o.bodyPresent ? '<span class="tag teal">有正文</span>' : o.recoveredChars ?
      '<span class="tag">临时显示</span>' : o.bodyPresent === false ? '<span class="tag">未见正文</span>' : '';
    const result = o.classification === 'missing_optional' ? '缺少' + o.missing.map(k => part[k] || k).join('、') : label(r);
    return '<div class="p-status"><h3>' + esc(result) + '</h3>' + (['received', 'complete', 'empty'].includes(o.classification) ? '' : flag) + '</div>' +
      group(channelName(r), r.effort ? '已附上思考强度 ' + r.effort : '') +
      (o.slateMissing && o.ended && !o.stopped && !o.failed ? note('本轮已发送五栏要求，回复中没有完整的五栏。') : '') +
      (o.variableBlock || o.variableRecord ? group(
        o.variableBlock === 'incomplete' ? 'MVU · 变量块未闭合' : o.variableBlock ? 'MVU · 已收到变量块' : 'MVU',
        o.variableRecord ? '本候选已有变量记录' : '暂未看到本候选的变量记录') : '') +
      ((o.variableBlock === 'received' || o.variableRecord) && o.variableProcessing === false && o.ended && !o.stopped && !o.failed ?
        note('尚未确认 MVU 处理了这条回复。已有记录可能是初始值。请等解析结束，若最新回复的状态仍不对，可点击「重新处理变量」。') : '') +
      (o.variableProcessing && !o.variableRecord && o.ended && !o.stopped && !o.failed ?
        note('MVU 已开始处理。若解析结束后最新回复仍没有记录，可点击「重新处理变量」。') : '') +
      (r.channel?.session ? group('分层对话 · 已使用', (r.channel.session.opening ? '含开场 · ' : '') +
        '历史 ' + r.channel.session.archived + ' 组' + (r.channel.session.live ? ' · 已同步世界书' : '')) :
        r.channel?.sessionSkip ? group('分层对话 · 本轮未使用', r.channel.sessionSkip) : '') +
      (r.channel?.pairs ? group('对话配对 · ' + r.channel.pairs + ' 组', '保留原提示词位置') :
        r.channel?.pairSkip ? group('对话配对 · 本轮未使用', r.channel.pairSkip) : '') +
      (r.channel?.formHistory ? group('开场表单 · 已精简历史', '保留原页面') : '') +
      (r.channel?.form ? group('开场表单 · 已识别提交', '保留原页面') :
        r.channel?.sources && !r.channel.session ? group('本轮世界书 · 单独传递', '保留原对话') : '') +
      (o.upstream === 'blocked' ? note((r.channel?.filtered ? '上游返回了内容过滤标记（content_filter）。' : '上游返回了拦截标记。') +
        (r.background ? '已保留最后收到的提示或文字。' : r.retry ? '原回复保留在候选中。' : '已保留收到的内容。')) :
        r.channel?.path === 'text' && !r.channel.incomplete && !r.channel.shared ? note('本轮已要求使用正文工具。酒馆没有识别到对应参数，已保留普通文字。') : '') +
      (r.channel?.path === 'pending' && r.channel.sent !== false && !r.channel.updates ?
        note('有些连接会在完成时一次交回全文。中途断开时，只能保留已经收到的文字。') : '') +
      group('结束原因 · ' + endText,
        o.streamChars == null ? '' : '流式接收 ' + o.streamChars + ' 字符',
        o.storedChars == null ? '' : '已存 ' + o.storedChars + ' 字符') +
      delivery(r) +
      (o.firstFrameMs != null ? group('首段数据 ' + seconds(o.firstFrameMs),
        o.firstTextMs == null ? '未收到流式文字' : '首段文字 ' + seconds(o.firstTextMs)) : '') +
      (r.channel?.envelope ? group('已还原整包回复',r.channel.envelope==='json' ? '接口直接返回了整包 JSON' : '流式连接收到了一条完整消息') : '') +
      (r.channel?.coalesced ? group('已合并 ' + r.channel.coalesced + ' 次空白刷新',
        '共收到 ' + r.channel.frames + ' 段数据') : '') +
      (r.retry ? field(r.attempts?.[0]?.reason==='empty' ? '空回补发' : r.attempts?.[0]?.reason==='missingTool' ? '工具补发' : '拒答重试', (r.retryAttempt ? r.retryAttempt + ' / ' + r.retryLimit + ' · ' : '') +
        (r.retryWait ? '等待 ' + r.retryWait + ' 秒 · ' : '') + retryText) :
        r.retrySkip ? field('拒答重试', r.retrySkip) :
        o.ended && o.contentFilter && !o.apologyOnly && !o.pgNotice && !o.explanationOnly ?
          field('拒答重试', '无法确认只有服务提示，已保留原回复') : '') +
      (r.attempts?.length ? fold('各次结果',r.attempts.map(({reason,usage},i)=>
        field(i?'重试 '+i:'首次',reason==='received' ? (uncertain && i===r.attempts.length-1 ? '疑似拒答，已保留原回复' : '收到回复') : HeminiRetryCopy[reason] || '未确认') +
        (usage ? group(usage.input!=null?'输入 '+usage.input:'',usage.output!=null?'输出 '+usage.output:'',
          usage.cached!=null?'缓存读取 '+usage.cached:'') : '')).join('')) : '') +
      (o.recoveredChars ? note('中断前有 ' + o.recoveredChars + ' 个字符未写入聊天。换楼前可在正文下方复制或放入编辑框。') : '') +
      (o.malformed.length ? note('未闭合或格式异常　' + o.malformed.map(k => part[k] || k).join('、')) : '') +
      meter(r) + head('与上次相比 · 开头相同的部分') + (r.lcp ? scale(r.lcp.percent) +
        group(r.lcp.bytes + ' / ' + r.lcp.previous + ' 字节', r.streak ? '前部稳定 ' + r.streak + ' 轮' : '') +
        field('首处变化', first ? '第 ' + first.index + ' 条 · ' + displayName(first.source) : '消息完全相同') :
        note('收到两次可比较的纯文本请求后显示。')) +
      head('本轮发送') + group('共 ' + r.layout.length + ' 条', '节省 ' + r.saved + ' 字符') +
      (r.prefixed ? note('已将 ' + r.prefixed + ' 条固定规则移到历史之前，保留全部原文。') : '') +
      r.notes.map(note).join('') + fold('统计口径', field('旧楼清理', r.cleaned + ' 条') +
        (m.capacity ? field('对话容量', m.capacity.toLocaleString('zh-CN') + ' Token') : '') +
        (m.outputLimit ? field('输出上限', m.outputLimit.toLocaleString('zh-CN') + ' Token') : '') +
        field('处理时间', r.ms ? r.ms + ' 毫秒' : '不足 1 毫秒') +
        note('按酒馆发送前的消息比较。渠道可能再次转换，缓存和费用以服务端为准。Token 按文字估算。'));
  }

  function packet(r, state) {
    return line('临时查看文本', state.capture ? '只留最近一轮，关掉开关或换聊天即清除。' : '开启后，从下一轮开始可在本地预览。',
      sw('capture', state.capture, '临时查看文本', state.config.mode === 'off')) +
      (r ? (r.preview ? note('链接、媒体和工具内容已省略。复制前请检查个人信息。') +
          fold('预览 JSON', '<pre class="p-data"></pre>' + btn('copy', '复制预览')) : '') +
        head('消息顺序') + group(r.layout.length + ' 条消息', '媒体 ' + r.metrics.media + ' 项', '工具消息 ' + r.metrics.tools + ' 条') +
        ['前部设定', '聊天历史', '尾部资料'].map((title, z) => {
          const lines = r.layout.map((x, i) => x.zone === z + 1 ?
            '<div class="p-row"><b>' + String(i + 1).padStart(2, '0') + '</b><p>' + esc(role[x.role] + ' · ' + displayName(x.source)) +
            '</p><small>' + x.chars + ' 字符</small></div>' : '').filter(Boolean);
          return lines.length ? fold(title + ' · ' + lines.length, '<div class="p-messages">' + lines.join('') + '</div>') : '';
        }).join('') : note('等待本轮发言。'));
  }
  function routing(r, state) {
    const iso = state.isolation, plan = r?.context, delta = r?.delta;
    const kinds = { character: '人物', place: '场景', item: '物品', memory: '记忆', promise: '约定', rule: '设定', event: '事件' };
    const changes = delta && [['新增', delta.added], ['变动', delta.changed], ['移除', delta.removed]].filter(x => x[1].length);
    const mem = r?.memory, scenes = r?.scenes, wr = r?.worldRecall;
    return (r?.semantic ? head('语义检索') + group('候选 ' + r.semantic.pool + ' 条',
        '已有向量 ' + r.semantic.reused + ' 条', '重排 ' + r.semantic.ranked + ' 条', r.semantic.ms + ' 毫秒') +
        (r.semantic.promoted === 0 && r.semantic.used ? note('重排未给出明确结果，沿用向量召回。') : '') +
        (r.semantic.timeout ? note('等待超时，沿用已有结果。') : r.semantic.embedFailed || r.semantic.rankFailed ?
          note('部分接口未返回可用结果，已按现有资料继续。') : '') : '') + (mem || scenes ? head('历史剧情') : '') +
      (mem ? group('共 ' + mem.total + ' 卷', '常驻 ' + mem.resident + ' 卷', '其中固定 ' + mem.pinned + ' 卷',
        '调回 ' + mem.recalled.length + ' 卷') +
        (mem.overflow ? note('固定卷较多，留给其他内容的空间会减少。') : '') +
        (mem.recalled.length ? mem.recalled.map(v => field('第 ' + v.number + ' 卷',
          '第 ' + v.from + '～' + v.to + ' 楼 · ' + v.reason)).join('') +
          field('调回用量', '约 ' + mem.used + ' / ' + mem.budget + ' Token') :
          mem.total > mem.resident ? note(!mem.budget ? '本轮没有剩余空间。' :
            mem.matches ? '相关旧卷已全部附带，或超出剩余空间。' : '本轮未找到相关旧卷。') : '') : '') +
      (scenes?.reduced ? field('早期消息摘录', scenes.reduced + ' 条旧回复 · 近 ' + scenes.protected + ' 轮保留原文') +
        field('摘录节省', '约 ' + scenes.saved + ' Token') : '') +
      head('后台隔离') + group('静默 ' + (iso.quiet || 0) + ' 次', '代写 ' + (iso.impersonate || 0) + ' 次', '变量 ' + (iso.mvu || 0) + ' 次') +
      field('移除叙事规则', (iso.stripped || 0) + ' 条') + (state.skipped ? note('有 ' + state.skipped + ' 次未关联或异常，沿用原请求。') : '') +
      (delta ? head(r.base == null ? '首次记录' : '与第 ' + r.base + ' 楼相比') +
        (changes.length ? changes.map(([k, v]) => field(k, v.map(displayName).join('、'))).join('') : note('条目未变。')) +
        (r.moved ? field('后移资料', r.moved + ' 条') : '') +
        (r.hooks.length ? field('卡片核对项', r.hooks.length + ' 条') : '') : '') +
      (r?.metrics.markers.length ? note('保留原位　' + r.metrics.markers.join('、')) : '') + head('卡片资料') +
      (plan ? group('选取 ' + plan.selected.length + ' 条', '合并 ' + plan.stats.merged + ' 条',
        plan.stats.present ? '原生已带 ' + plan.stats.present + ' 条' : '',
        '约 ' + plan.stats.used + ' / ' + plan.stats.budget + ' Token') +
        plan.selected.map(x => field(x.name || kinds[x.type], [({ brief: '简档', standard: '常规', full: '完整' })[x.level],
          x.cost + ' Token', x.reasons.join('、')].filter(Boolean).join(' · '))).join('') : note(wr?.recalled?.length ? '普通世界书已按话题补充召回。' : '本轮沿用酒馆原生资料。')) +
      (wr?.recalled?.length ? head('世界书补漏召回') + group('候选 ' + wr.pool + ' 条', '召回 ' + wr.recalled.length + ' 条', '约 ' + wr.used + ' / ' + wr.budget + ' Token') +
        wr.recalled.map(x => field(x.name, x.tokens + ' Token · 得分 ' + x.score)).join('') : '') +
      (r?.echoRadar?.words?.length ? head('跨轮词频雷达') + field('本轮轻提醒避开', r.echoRadar.words.join('、') + '（扫描近 ' + r.echoRadar.scannedFloors + ' 楼 · ' + r.echoRadar.ms + 'ms）') : '');
  }
  function logs() {
    const list = heminiErrorLog.list();
    if (!list.length) return '<div class="p-status"><h3>暂无错误记录</h3></div>' + note(hintOf('errorLog'));
    return note('日志仅保存在本机，不会自动上传。内容包含对话和角色设定原文，密钥已移除，请仅发送给可信任的人。') +
      list.map(x => line(x.title, [heminiErrorLog.when(x.at).slice(5, 16), x.source, x.recovered ? '自动重试后已恢复' : '', Math.max(1, Math.round(x.size / 1024)) + ' KB'].filter(Boolean).join(' · '),
        '<div class="upd-acts">' + btn('logSave|' + x.id, '导出') + btn('logCopy|' + x.id, '复制') + '</div>')).join('') +
      '<div class="upd-acts">' + (list.length > 1 ? btn('logSave|all', '全部导出') : '') + btn('logClear', '清空') + '</div>';
  }
  function draw(keep) {
    if (!root) return;
    const state = api.snapshot(), r = state.records[index], body = root.querySelector('.detail');
    const scroll = keep ? body.scrollTop : 0;
    const focus = root.activeElement?.dataset?.p;
    root.querySelector('.hd-meta').textContent = tab === 'logs' ? '本地记录 · 最近十份' : '本地记录 · 最近三次';
    const unfolded = keep ? [...body.querySelectorAll('details[open]')].map(d => d.querySelector('summary')?.textContent) : [];
    for (const b of root.querySelectorAll('.p-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.p === 'tab|' + tab));
    const warning = tab === 'health' ? oldScriptNotice() : '';
    body.innerHTML = (warning ? note(warning) : '') + (tab === 'logs' ? logs() : tab === 'packet' ? packet(r, state) :
      tab === 'routing' ? routing(r, state) : r ? health(r) :
      '<div class="p-status"><h3>' + (state.config.mode === 'off' ? '原生发送' : '等待发言') + '</h3></div>' +
      note(state.config.mode === 'off' ? '协议已暂停。' : state.connected ?
        '下一轮会显示正文接收情况和消息变化。' : '当前客户端沿用原生发送。'));
    const pre = body.querySelector('pre');
    if (pre && r?.preview) pre.textContent = JSON.stringify(r.preview, null, 2);
    for (const d of body.querySelectorAll('details')) if (unfolded.includes(d.querySelector('summary')?.textContent)) d.open = true;
    root.querySelector('.p-foot').innerHTML = tab !== 'logs' && state.records.length ? '<div class="foot-summary"><div class="seg-switch" role="group" aria-label="发包记录">' +
      state.records.map((rec, i) => btn('round|' + i, i ? '前 ' + i + ' 次' : '最近', 'seg-chip', 'aria-pressed="' + (index === i) + '"')).join('') +
      '</div></div>' + (state.anchorPending ? '<span class="p-live" role="status">下轮重建基线</span>' : btn('reset', '重建基线')) : '';
    body.scrollTop = scroll;
    if (focus) [...root.querySelectorAll('[data-p]')].find(n => n.dataset.p === focus)?.focus({ preventScroll: true });
  }
  function close() {
    try { const d = root?.querySelector('dialog'); if (d?.open) { heminiForm.unsheet(d); d.close(); } } catch {}
    releaseTheme?.(); releaseTheme = null;
    host?.remove(); root = null; host = null;
    restoreFocus?.();
    restoreFocus = null;
  }

  function open(target) {
    if (runtimeDisposed) return;
    heminiErrorLog.onDelivery?.(() => { if (root && tab === 'health') draw(true); });
    close(); tab = Object.hasOwn(tabs, target) ? target : 'health'; index = 0;
    D.getElementById(id)?.remove();
    restoreFocus = sheetReturnFocus();
    host = D.createElement('div'); host.id = id; releaseTheme = sheetTheme(host);
    root = host.attachShadow({ mode: 'open' });
    const style = D.createElement('style');
    style.textContent = WINDOW_CSS;
    const dlg = D.createElement('dialog');
    dlg.className = 'hm-sheet';
    dlg.setAttribute('aria-labelledby', 'p-heading');
    dlg.innerHTML = '<div class="dialogue"><header><div class="hd-title">' +
      '<h2 id="p-heading" tabindex="-1">诊断和日志</h2><span class="hd-meta">本地记录 · 最近三次</span></div>' +
      '<button type="button" class="close-btn" aria-label="关闭" data-p="close">×</button></header>' +
      '<nav class="p-tabs" aria-label="协议分区">' + Object.entries(tabs).map(([k, v]) => btn('tab|' + k, v, '')).join('') +
      '</nav><main class="detail"></main><footer class="modal-foot p-foot"></footer></div>';
    root.append(style, dlg);
    heminiLayer().appendChild(host);
    dlg.addEventListener('pointerdown', () => { host.dataset.input = 'pointer'; });
    dlg.addEventListener('keydown', () => { host.dataset.input = 'keyboard'; });
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dlg.addEventListener('click', async e => {
      if (e.target === dlg) { close(); return; }
      const el = e.target?.closest('[data-p]');
      if (!el || el.disabled) return;
      const [cmd, arg] = el.dataset.p.split('|');
      if (cmd === 'close') { close(); return; }
      if (cmd === 'copy') {
        const text = api.snapshot().records[index]?.preview;
        if (!text) return;
        try { await W.navigator.clipboard.writeText(JSON.stringify(text, null, 2)); el.textContent = '已复制'; }
        catch { el.textContent = '请手动选择文本'; }
        return;
      }
      if (cmd === 'logSave' || cmd === 'logCopy') {
        const done = await (cmd === 'logSave' ? heminiErrorLog.save(arg) : heminiErrorLog.copy(arg));
        el.textContent = done ? (cmd === 'logSave' ? '已导出' : '已复制') : cmd === 'logSave' ? '导出失败' : '复制失败，请用导出';
        return;
      }
      if (cmd === 'logClear') {
        if (!el.dataset.sure) { el.dataset.sure = '1'; el.textContent = '再点一次清空'; return; }
        await heminiErrorLog.clear();
      }
      if (cmd === 'tab') tab = arg;
      else if (cmd === 'round') index = Number(arg);
      else if (cmd !== 'logClear') api.action(cmd, arg);
      draw(cmd !== 'tab' && cmd !== 'round');
    });
    draw(false); heminiForm.sheet(dlg); watchHeminiScroll(dlg);
    root.getElementById('p-heading').focus({ preventScroll: true });
  }
  return { connect: a => { api = a; }, parts, brief, open, close,
    clear: () => { index = 0; if (root) draw(false); },
    refresh: () => { if (root) draw(true); } };
}
