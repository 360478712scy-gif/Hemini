// 潮痕 · 请求回执。沿用设置页票根、文字、纸纹与滑块，最长相同前缀用一把刻尺表示。
function createProtocolUI() {
  const id = 'hemini-protocol-host';
  const tabs = { health: '本轮诊断', packet: '消息预览', routing: '资料去向', lab: '实验室' };
  const modes = { full: '满血', lite: '兼容', off: '原生' };
  const levels = { off: '关闭', light: '轻度', standard: '标准', deep: '深度' };
  const reasons = { unknown: '未提供', stop: '正常结束', length: '达到上限', blocked: '服务端拦截',
    error: '连接异常', disconnect: '连接中断', tool: '调用工具' };
  const retryLabels = { running: '正在同楼重抽', received: '已收到新回复', repeat: '仍是短答，已停止重试',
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
    addon_guided_options: '行动选项', addon_scene_clock: '时间栏', addon_story_summary: '剧情摘要', addon_mvu_force: '状态栏',
    hemini_echo_player: '复述玩家对话', hemini_word_count_2000: '篇幅',
  };
  const displayName = key => friendly[key] || (/^hemini_r18/.test(key) ? '亲密挡位' : /^hemini_pace/.test(key) ? '推进速度' :
    /^hemini_pov/.test(key) ? '叙事视角' : /^style_/.test(key) ? '文风' : /^hemini_agency/.test(key) ? '叙事控制' :
    /^hemini_mind/.test(key) ? '内心模式' : key);
  let api, host, root, releaseTheme, restoreFocus, tab = 'health', index = 0;
  const label = r => r?.retry === 'timeout' ? '重试等待超时' : HeminiResponse.labels[r?.result?.classification] || '等待发言';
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
  function section(locked) {
    const { records, config: c, connected } = api.snapshot(true), r = records[0];
    const disable = locked ? ' disabled' : '';
    const selection = k => k === 'clean' && c.mode === 'lite' && c.clean === 'deep' ? 'standard' : c[k];
    const seg = (field, labels, title) => '<div class="seg-switch" role="group" aria-label="' + title + '">' +
      Object.entries(labels).map(([v, txt]) => '<button type="button" class="seg-chip" aria-pressed="' +
        (selection(field) === v) + '" data-act="protocol|' + field + '|' + v + '"' +
        (field === 'clean' && (c.mode === 'off' || v === 'deep' && c.mode !== 'full') ? ' disabled' : disable) + '>' + txt + '</button>').join('') + '</div>';
    const action = (a, text) => '<button type="button" class="quiet" data-act="protocol|' + a + '"' + disable + '>' + text + '</button>';
    const desc = !connected ? '当前客户端沿用原生发送。' : c.mode === 'off' ? '沿用原生发送，保留原有正则和总结。' :
      c.mode === 'lite' ? '只清理旧楼、隔离后台，停用实验功能。' : '按场景选择卡片资料，保留已收到的正文。';
    const status = oldScriptNotice() || (c.mode === 'off' ? '原生发送' :
      [channelName(r),label(r),r?.lcp ? '开头相同 ' + r.lcp.percent + '%' : ''].filter(Boolean).join(' · '));
    const retryLimit = '只有中英文模板道歉或已识别的 PG 提示时，在同一楼自动重抽。PG Gemini 最多两次，其他连接一次，可能额外计费。可左滑查看原回复。普通连接等 12 秒，PG 流式无数据等 20 秒，有数据等 40 秒。' +
      (c.toolBody ? '工具正文有回传时，两次合计最多等 120 秒出字。' : '');
    return line('本轮状态', status, '<div class="foot-acts">' + action('open|health', '本轮诊断') +
        action('open|lab', '实验室') + '</div>', true) +
      line('协议模式', desc, seg('mode', modes, '协议模式'), true) +
      line('旧楼清理', c.mode === 'off' ? '原生模式下暂停。' : c.mode === 'lite' ? '只改发送副本，兼容模式最多清理到标准档。' : '只改发送副本。深度会去掉旧摘要。', seg('clean', levels, '旧楼清理'), true) +
      line('道歉自动重试', c.mode === 'full' ? retryLimit : '仅在满血模式生效。',
        toggleSwitch('protocol|flag|apologyRetry', c.mode === 'full' && c.apologyRetry, '道歉自动重试', locked || c.mode !== 'full'));
  }

  function scale(percent) {
    const pos = Math.max(0, Math.min(100, percent));
    const ticks = Array.from({ length: 41 }, (_, i) => '<line x1="' + i * 2.5 + '%" x2="' + i * 2.5 + '%" y1="' +
      (i % 10 === 0 ? 3 : i % 2 ? 12 : 8) + '" y2="18" stroke="' + (2.5 * i <= pos ? 'var(--k)' : 'var(--line3)') + '"/>').join('');
    return '<div class="p-scale"><div><strong>' + pos + '</strong><small>%</small></div>' +
      '<svg aria-hidden="true" focusable="false" stroke-width="1"><line x1="0" x2="100%" y1="18" y2="18" stroke="var(--line3)"/>' +
      ticks + '<line x1="' + pos + '%" x2="' + pos + '%" y1="0" y2="22" stroke-width="3" stroke="var(--k)"/></svg></div>';
  }
  function health(r) {
    const o = r.result, m = r.metrics, first = r.lcp?.first;
    const seconds = ms => ms < 100 ? '不足 0.1 秒' : (ms / 1000).toFixed(1) + ' 秒';
    const flag = o.upstream === 'blocked' || o.possibleRefusal ? '' : o.bodyPresent ? '<span class="tag teal">有正文</span>' : o.recoveredChars ?
      '<span class="tag">临时显示</span>' : o.bodyPresent === false ? '<span class="tag">未见正文</span>' : '';
    const result = o.classification === 'missing_optional' ? '缺少' + o.missing.map(k => part[k] || k).join('、') : label(r);
    return '<div class="p-status"><h3>' + esc(result) + '</h3>' + (['received', 'complete', 'empty'].includes(o.classification) ? '' : flag) + '</div>' +
      group(channelName(r), r.effort ? '已附上思考强度 ' + r.effort : '') +
      (r.channel?.form ? group('开场表单 · 已识别提交', '保留原页面') :
        r.channel?.sources ? group('本轮世界书 · 单独传递', '保留原对话') : '') +
      (o.upstream === 'blocked' ? note((r.channel?.filtered ? '上游返回了内容过滤标记（content_filter）。' : '上游返回了拦截标记。') +
        (r.retry ? '原回复保留在候选中。' : '已保留收到的内容。')) :
        r.channel?.path === 'text' && !r.channel.incomplete ? note('本轮已要求使用正文工具。酒馆没有识别到对应参数，已保留普通文字。') : '') +
      (r.channel?.path === 'pending' && !r.channel.updates ?
        note('有些连接会在完成时一次交回全文。中途断开时，只能保留已经收到的文字。') : '') +
      group('结束原因 · ' + (o.upstream === 'tool' && HeminiResponse.completion(o,r.channel) === 'stop' ? '工具正文完整返回' : reasons[o.upstream]),
        o.streamChars == null ? '' : '流式接收 ' + o.streamChars + ' 字符',
        o.storedChars == null ? '' : '已存 ' + o.storedChars + ' 字符') +
      (o.firstFrameMs != null ? group('首段数据 ' + seconds(o.firstFrameMs),
        o.firstTextMs == null ? '未收到流式文字' : '首段文字 ' + seconds(o.firstTextMs)) : '') +
      (r.retry ? field('道歉重试', (r.retryAttempt ? r.retryAttempt + ' / ' + r.retryLimit + ' · ' : '') +
        (r.retryWait ? '等待 ' + r.retryWait + ' 秒 · ' : '') + retryLabels[r.retry]) : '') +
      (o.recoveredChars ? note('中断前有 ' + o.recoveredChars + ' 个字符未写入聊天。已临时显示在本楼，换楼前可选中复制。') : '') +
      (o.malformed.length ? note('未闭合或格式异常　' + o.malformed.map(k => part[k] || k).join('、')) : '') +
      head('与上次相比 · 开头相同的部分') + (r.lcp ? scale(r.lcp.percent) +
        group(r.lcp.bytes + ' / ' + r.lcp.previous + ' 字节', r.streak ? '前部稳定 ' + r.streak + ' 轮' : '') +
        field('首处变化', first ? '第 ' + first.index + ' 条 · ' + displayName(first.source) : '消息完全相同') :
        note('收到两次可比较的纯文本请求后显示。')) +
      head('本轮发送') + group('共 ' + r.layout.length + ' 条', '节省 ' + r.saved + ' 字符', '约 ' + m.estimate + ' Token') +
      (r.prefixed ? note('已将 ' + r.prefixed + ' 条固定规则移到历史之前，保留全部原文。') : '') +
      r.notes.map(note).join('') + fold('统计口径', field('旧楼清理', r.cleaned + ' 条') + field('处理时间', r.ms ? r.ms + ' 毫秒' : '不足 1 毫秒') +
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
    return head('后台隔离') + group('静默 ' + (iso.quiet || 0) + ' 次', '代写 ' + (iso.impersonate || 0) + ' 次', '变量 ' + (iso.mvu || 0) + ' 次') +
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
  function laboratory(state) {
    const cfg = state.config, full = cfg.mode === 'full';
    const flag = (k, desc, lock) => line(desc[0], desc[1], sw('flag|' + k, cfg[k], desc[0], lock));
    const tool = !Object.hasOwn(cfg,'toolBody') ? '' : head('工具调用') +
      flag('toolBody', ['工具正文', '用一次工具调用接收整篇回复，格式可能更稳。部分连接要等一两分钟甚至更久才显示全文，也可能用掉更多输出额度。'], !full) +
      flag('toolForms', ['识别开场表单', '仅 Neon。核对开场、提交和世界书后，把表单和填写内容配对发送，省去样式和脚本。原页面不变。'], !full || !cfg.toolBody || cfg.clean === 'off') +
      flag('toolContext', ['单独传递世界书', '仅 Neon，默认关。把紧跟你发言、被标为用户消息的世界书单独传给工具，可能增加等待时间。关闭后仍用工具接收正文。'], !full || !cfg.toolBody) +
      flag('forwardEffort', ['传递手选思考强度', '让 Neon 直出和工具正文都能用手选档位。自动档不改动，最大档按 high 发送。'], !full) +
      note('仅适配 PG Gemini 自定义流式连接。需要在酒馆开启函数调用。关闭工具正文后，其他插件工具仍由酒馆管理。');
    return tool + head('常规设置') +
      (full ? '' : note('满血模式可用全部选项。' + (cfg.mode === 'off' ? '原生模式已暂停协议。' : '兼容模式只保留清理和隔离。'))) +
      flag('isolate', ['后台隔离', '减少总结、代写和变量提取受到的干扰。依赖预设文风的后台任务也会失去这些规则。'], cfg.mode === 'off') +
      flag('context', ['按场景选资料', '从卡片提供的公开资料里挑选相关内容。空间不足时会跳过部分条目。'], !full) +
      flag('retrieval', ['优先相关条目', cfg.context ? '按卡片提供的相关度调整顺序，可能挤掉排在后面的资料。无需联网。' : '先开启「按场景选资料」。'], !full || !cfg.context) +
      line('副模型总结', '在剧情档案里选模型，调用另计费用。', btn('summary', '打开档案')) +
      head('实验功能 · 默认关闭') +
      Object.entries(HeminiAdvanced.switches).filter(([k]) => k !== 'retrieval').map(([k, desc]) => flag(k, desc, !full)).join('') +
      '<p class="foot-note">缺少适配或出现冲突时，沿用原生发送。</p>';
  }
  function draw(keep) {
    if (!root) return;
    const state = api.snapshot(), r = state.records[index], body = root.querySelector('.detail');
    const scroll = keep ? body.scrollTop : 0;
    const focus = root.activeElement?.dataset?.p;
    root.querySelector('.hd-meta').textContent = tab === 'lab' ? '实验室 · 本机设置即时生效' : '本地记录 · 最近三次';
    const unfolded = keep ? [...body.querySelectorAll('details[open]')].map(d => d.querySelector('summary')?.textContent) : [];
    for (const b of root.querySelectorAll('.p-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.p === 'tab|' + tab));
    const warning = tab === 'health' || tab === 'lab' ? oldScriptNotice() : '';
    body.innerHTML = (warning ? note(warning) : '') + (tab === 'lab' ? laboratory(state) : tab === 'packet' ? packet(r, state) :
      tab === 'routing' ? routing(r, state) : r ? health(r) :
      '<div class="p-status"><h3>' + (state.config.mode === 'off' ? '原生发送' : '等待发言') + '</h3></div>' +
      note(state.config.mode === 'off' ? '协议已暂停。' : state.connected ?
        '下一轮会显示正文接收情况和消息变化。' : '当前客户端沿用原生发送。'));
    const pre = body.querySelector('pre');
    if (pre && r?.preview) pre.textContent = JSON.stringify(r.preview, null, 2);
    for (const d of body.querySelectorAll('details')) if (unfolded.includes(d.querySelector('summary')?.textContent)) d.open = true;
    root.querySelector('.p-foot').innerHTML = tab === 'lab' ? '<span class="p-meta">调整立即生效</span>' + btn('defaults', '恢复推荐设置') :
      state.records.length ? '<div class="foot-summary"><div class="seg-switch" role="group" aria-label="发包记录">' +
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
      if (cmd === 'tab') tab = arg;
      else if (cmd === 'round') index = Number(arg);
      else api.action(cmd, arg);
      draw(cmd !== 'tab' && cmd !== 'round');
    });
    draw(false); dlg.showModal(); watchHeminiScroll(dlg);
    root.getElementById('p-heading').focus({ preventScroll: true });
  }
  return { connect: a => { api = a; }, section, open, close,
    clear: () => { index = 0; if (root) draw(false); },
    refresh: () => { if (root) draw(true); } };
}
