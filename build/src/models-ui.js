// 只有用户主动点击时打开外部页面。说明和助理提示词无需读取编辑器、地址或任何聊天内容。
function modelResources(compact = false) {
  const tourCopy = GUIDE_TEXT;
  const link = (label, url) => '<a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="' +
    url + '">' + esc(label) + ' <span aria-hidden="true">↗</span></a>';
  const steps = (key,title,items) => '<details class="agent-preview model-manual" data-manual="'+key+'"><summary>' +
    esc(title) + '</summary><ol>' + items.map(x=>'<li>'+esc(x)+'</li>').join('') + '</ol></details>';
  const instructions = compact ? '' :
    steps('local',tourCopy.localManual,[tourCopy.localOne,tourCopy.localTwo,tourCopy.localThree]) +
    steps('cloud',tourCopy.cloudManual,[tourCopy.cloudOne,tourCopy.cloudTwo,tourCopy.cloudThree]);
  return '<div class="model-help">' + instructions + '<div class="model-sources">' +
    '<div><b>' + esc(tourCopy.download) + '</b>' + link(tourCopy.linkEmb,'https://huggingface.co/BAAI/bge-m3') +
    link(tourCopy.linkRank,'https://huggingface.co/BAAI/bge-reranker-v2-m3') + '</div>' +
    '<div><b>' + esc(tourCopy.cloud) + '</b>' + link(tourCopy.platform,'https://www.siliconflow.cn/models/BAAI%2Fbge-m3') +
    link(tourCopy.getKey,'https://cloud.siliconflow.cn/account/ak') + '</div></div>' +
    '<p class="p-note">' + esc(tourCopy.manual) + '</p>' +
    '<div class="agent-tools"><button type="button" class="quiet" data-agent="copy">' + esc(tourCopy.agent) +
    '</button><span data-agent-msg role="status"></span></div><details class="agent-preview"><summary>' + esc(tourCopy.viewAgent) +
    '</summary><textarea readonly spellcheck="false" rows="6" aria-label="' + esc(tourCopy.agent) + '">' +
    esc(tourCopy.agentPrompt) + '</textarea></details></div>';
}
async function copyModelPrompt(b) {
  const area = b.closest('.model-help'), label = area.querySelector('[data-agent-msg]');
  try {
    await W.navigator.clipboard.writeText(GUIDE_TEXT.agentPrompt);
    label.textContent = GUIDE_TEXT.copied;
  } catch {
    if (!area.isConnected) return;
    const text = area.querySelector('textarea');
    text.closest('details').open = true;
    text.focus(); text.select(); text.setSelectionRange(0,text.value.length);
    label.textContent = GUIDE_TEXT.select;
  }
}
// 检索连接单独建草稿。只在点保存时替换运行中的连接，密钥不进入 HTML 或诊断快照。
function createModelUI(model, refresh) {
  let host, root, release, restore, indexing = false;
  function close() {
    if (!host) return;
    if (indexing) model.cancel('build');
    model.cancel('test');
    const d = root.querySelector('dialog');
    if (d?.open) d.close();
    host.remove(); release?.(); restore?.();
    host = root = release = restore = null;
    indexing = false;
  }
  function open() {
    if (runtimeDisposed || host) return;
    restore = sheetReturnFocus();
    host = D.createElement('div'); host.id = 'hemini-models-host';
    release = sheetTheme(host);
    root = host.attachShadow({mode:'open'});
    const style = D.createElement('style');
    style.textContent = WINDOW_CSS;
    const dialog = D.createElement('dialog');
    dialog.className = 'hm-sheet lab-models';
    dialog.setAttribute('aria-labelledby','models-title');
    const start = model.editor();
    const tourCopy = GUIDE_TEXT;
    const preset = (id,label) => '<button type="button" class="quiet" data-model="' + id +
      '" aria-pressed="false">' + esc(label) + '</button>';
    const checkbox = (key, checked, text) => '<button type="button" class="sw-btn' + (checked ? ' active' : '') +
      '" role="switch" aria-label="' + esc(text) + '" data-model-toggle="' + key + '" aria-checked="' + checked +
      '"><span class="sw-knob" aria-hidden="true"></span></button>';
    const card = (kind, api, route) => {
      const current = start[kind];
      const field = (key, title, value, hint, type = 'text') =>
        '<label class="lab-input"><span>' + title + '</span><input type="' + type + '" autocomplete="off" spellcheck="false" autocapitalize="none" data-connection="' +
          kind + '-' + key + '" value="' + esc(value) + '" placeholder="' + esc(hint) + '"></label>';
      return '<section class="lab-connection"><div class="set-row"><div class="set-copy"><span class="set-title"><b>' +
        esc(titleOf(kind)) + '</b></span><small>' + esc(hintOf(kind)) + '</small></div>' +
        checkbox(kind, current.on, titleOf(kind)) + '</div>' +
        '<div class="lab-inputs">' + field('url', api + ' 兼容地址', current.url, 'https://…' + route, 'url') +
        field('model', '模型名', current.model, '填写服务提供的名称') +
        field('key', '密钥', '', current.key ? '已填写 · 仅本页' : '本地服务可留空', 'password') + '</div>' +
        '<div class="lab-connection-tail"><span role="status" data-response="' + kind + '"></span>' +
          '<button type="button" class="quiet" data-test="' + kind + '">测试连接</button></div></section>';
    };
    dialog.innerHTML = '<div class="dialogue"><header><div class="hd-title"><h2 tabindex="-1" id="models-title">检索模型</h2></div>' +
      '<button type="button" class="close-btn" data-model="close" aria-label="关闭">×</button></header><main class="detail">' +
      '<p class="p-note">' + esc(tourCopy.explain) + '</p>' +
      '<div class="model-choices" role="group" aria-label="' + esc(tourCopy.way) + '">' + preset('bge',tourCopy.local) +
      preset('cloud',tourCopy.cloud) + preset('local',tourCopy.light) + '</div><p class="p-note" data-model-tip>' + esc(hintOf('directOnly')) + '</p>' +
      '<p class="lab-notice">' + esc(hintOf('privacy')) + '</p>' + modelResources() +
      '<p class="p-note">' + esc(tourCopy.secretTip) + '</p>' +
      card('embed','OpenAI','/v1/embeddings') + card('rank','Cohere','/v2/rerank') +
      '<p class="p-note" data-rank-help hidden>' + esc(tourCopy.helpStep) + '</p>' +
      '<div class="set-row"><div class="set-copy"><span class="set-title"><b>' + esc(titleOf('publicCards')) +
        '</b></span><small>' + esc(hintOf('publicCards')) + '</small></div>' +
        checkbox('cards',start.cards,titleOf('publicCards')) + '</div>' +
      '<div class="set-row stack-sm"><div class="set-copy"><span class="set-title"><b>' + esc(titleOf('index')) +
      '</b></span><small>' + esc(hintOf('index')) + '</small>' +
      '<small id="mem-count"></small></div><button class="plain" data-model="index" type="button">建立索引</button></div>' +
      '<p class="p-note">' + esc(hintOf('enabledHere')) + '</p></main>' +
      '<footer class="modal-foot"><span id="models-msg" role="status"></span><div class="foot-acts">' +
        '<button class="quiet" type="button" data-model="clear">断开并清空</button>' +
        '<button class="primary" data-model="save" type="button">保存连接</button></div></footer></div>';
    root.append(style, dialog); D.body.appendChild(host);
    const find = selector => dialog.querySelector(selector);
    const field = (kind, key) => find('[data-connection="' + kind + '-' + key + '"]');
    const checked = key => find('[data-model-toggle="' + key + '"]').getAttribute('aria-checked') === 'true';
    const index = find('[data-model="index"]'), msg = find('#models-msg'), count = find('#mem-count');
    // 窗口打开后换聊天时由协议层关闭，不能把下一张卡的档案送进上次任务。
    const pool = () => summaryEngine.getMemoryPlan(adapter.getST())?.pool || [];
    const silicon = 'https://api.siliconflow.cn';
    function service(url) {
      try { return new URL(url).origin; } catch { return ''; }
    }
    function missingSecret(data, kind) {
      if (data.key.trim() || service(data.url) !== silicon) return false;
      const key = field(kind,'key');
      msg.textContent = tourCopy.wrongKey;
      find('[data-response="' + kind + '"]').textContent = tourCopy.wrongKey;
      key.focus();
      return true;
    }
    let dirty = false;
    function status() {
      const n = pool().length, state = model.state();
      const enabled = ['embed','rank'].filter(checked);
      const origins = enabled.map(kind => service(field(kind,'url').value));
      const local = origins.length && origins.every(x => x === 'http://127.0.0.1:17331');
      const cloud = origins.length && origins.every(x => x === silicon);
      find('.lab-notice').textContent = cloud ? tourCopy.cloudNote : hintOf(local ? 'localPrivate' : 'privacy');
      find('[data-rank-help]').hidden = !local || enabled.length !== 2;
      index.disabled = !indexing && (!state.embed || !n || dirty);
      index.textContent = indexing ? '停止' : '建立索引';
      count.textContent = indexing ? '正在建立索引…' : dirty ? '保存连接后可建立索引。' :
        !state.embed ? '启用向量召回并保存连接后可用。' : !n ? '暂无需要检索的旧卷。' :
          '可检索 ' + n + ' 卷，已缓存 ' + state.size + ' 条向量。';
    }
    function values() {
      const entry = kind => {
        const current = model.editor()[kind], url = field(kind,'url').value.trim();
        const secret = field(kind,'key').value;
        return { on: checked(kind), url, model: field(kind,'model').value.trim(),
          key: secret || (url === current.url && !field(kind,'key').dataset.reset ? current.key : '') };
      };
      return { embed: entry('embed'), rank: entry('rank'), cards: checked('cards') };
    }
    function edited(e) {
      dirty = true;
      const key = e?.target?.dataset?.connection;
      if (key) find('[data-response="' + key.split('-')[0] + '"]').textContent = '';
      if (key?.endsWith('-key')) e.target.dataset.reset = '1';
      if (key?.endsWith('-url')) {
        const input = field(key.split('-')[0], 'key');
        input.value = ''; input.placeholder = '本地服务可留空'; input.dataset.reset = '1';
      }
      if (key && !key.endsWith('-key')) {
        for (const option of dialog.querySelectorAll('.model-choices button')) option.setAttribute('aria-pressed','false');
        find('[data-model-tip]').textContent = hintOf('directOnly');
      }
      msg.textContent = '有修改待保存'; status();
    }
    dialog.addEventListener('input', edited);
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dialog.addEventListener('click', async e => {
      if (e.target === dialog) return close();
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.agent === 'copy') return copyModelPrompt(b);
      const k = b.dataset.modelToggle, action = b.dataset.model, test = b.dataset.test;
      if (k) {
        const on = !checked(k); b.setAttribute('aria-checked', String(on)); b.classList.toggle('active',on);
        edited(); return;
      }
      if (test) {
        const reply = find('[data-response="' + test + '"]');
        const attempt = values();
        if (missingSecret(attempt[test],test)) return;
        const same = () => ['url','model','key'].every(k => attempt[test][k] === values()[test][k]);
        b.disabled = true; reply.textContent = '测试中…';
        try {
          const n = await model.test(attempt, test);
          if (same()) reply.textContent = test === 'embed' ? '已连接 · ' + n + ' 维' : '已连接 · 返回 ' + n + ' 条';
        } catch { if (same()) reply.textContent = hintOf('vectorError'); }
        finally { b.disabled = false; }
        return;
      }
      if (action === 'close') return close();
      if (['local','bge','cloud'].includes(action)) {
        model.cancel('test');
        const legacy = action === 'local', cloud = action === 'cloud';
        const endpoint = cloud ? silicon : 'http://127.0.0.1:17331';
        for (const [kind,name] of [['embed',legacy?'bge-base-zh-v1.5':'BAAI/bge-m3'],
          ['rank',legacy?'mmarco-mMiniLMv2':'BAAI/bge-reranker-v2-m3']]) {
          const url = field(kind,'url');
          url.value = endpoint + (legacy ? '' : kind === 'embed' ? '/v1/embeddings' : '/v1/rerank');
          edited({target:url});
          field(kind,'model').value = name;
          if (cloud) field(kind,'key').placeholder = 'API Key';
          const toggle = find('[data-model-toggle="' + kind + '"]');
          const enabled = legacy || kind === 'embed';
          toggle.setAttribute('aria-checked',String(enabled));
          toggle.classList.toggle('active',enabled);
          find('[data-response="' + kind + '"]').textContent = '';
        }
        b.setAttribute('aria-pressed','true');
        find('[data-model-tip]').textContent = cloud ? hintOf('directOnly') : legacy ? tourCopy.lightNote : tourCopy.localNote;
        msg.textContent = cloud ? tourCopy.cloudReady : tourCopy.localReady;
        status();
        return;
      }
      if (action === 'clear') {
        model.configure({}); model.clear();
        refresh(); close(); return;
      }
      if (action === 'save') {
        try {
          const data = values();
          for (const kind of ['embed','rank']) {
            if (!data[kind].on) data[kind].key = '';
            else if (missingSecret(data[kind],kind)) return;
          }
          const stored = model.configure(data);
          for (const kind of ['embed','rank']) {
            const endpoint = model.editor()[kind], secret = field(kind,'key');
            field(kind,'url').value = endpoint.url;
            secret.value = ''; delete secret.dataset.reset;
            secret.placeholder = endpoint.key ? '已填写 · 仅本页' : service(endpoint.url) === silicon ? 'API Key' : '本地服务可留空';
          }
          msg.textContent = stored ? '已保存' : '本页已生效'; dirty = false;
          status(); refresh();
        } catch { msg.textContent = '请核对 HTTPS 地址和模型名。本机可用 HTTP。'; }
        return;
      }
      if (action === 'index') {
        if (indexing) { model.cancel('build'); return; }
        indexing = true; status();
        try {
          const size = await model.build(pool(), (n, total) => { count.textContent = '已整理 ' + n + ' / ' + total; });
          msg.textContent = size == null ? '已停止' : '索引已更新';
        } catch (error) { msg.textContent = error.message === 'cancel' ? '已停止' : '已保留完成的部分，请检查连接。'; }
        finally { if (host?.shadowRoot === dialog.getRootNode()) { indexing = false; status(); refresh(); } }
      }
    });
    status(); dialog.showModal(); watchHeminiScroll(dialog); find('h2').focus({preventScroll:true});
  }
  return { open, close };
}
