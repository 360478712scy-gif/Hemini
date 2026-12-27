// 只有玩家主动点击时才打开外部页面。复制提示词不读取编辑器、地址或任何聊天内容。
const LOCAL_SEARCH = 'http://127.0.0.1:17331', SILICON = 'https://api.siliconflow.cn';
async function copyModelPrompt(b) {
  const area = b.closest('.detail'), label = area.querySelector('[data-agent-msg]');
  try {
    await W.navigator.clipboard.writeText(GUIDE_TEXT.agentPrompt);
    label.textContent = GUIDE_TEXT.mwCopied;
  } catch {
    if (!area.isConnected) return;
    const text = area.querySelector('.agent-preview textarea');
    text.closest('details').open = true;
    text.focus(); text.select(); text.setSelectionRange(0, text.value.length);
    label.textContent = GUIDE_TEXT.select;
  }
}
// 按意思找旧事：挑一种接法，跟着两步做完。测通了就自动接上，有旧卷就顺手编好目录。
// 检索连接单独建草稿，只在接上或保存时替换运行中的连接，密钥不进入 HTML 或诊断快照。
function createModelUI(model, refresh) {
  let host, root, release, restore, afterClose, refreshIndex;
  function close() {
    if (!host) return;
    refreshIndex = null;
    model.cancel('test');
    const d = root.querySelector('dialog');
    if (d?.open) { heminiForm.unsheet(d); d.close(); }
    const notify = afterClose, focus = restore;
    host.remove(); release?.();
    host = root = release = restore = afterClose = null;
    try { if (!runtimeDisposed) notify?.(); } finally { focus?.(); }
  }
  function open(onClose) {
    if (runtimeDisposed || host) return;
    afterClose = onClose;
    restore = sheetReturnFocus();
    host = D.createElement('div'); host.id = 'hemini-models-host';
    release = sheetTheme(host);
    root = host.attachShadow({ mode: 'open' });
    const style = D.createElement('style');
    style.textContent = WINDOW_CSS;
    const dialog = D.createElement('dialog'), T = GUIDE_TEXT, start = model.editor();
    dialog.className = 'hm-sheet lab-models';
    dialog.setAttribute('aria-labelledby', 'models-title');
    const checkbox = (key, on, text) => '<button type="button" class="sw-btn' + (on ? ' active' : '') + '" role="switch" aria-label="' + esc(text) + '" data-model-toggle="' + key + '" aria-checked="' + on + '"><span class="sw-knob" aria-hidden="true"></span></button>';
    const link = (label, url) => '<a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="' + url + '">' + esc(label) + ' <span aria-hidden="true">↗</span></a>';
    const field = (kind, key, title, value, hint, type = 'text') => '<label class="lab-input"><span>' + title + '</span><input type="' + type + '" autocomplete="off" spellcheck="false" autocapitalize="none" data-connection="' + kind + '-' + key + '" value="' + esc(value) + '" placeholder="' + esc(hint) + '"></label>';
    const way = (id, name, hint) => '<button type="button" class="mw-way" role="radio" data-model="' + id + '" aria-checked="false"><i class="o" aria-hidden="true"></i><b>' + esc(name) + '</b><small>' + esc(hint) + '</small></button>';
    const list = items => '<ol>' + items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>', keyHint = kind => start[kind].key ? (start.remember ? '本机已记住' : '已填写 · 仅本页') : T.mwKeyHint;
    const setRow = (key, control) => '<div class="set-row"><div class="set-copy"><span class="set-title"><b>' + esc(titleOf(key)) + '</b></span><small>' + esc(hintOf(key)) + '</small></div>' + control + '</div>';
    dialog.innerHTML = '<div class="dialogue"><header><div class="hd-title"><h2 tabindex="-1" id="models-title">' + esc(titleOf('semantic')) + '</h2></div><button type="button" class="close-btn" data-model="close" aria-label="关闭">×</button></header><main class="detail mw">' +
      '<p class="mw-lead">' + esc(T.mwLead) + '</p>' +
      '<div class="mw-ways" role="radiogroup" aria-label="' + esc(T.way) + '">' + way('bge', T.mwWayLocalName, T.mwWayLocalHint) + way('cloud', T.mwWayCloudName, T.mwWayCloudHint) + way('own', T.mwWayOwnName, T.mwWayOwnHint) + '</div>' +
      '<div class="mw-steps" hidden>' +
        '<section class="mw-step"><i>1</i><div>' +
          '<div data-for="bge"><h3>' + esc(T.mwLocalOneTitle) + '</h3><p>' + esc(T.mwLocalOneText) + '</p><div class="agent-tools"><button type="button" class="primary" data-agent="copy">' + esc(T.mwCopyPrompt) + '</button><span data-agent-msg role="status"></span></div>' +
            '<details class="agent-preview"><summary>' + esc(T.mwViewPrompt) + '</summary><textarea readonly spellcheck="false" rows="6" aria-label="' + esc(T.mwCopyPrompt) + '">' + esc(T.agentPrompt) + '</textarea></details>' +
            '<details class="model-manual" data-manual="local"><summary>' + esc(T.mwManualFold) + '</summary>' + list([T.localOne, T.localTwo, T.localThree]) + '<p class="mw-links">' + link(T.linkEmb, 'https://huggingface.co/BAAI/bge-m3') + link(T.linkRank, 'https://huggingface.co/BAAI/bge-reranker-v2-m3') + '</p></details></div>' +
          '<div data-for="cloud"><h3>' + esc(T.mwCloudOneTitle) + '</h3><p>' + esc(T.mwCloudOneText) + '</p><p class="mw-links">' + link(T.platform, 'https://www.siliconflow.cn/models/BAAI%2Fbge-m3') + link(T.getKey, 'https://cloud.siliconflow.cn/account/ak') + '</p></div>' +
          '<div data-for="own"><h3>' + esc(T.mwWayOwnName) + '</h3><div class="lab-inputs">' + field('embed', 'url', 'OpenAI 兼容地址', start.embed.url, 'https://…/v1/embeddings', 'url') + field('embed', 'model', '模型名', start.embed.model, '填写服务提供的名称') + '</div><div data-key-own></div></div>' +
        '</div></section>' +
        '<section class="mw-step"><i>2</i><div>' +
          '<div data-for="bge"><h3>' + esc(T.mwLocalTwoTitle) + '</h3><p>' + esc(T.mwLocalTwoText) + '</p></div>' +
          '<div data-for="cloud"><h3>' + esc(T.mwCloudTwoTitle) + '</h3><p>' + esc(T.mwCloudTwoText) + '</p><div data-key-cloud></div></div>' +
          '<div data-for="own"><h3>' + esc(T.mwOwnTwoTitle) + '</h3></div>' +
          '<p class="lab-notice"></p><div class="mw-join"><button type="button" class="primary" data-test="embed" data-join>' + esc(T.mwTestJoin) + '</button><span role="status" data-response="embed"></span></div>' +
        '</div></section>' +
      '</div>' +
      '<section class="mw-done" hidden><i aria-hidden="true"></i><div><h3>' + esc(T.mwDoneTitle) + '</h3><p data-done-text></p><p id="mem-count"></p><button type="button" class="quiet" data-model="edit">修改连接</button></div></section>' +
      '<div class="set-row"><div class="set-copy"><b>在本机记住连接和密钥</b><small>保存在此浏览器，刷新后自动连接。共用设备建议关闭。</small></div>' + checkbox('remember',start.remember,'记住连接和密钥') + '</div>' +
      '<details class="fold mw-more"><summary><span>' + esc(T.mwMoreFold) + '</span></summary><div class="fold-body">' +
        '<p class="p-note">' + esc(T.mwRankNote) + '</p>' + setRow('rank', checkbox('rank', start.rank.on, titleOf('rank'))) +
        '<div class="lab-inputs">' + field('rank', 'url', 'Cohere 兼容地址', start.rank.url, 'https://…/v2/rerank', 'url') + field('rank', 'model', '模型名', start.rank.model, '填写服务提供的名称') + field('rank', 'key', '密钥', '', keyHint('rank'), 'password') + '</div>' +
        '<div class="lab-connection-tail"><span role="status" data-response="rank"></span><button type="button" class="quiet" data-test="rank">测试连接</button></div><p class="p-note" data-rank-help hidden>' + esc(T.helpStep) + '</p>' +
        setRow('embed', checkbox('embed', start.embed.on, titleOf('embed'))) + setRow('publicCards', checkbox('cards', start.cards, titleOf('publicCards'))) +
        setRow('index', '<button class="plain" data-model="index" type="button">建立索引</button>') +
        '<div class="set-row"><div class="set-copy"><small>' + esc(T.lightNote) + '</small></div><button type="button" class="quiet" data-model="local">' + esc(T.light) + '</button></div>' +
      '</div></details>' +
      '</main><footer class="modal-foot"><span id="models-msg" role="status"></span><div class="foot-acts"><button class="quiet" type="button" data-model="clear">断开并清空</button><button class="plain" data-model="save" type="button">保存连接</button><button class="primary" data-model="done" type="button" hidden>' + esc(T.mwFinish) + '</button></div></footer></div>';
    root.append(style, dialog); heminiLayer().appendChild(host);
    const find = selector => dialog.querySelector(selector), all = selector => [...dialog.querySelectorAll(selector)];
    // 密钥只有一个输入框，跟着接法走
    const keyBox = D.createElement('div'); keyBox.innerHTML = field('embed', 'key', '密钥', '', keyHint('embed'), 'password');
    const input = (kind, key) => kind === 'embed' && key === 'key' ? keyBox.querySelector('input') : find('[data-connection="' + kind + '-' + key + '"]');
    const checked = key => find('[data-model-toggle="' + key + '"]').getAttribute('aria-checked') === 'true';
    const flip = (key, on) => { const b = find('[data-model-toggle="' + key + '"]'); b.setAttribute('aria-checked', String(on)); b.classList.toggle('active', on); };
    const index = find('[data-model="index"]'), msg = find('#models-msg'), count = find('#mem-count'), steps = find('.mw-steps'), done = find('.mw-done');
    // 窗口打开后换聊天时由协议层关闭，不能把下一张卡的档案送进上次任务。
    const pool = () => summaryEngine.getMemoryPlan(adapter.getST())?.pool || [];
    const service = url => { try { return new URL(url).origin; } catch { return ''; } };
    let dirty = false, kind_ = '';
    function show(name) {
      kind_ = name; steps.hidden = !name; dialog.dataset.way = name;
      for (const b of all('.mw-way')) b.setAttribute('aria-checked', String(b.dataset.model === name));
      find(name === 'own' ? '[data-key-own]' : '[data-key-cloud]').append(keyBox);
      for (const x of all('[data-for]')) x.hidden = x.dataset.for !== name; find('[data-response="embed"]').textContent = ''; foot();
    }
    // 测通就自动接上，单独的「保存连接」只留给自己填和加排序的时候
    const foot = () => { find('[data-model="save"]').hidden = !done.hidden || !(kind_ === 'own' || find('.mw-more').open); };
    function joined(on) {
      done.hidden = !on; steps.hidden = on || !kind_; find('.mw-ways').hidden = find('.mw-lead').hidden = on;
      find('[data-model="done"]').hidden = !on; foot(); find('[data-model="clear"]').hidden = !on && !model.editor().embed.url;
      if (on) find('[data-done-text]').textContent = service(input('embed', 'url').value) === SILICON ? T.mwDoneTextCloud : T.mwDoneText;
    }
    function missingSecret(data, kind) {
      if (data.key.trim() || service(data.url) !== SILICON) return false;
      const say = T.wrongKey; msg.textContent = say; find('[data-response="' + kind + '"]').textContent = say;
      input(kind, 'key').focus();
      return true;
    }
    function status() {
      const n = pool().length, state = model.state(), indexing = state.manual;
      const origins = ['embed', 'rank'].filter(checked).map(kind => service(input(kind, 'url').value));
      const local = origins.length && origins.every(x => x === LOCAL_SEARCH), cloud = origins.length && origins.every(x => x === SILICON);
      find('.lab-notice').textContent = cloud ? T.cloudNote : hintOf(local ? 'localPrivate' : 'privacy');
      find('[data-rank-help]').hidden = !local || origins.length !== 2;
      index.disabled = !indexing && (!state.embed || !n || dirty);
      index.textContent = indexing ? '停止' : '建立索引';
      count.textContent = indexing ? '正在建立索引…' : dirty ? '保存连接后可建立索引。' : !state.embed ? '启用向量召回并保存连接后可用。' : !n ? '暂无需要检索的旧卷。' : '可检索 ' + n + ' 卷，已缓存 ' + state.size + ' 条向量。';
    }
    function values() {
      const entry = kind => {
        const current = model.editor()[kind], url = input(kind, 'url').value.trim(), secret = input(kind, 'key').value;
        return { on: checked(kind), url, model: input(kind, 'model').value.trim(), key: secret || (url === current.url && !input(kind, 'key').dataset.reset ? current.key : '') };
      };
      return { embed: entry('embed'), rank: entry('rank'), cards: checked('cards'), remember: checked('remember') };
    }
    function edited(e) {
      dirty = true;
      const key = e?.target?.dataset?.connection;
      if (key) find('[data-response="' + key.split('-')[0] + '"]').textContent = '';
      if (key?.endsWith('-key')) e.target.dataset.reset = '1';
      if (key?.endsWith('-url')) { const box = input(key.split('-')[0], 'key'); box.value = ''; box.placeholder = '本地服务可留空'; box.dataset.reset = '1'; }
      msg.textContent = '有修改待保存'; status();
    }
    function pick(action) {
      model.cancel('test');
      const legacy = action === 'local', cloud = action === 'cloud', endpoint = cloud ? SILICON : LOCAL_SEARCH;
      for (const [kind, name] of [['embed', legacy ? 'bge-base-zh-v1.5' : 'BAAI/bge-m3'], ['rank', legacy ? 'mmarco-mMiniLMv2' : 'BAAI/bge-reranker-v2-m3']]) {
        const url = input(kind, 'url'); url.value = endpoint + (legacy ? '' : kind === 'embed' ? '/v1/embeddings' : '/v1/rerank'); edited({ target: url });
        input(kind, 'model').value = name; if (cloud) input(kind, 'key').placeholder = T.mwKeyHint;
        flip(kind, legacy || kind === 'embed'); find('[data-response="' + kind + '"]').textContent = '';
      }
      show(legacy ? 'own' : action); msg.textContent = ''; status();
    }
    function save() {
      try {
        const data = values();
        for (const kind of ['embed', 'rank']) if (data[kind].on && missingSecret(data[kind], kind)) return false;
        const stored = model.configure(data);
        for (const kind of ['embed', 'rank']) {
          const endpoint = model.editor()[kind], secret = input(kind, 'key'); input(kind, 'url').value = endpoint.url;
          secret.value = ''; delete secret.dataset.reset; secret.placeholder = endpoint.key ? (model.editor().remember ? '本机已记住' : '已填写 · 仅本页') : service(endpoint.url) === SILICON ? T.mwKeyHint : '本地服务可留空';
        }
        flip('remember', model.editor().remember);
        msg.textContent = !stored ? '本页已生效，浏览器保存失败' : data.remember ? '本机已记住' : data.embed.key || data.rank.key ? '设置已保存，密钥仅本页有效' : '已保存';
        dirty = false; status(); refresh(); return stored;
      } catch { msg.textContent = '请核对 HTTPS 地址和模型名。本机可用 HTTP。'; return false; }
    }
    async function runIndex() {
      if (model.state().manual) { model.cancel('build'); return; }
      try {
        const job = model.build(pool(), (n, total) => { count.textContent = '已整理 ' + n + ' / ' + total; });
        status();
        const size = await job;
        msg.textContent = size == null ? '已停止' : '索引已更新';
      } catch (error) { msg.textContent = error.message === 'cancel' ? '已停止' : '已保留完成的部分，请检查连接。'; }
      finally { refreshIndex?.(); if (!runtimeDisposed) refresh(); }
    }
    async function tryIt(b, kind) {
      const reply = find('[data-response="' + kind + '"]'), join = b.hasAttribute('data-join'), attempt = values();
      if (join) flip('embed', true);
      if (missingSecret(attempt[kind], kind)) return;
      const same = () => host?.shadowRoot === dialog.getRootNode() && ['url', 'model', 'key'].every(k => attempt[kind][k] === values()[kind][k]);
      b.disabled = true; reply.textContent = T.mwTesting; reply.removeAttribute('data-bad');
      try {
        const n = await model.test(attempt, kind);
        if (!same()) return;
        reply.textContent = kind === 'embed' ? '已连接 · ' + n + ' 维' : '已连接 · 返回 ' + n + ' 条';
        if (join && save()) { joined(true); find('[data-model="done"]').focus({ preventScroll: true }); if (pool().length && !model.state().manual) runIndex(); }
       } catch (err) { if (same()) { reply.dataset.bad = ''; reply.textContent =
        /^http-\d{3}$/.test(err.message) ? '服务返回 HTTP ' + err.message.slice(5) + '，请检查接口和权限。' :
        kind === 'embed' && /^(count|vector|index|norm|dimension)$/.test(err.message) ? '接口没有返回可用向量，请选支持 embeddings 的模型。' :
        kind === 'rank' ? hintOf('vectorError') : kind_ === 'bge' ? T.mwFailLocal : kind_ === 'cloud' ? T.mwFailCloud : T.mwFailOwn; } }
      finally { b.disabled = false; }
    }
    find('.mw-more').addEventListener('toggle', foot);
    dialog.addEventListener('input', edited);
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dialog.addEventListener('click', e => {
      if (e.target === dialog) return close();
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.agent === 'copy') return copyModelPrompt(b);
      const k = b.dataset.modelToggle, action = b.dataset.model;
      if (k) { flip(k, !checked(k)); edited(); return; }
      if (b.dataset.test) return tryIt(b, b.dataset.test);
      if (action === 'edit') { joined(false); show('own'); status(); return; }
      if (action === 'done' && dirty && !save()) return;
      if (action === 'close' || action === 'done') return close();
      if (['local', 'bge', 'cloud'].includes(action)) return pick(action);
      if (action === 'own') { show('own'); flip('embed', true); input('embed', 'url').focus(); status(); return; }
      if (action === 'clear') { model.configure({}); model.clear(); refresh(); close(); return; }
      if (action === 'save') return void save();
      if (action === 'index') return void runIndex();
    });
    const from = service(start.embed.url); show(!start.embed.url ? '' : from === LOCAL_SEARCH ? 'bge' : from === SILICON ? 'cloud' : 'own');
    refreshIndex = status; status(); joined(start.embed.on); heminiForm.sheet(dialog);
    heminiVectorOffer.mark(); watchHeminiScroll(dialog); find('h2').focus({ preventScroll: true });
  }
  return { open, close };
}
