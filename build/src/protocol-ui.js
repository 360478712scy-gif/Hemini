// 潮痕 · 请求回执。沿用设置页票根、文字、纸纹与滑块，最长相同前缀用一把刻尺表示。
function createProtocolUI(semantic) {
  const id = 'hemini-protocol-host';
  const tabs = { health: '本轮诊断', logs: '报错日志', packet: '消息预览', routing: '资料去向' };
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
    hemini_high_dialogue: '对白', craft_character_stance_speech: '人物立场', craft_anti_cliche_kinematics: '自然文笔',
    addon_guided_options: '行动选项', addon_scene_clock: '时间栏', addon_story_summary: '剧情摘要', addon_mvu_force: '状态栏、插图与 MVU 同步', hemini_pov_dual: '双视角',
    hemini_echo_player: '复述玩家对话', hemini_word_count_2000: '篇幅',
  };
  const displayName = key => friendly[key] || (/^hemini_r18/.test(key) ? '亲密挡位' : /^hemini_pace/.test(key) ? '推进速度' :
    /^hemini_pov/.test(key) ? '叙事视角' : /^style_/.test(key) ? '文风' : /^hemini_agency/.test(key) ? '叙事控制' :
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
    if (c.path === 'pending') return c.updates ? '工具正文 · 正在接收文字' : '工具正文 · 等待文字';
    if (c.path === 'tool') return '工具正文 · ' + (!c.updates ? '未收到可用正文' : c.incomplete ? '部分收到' : c.updates > 1 ? '分次到达' : '整段到达');
    if (c.path === 'text') return c.incomplete ? '已请求工具 · 未收到可用回复' : '已请求工具 · 只收到普通文字';
    if (c.path === 'external') return '酒馆原通道 · 其他工具接管';
    return c.path === 'stopped' ? '工具正文 · 已停止' : '工具正文 · 接收中断';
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
    '旧版独立脚本仍在运行，可能接管当前预设。请保存草稿，等本轮结束后刷新酒馆。' : '';
  function section(locked, page = 'engine') {
    const { records, config: c, connected, canRepair } = api.snapshot(true), r = records[0];
    const full = c.mode === 'full', off = c.mode === 'off';
    const title = s => '<h3 class="sec-lbl">' + esc(s) + '<span class="tag teal">即时</span></h3>';
    const row = (key, desc, control, stack) => '<div data-setting="' + key + '">' +
      line(titleOf(key), desc, control, stack) + '</div>';
    const action = (name, text) => '<button type="button" class="quiet" data-act="protocol|' + name + '"' +
      (locked ? ' disabled' : '') + '>' + esc(text) + '</button>';
    const seg = (name, items, value, disabled = false) =>
      '<div class="seg-switch" role="group" aria-label="' + esc(titleOf(name === 'mode' ? 'protocol' : name === 'memory' ? 'long' : 'clean')) + '">' +
      Object.entries(items).map(([k, v]) => '<button type="button" class="seg-chip" aria-pressed="' +
        (value === k) + '" data-act="protocol|' + name + '|' + k + '"' +
        (locked || disabled || (name === 'clean' && k === 'deep' && !full) ? ' disabled' : '') + '>' + esc(v) + '</button>').join('') + '</div>';
    const flag = (key, id = key, disabled = !full, desc = hintOf(id)) =>
      row(id, desc, toggleSwitch('protocol|flag|' + key, !!c[key], titleOf(id), locked || disabled));

    if (page === 'engine') {
      const status = oldScriptNotice() || (!connected ? '当前客户端沿用原生发送。' : off ? '原生发送' :
        [channelName(r), label(r), r?.lcp ? '开头相同 ' + r.lcp.percent + '%' : ''].filter(Boolean).join(' · '));
      const logs = heminiErrorLog.list(), last = logs[0];
      return row('receipt', status, action('open|health', '查看详情')) + title('回复异常时') +
        row('errorLog', last ? '已记录 ' + logs.length + ' 份，最近一次 ' + heminiErrorLog.when(last.at).slice(5, 16) + '，' + last.title + '。' : hintOf('errorLog'),
          last ? '<div class="upd-acts">' + action('logSave', '导出最近一份') + action('open|logs', '全部') + '</div>' : action('open|logs', '查看'), !!last) +
        flag('formatRepair', 'formatRepair', !canRepair, canRepair ? hintOf('formatRepair') : '当前酒馆未提供显示接口，已沿用原排版。') +
        flag('apologyRetry', 'retry', off, off ? '请先在「更多」将消息整理切换为「兼容」或「满血」。' : hintOf('retry')) +
        (!off && c.apologyRetry ? '<p class="sec-note">' + esc(hintOf('retryTime')) + '</p>' : '');
    }
    if (page === 'memory') {
      const clean = c.mode === 'lite' && c.clean === 'deep' ? 'standard' : c.clean;
      const desc = off ? '原生模式下沿用酒馆设置。' :
        hintOf(({ off:'cleanupOff', light:'cleanupLight', standard:'cleanupStandard', deep:'cleanupDeep' })[clean]) +
        (full ? '原始对话不变。' : '兼容模式最多清理到标准档。');
      const memory = full ? c.memory : 'all', models = semantic.state();
      const status = [models.embed && titleOf('embed'), models.rank && titleOf('rank')].filter(Boolean).join(' · ');
      return title('发给模型的内容') +
        row('long', full ? hintOf(({auto:'balanced',focus:'lean',all:'whole'})[memory]) : '请先在「更多」将消息整理设为「满血」。',
          seg('memory', {auto:'均衡',focus:'精简',all:'完整'}, memory, !full), true) +
        row('clean', desc, seg('clean', levels, off ? 'off' : clean, off), true) +
        flag('scenes', 'scenes', memory === 'all' || clean === 'off',
          memory === 'all' || clean === 'off' ? '选择均衡或精简，开启「省略旧内容」后可用。' : hintOf('scenes')) +
        title('检索模型') + row('semantic', !full ? '在「更多」将消息整理设为「满血」后生效。' :
          status ? status + (models.embed ? ' · 已缓存 ' + models.size + ' 条向量' : '') +
            (memory === 'all' ? '。完整模式已包含全部分卷，无需检索旧卷。' : '') : hintOf('semantic'),
          action('models', status ? '管理连接' : '连接模型'));
    }
    if (page !== 'tools') return '';
    const desc = off ? '沿用酒馆设置，保留原有正则和总结。' :
      full ? '按场景选取角色资料，支持工具正文和自动重试。' : '只清理旧消息、分离后台任务。';
    let tool = '';
    if (Object.hasOwn(c, 'toolBody')) {
      const calling = adapter.getST()?.chatCompletionSettings?.function_calling;
      const state = calling === true ? '酒馆函数调用已开启。' : calling === false ? '酒馆函数调用已关闭。' : '未能读取酒馆的函数调用设置。';
      const notice = oldScriptNotice();
      tool = flag('toolForms', 'toolForms', !full || c.clean === 'off',
          '所有聊天补全模型都可用。核对开场表单后，只从发送副本省去样式和脚本。无需工具调用，需在「记忆」启用「省略旧内容」。') +
        title('工具调用') +
        flag('toolBody', 'toolBody', !full, state + (full ? '' : '需将消息整理设为「满血」。') +
          '适用于 PG Gemini 自定义流式连接。部分渠道会一次显示全文，可能多用一些输出额度。') +
        (calling === false ? line('启用酒馆工具', '会启用当前预设的酒馆函数调用。', action('enableCalling', '开启函数调用'), true) : '') +
        (notice ? '<p class="sec-note">' + esc(notice) + '</p>' : '') +
        flag('toolSession', 'toolSession', !full || !c.toolBody,
          'Neon 和 Helium 默认开启。分开发送开场、历史与本轮资料，系统规则保留原位。关闭后仍可精简开场表单。') +
        flag('toolContext', 'toolContext', !full || !c.toolBody,
          '将紧跟你发言、标为用户消息的世界书单独传给工具。适用 PG Gemini 工具正文，可能增加等待时间。') +
        flag('forwardEffort', 'forwardEffort', !full,
          '为 PG Gemini 补传手选档位，最高档按 high 发送。自动档、自定义请求参数和其他连接沿用酒馆设置。') +
        title('实验功能') +
        flag('toolHistory', 'toolHistory', !full || !c.toolBody,
          '从第二轮起，将上一条回复和你的发言配成工具记录。分层对话优先。可能影响语气和用量，默认关闭。');
    }
    return title('对话处理') + row('protocol', desc, seg('mode', modes, c.mode), true) +
      flag('isolate', 'isolate', off) +
      (full ? flag('context') + (c.context ? flag('retrieval') : '') : '') + tool +
      title('顺序与卡片适配') +
      (full ? Object.entries(HeminiAdvanced.switches).filter(([key]) => key !== 'retrieval')
        .map(([key, entry]) => flag(key, key, false, entry[1])).join('') :
        '<p class="sec-note">切换为满血模式后可调整进阶功能。</p>') +
      row('protocolReset', '还原消息整理、工具调用和重试等本机偏好，保留酒馆开关与剧情档案。', action('defaults', '还原'));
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
  function health(r) {
    const o = r.result, m = r.metrics, first = r.lcp?.first;
    // 结束标记说明连接是否传完，不能单凭 stop 判断写出了正文。
    const uncertain = o.classification==='possible_refusal' && !serviceLabel(o);
    const ended = HeminiResponse.completion(o,r.channel)==='stop';
    const partial = r.channel?.incomplete && !o.stopped && ['unknown','tool','stop'].includes(o.upstream);
    const endText = partial ? (r.channel.path==='error' ? '流式传输或解析中断' : '工具回包不完整') :
      !ended ? reasons[o.upstream] : serviceLabel(o) ? '仅收到服务提示，未收到正文' :
      uncertain ? '服务已结束回复，请核对原文' : o.upstream==='tool' ? '工具已回传完整数据' : reasons[o.upstream];
    const retryText = uncertain && r.retry==='received' ? '疑似拒答，已保留原回复' : retryLabels[r.retry];
    const seconds = ms => ms < 100 ? '不足 0.1 秒' : (ms / 1000).toFixed(1) + ' 秒';
    const flag = o.upstream === 'blocked' || o.possibleRefusal ? '' : o.bodyPresent ? '<span class="tag teal">有正文</span>' : o.recoveredChars ?
      '<span class="tag">临时显示</span>' : o.bodyPresent === false ? '<span class="tag">未见正文</span>' : '';
    const result = o.classification === 'missing_optional' ? '缺少' + o.missing.map(k => part[k] || k).join('、') : label(r);
    return '<div class="p-status"><h3>' + esc(result) + '</h3>' + (['received', 'complete', 'empty'].includes(o.classification) ? '' : flag) + '</div>' +
      group(channelName(r), r.effort ? '已附上思考强度 ' + r.effort : '') +
      (o.variableBlock || o.variableRecord ? group(
        o.variableBlock === 'incomplete' ? 'MVU · 变量块未闭合' : o.variableBlock ? 'MVU · 已收到变量块' : 'MVU',
        o.variableRecord ? '本候选已有变量记录' : '暂未看到本候选的变量记录') : '') +
      ((o.variableBlock === 'received' || o.variableRecord) && o.variableProcessing === false && o.ended && !o.stopped && !o.failed ?
        note('尚未确认 MVU 处理了这条回复。已有记录可能是初始值。请等解析结束，若最新回复的状态仍不对，可点「重新处理变量」。') : '') +
      (o.variableProcessing && !o.variableRecord && o.ended && !o.stopped && !o.failed ?
        note('MVU 已开始处理。若解析结束后最新回复仍没有记录，可点「重新处理变量」。') : '') +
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
        r.channel?.path === 'text' && !r.channel.incomplete ? note('本轮已要求使用正文工具。酒馆没有识别到对应参数，已保留普通文字。') : '') +
      (r.channel?.path === 'pending' && !r.channel.updates ?
        note('有些连接会在完成时一次交回全文。中途断开时，只能保留已经收到的文字。') : '') +
      group('结束原因 · ' + endText,
        o.streamChars == null ? '' : '流式接收 ' + o.streamChars + ' 字符',
        o.storedChars == null ? '' : '已存 ' + o.storedChars + ' 字符') +
      (o.firstFrameMs != null ? group('首段数据 ' + seconds(o.firstFrameMs),
        o.firstTextMs == null ? '未收到流式文字' : '首段文字 ' + seconds(o.firstTextMs)) : '') +
      (r.retry ? field('道歉重试', (r.retryAttempt ? r.retryAttempt + ' / ' + r.retryLimit + ' · ' : '') +
        (r.retryWait ? '等待 ' + r.retryWait + ' 秒 · ' : '') + retryText) :
        r.retrySkip ? field('道歉重试', r.retrySkip) :
        o.ended && o.contentFilter && !o.apologyOnly && !o.pgNotice && !o.explanationOnly ?
          field('道歉重试', '无法确认只有服务提示，已保留原回复') : '') +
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
    return line('临时查看文本', state.capture ? '只留最近一轮，关掉开关或换聊天即清除。' : '开启后，从下一轮开始在本地预览。',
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
    const mem = r?.memory, scenes = r?.scenes;
    return (r?.semantic ? head('语义检索') + group('候选 ' + r.semantic.pool + ' 条',
        '已有向量 ' + r.semantic.reused + ' 条', '重排 ' + r.semantic.ranked + ' 条', r.semantic.ms + ' 毫秒') +
        (r.semantic.promoted === 0 && r.semantic.used ? note('重排未给出明确结果，沿用向量召回。') : '') +
        (r.semantic.timeout ? note('等待超时，沿用已有结果。') : r.semantic.embedFailed || r.semantic.rankFailed ?
          note('部分接口未返回可用结果，已按现有资料继续。') : '') : '') + (mem || scenes ? head('长聊记忆') : '') +
      (mem ? group('共 ' + mem.total + ' 卷', '常驻 ' + mem.resident + ' 卷', '其中固定 ' + mem.pinned + ' 卷',
        '调回 ' + mem.recalled.length + ' 卷') +
        (mem.overflow ? note('固定卷较多，留给其他内容的空间会减少。') : '') +
        (mem.recalled.length ? mem.recalled.map(v => field('第 ' + v.number + ' 卷',
          '第 ' + v.from + '～' + v.to + ' 楼 · ' + v.reason)).join('') +
          field('调回用量', '约 ' + mem.used + ' / ' + mem.budget + ' Token') :
          mem.total > mem.resident ? note(!mem.budget ? '本轮没有剩余空间。' :
            mem.matches ? '相关旧卷已带上或放不下。' : '这轮没有找到相关的旧卷。') : '') : '') +
      (scenes?.reduced ? field('摘取原句', scenes.reduced + ' 条旧回复 · 近 ' + scenes.protected + ' 轮保留原文') +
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
          x.cost + ' Token', x.reasons.join('、')].filter(Boolean).join(' · '))).join('') : note('本轮沿用酒馆原生资料。'));
  }
  function logs() {
    const list = heminiErrorLog.list();
    if (!list.length) return '<div class="p-status"><h3>还没有报错记录</h3></div>' + note(hintOf('errorLog'));
    return note('只存在这台设备上，不会自动上传。里面有本次对话和角色设定的原文，密钥已去掉，只发给你信任的人。') +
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
    try { root?.querySelector('dialog')?.close(); } catch {}
    releaseTheme?.(); releaseTheme = null;
    host?.remove(); root = null; host = null;
    restoreFocus?.();
    restoreFocus = null;
  }

  function open(target) {
    if (runtimeDisposed) return;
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
      '<h2 id="p-heading" tabindex="-1">协议与上下文</h2><span class="hd-meta">本地记录 · 最近三次</span></div>' +
      '<button type="button" class="close-btn" aria-label="关闭" data-p="close">×</button></header>' +
      '<nav class="p-tabs" aria-label="协议分区">' + Object.entries(tabs).map(([k, v]) => btn('tab|' + k, v, '')).join('') +
      '</nav><main class="detail"></main><footer class="modal-foot p-foot"></footer></div>';
    root.append(style, dlg);
    D.body.appendChild(host);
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
    draw(false); dlg.showModal(); watchHeminiScroll(dlg);
    root.getElementById('p-heading').focus({ preventScroll: true });
  }
  return { connect: a => { api = a; }, section, open, close,
    clear: () => { index = 0; if (root) draw(false); },
    refresh: () => { if (root) draw(true); } };
}
