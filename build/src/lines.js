// 同一连接只换模型。地址、代理或密钥需要变动时，交给酒馆的「API 连接」核对。
const heminiLines = (() => {
  // 仅对酒馆原生 OpenRouter 接口有效。pinProvider 只接收待发副本，不碰连接设置。
  function pinProvider(payload) {
    const names = payload?.provider;
    if (payload?.chat_completion_source !== 'openrouter' || !Array.isArray(names) || names.length !== 1 ||
        typeof names[0] !== 'string' || !names[0].trim()) return payload;
    return { ...payload, allow_fallbacks: false, use_fallback: false };
  }
  const T = CARE_TEXT.line, { st, box, keep, text, say } = heminiCare;
  const cm = () => st()?.extensionSettings?.connectionManager;
  const list = () => {
    const c = cm();
    if (!D.getElementById('connection_profiles') || !Array.isArray(c?.profiles) || st().extensionSettings.disabledExtensions?.includes('connection-manager')) return [];
    return c.profiles.filter(p => p?.id && p.name && p.mode !== 'tc' && (!p.kind || /^(?:default|normal|chat)$/i.test(p.kind)));
  };
  let busy = false, manual = '', revision = 0;
  for (const event of ['CONNECTION_PROFILE_LOADED', 'SECRET_ROTATED', 'SECRET_WRITTEN', 'SECRET_DELETED', 'SECRET_EDITED']) {
    heminiCare.listen(event, () => { manual = ''; revision++; });
  }
  const field = (p, key) => p.exclude?.includes?.(key) ? undefined : p[key];
  const sourceOf = api => api === 'google' ? 'makersuite' : api === 'oai' ? 'openai' : api;
  const modelName = source => source === 'makersuite' ? 'google' : source;
  function sameEndpoint(p, c) {
    const o = c?.chatCompletionSettings, source = o?.chat_completion_source;
    if (c?.mainApi !== 'openai' || !source || (field(p, 'api') && sourceOf(field(p, 'api')) !== source)) return false;
    if (source !== 'custom') return true;
    const url = field(p, 'api-url'), post = field(p, 'prompt-post-processing');
    return !!o.custom_url && (!url || url === o.custom_url) && (!post || post === (o.custom_prompt_post_processing || 'none'));
  }
  function current(l) {
    const c = st(), o = c?.chatCompletionSettings;
    const matches = p => p && sameEndpoint(p, c) && (!field(p, 'model') || p.model === o[modelName(o.chat_completion_source) + '_model']);
    if (manual && matches(l.find(p => p.id === manual))) return manual;
    manual = '';
    return l.find(p => p.id === cm()?.selectedProfile && matches(p))?.id || '';
  }
  function status() {
    const l = list(), on = current(l);
    if (l.length < 2 && (!l.length || on)) return null;
    const p = l.find(p => p.id === on);
    return { on, name: manual ? p.model + '（仅模型）' : p?.name || T.head };
  }
  function review(message) {
    if (runtimeDisposed) return;
    if (typeof activeTeardown === 'function') activeTeardown(false);
    heminiCare.linkPage();
    say(message || '请在「API 连接」中核对地址、代理和密钥，再手动连接。');
  }
  // ST 的 /api、/proxy 以及加载整套连接都可能立即联网。只用空参数读取现值，
  // /secret-id 只返回当前选择的编号。绝不对连接下拉框触发 change。
  async function sameConnection(p, c) {
    if (!sameEndpoint(p, c)) return false;
    for (const key of ['api-url', 'proxy', 'secret-id']) {
      const wanted = field(p, key);
      if (!wanted || (key === 'api-url' && c.chatCompletionSettings.chat_completion_source === 'custom')) continue;
      const cmd = c.SlashCommandParser?.commands?.[key];
      if (!cmd?.callback || await cmd.callback({ quiet: 'true', connect: 'false' }, '') !== wanted) return false;
    }
    return true;
  }
  // ST 的 /model 会模糊匹配，直接使用当前渠道的原生控件，只接受准确的模型 ID。
  function changeModel(o, model) {
    const name = modelName(o.chat_completion_source), key = name + '_model', custom = name === 'custom';
    const input = D.getElementById(custom ? 'custom_model_id' : 'model_' + name + '_select');
    if (!input || input.disabled || input.readOnly || input.value !== o[key]) return false;
    if (!custom && !Array.from(input.options || []).some(x => x.value === model && !x.disabled && !x.parentElement?.disabled)) return false;
    if (input.value === model) return true;
    const before = input.value;
    input.value = model;
    try {
      if (input.value === model) input.dispatchEvent(new W.Event(custom ? 'input' : 'change', { bubbles: true }));
      return o[key] === model && input.value === model;
    } finally {
      if (o[key] === before) input.value = before;
    }
  }
  async function use(id) {
    if (busy || runtimeDisposed) return;
    if (heminiCare.writing()) return say(CARE_TEXT.leave.generating);
    const l = list(), p = l.find(x => x.id === id);
    if (!p) return say(T.gone);
    const c = st(), o = c.chatCompletionSettings, source = o?.chat_completion_source;
    const started = revision, was = current(l), selected = cm()?.selectedProfile, model = field(p, 'model');
    busy = true;
    try {
      if (typeof model !== 'string' || !model.trim() || !await sameConnection(p, c)) return review();
      if (runtimeDisposed) return;
      if (heminiCare.writing()) return say(CARE_TEXT.leave.generating);
      const live = st();
      if (started !== revision || live?.chatCompletionSettings !== o || source !== o.chat_completion_source || cm()?.selectedProfile !== selected ||
          !list().includes(p) || !sameEndpoint(p, live) || field(p, 'model') !== model) return review();
      if (!changeModel(o, model)) return review('酒馆未能选中这个模型，请在「API 连接」中核对模型名称。');
      manual = id === selected ? '' : id;
      if (was && was !== id) { box().lineBack = was; keep(); }
      const msg = '已选择模型「' + model + '」，沿用当前连接。';
      if (typeof activePanelToast === 'function') activePanelToast(msg);
      else quickBar.flash(msg);
    } catch { review(); }
    finally { busy = false; if (!runtimeDisposed) quickBar.sync(); }
  }
  function menu(btn, after) {
    if (heminiPick.open) return heminiPick.shut();
    const l = list(), on = current(l), back = l.find(p => p.id === box().lineBack && p.id !== on);
    if (!l.length) return review('请在酒馆的「API 连接」中保存连接配置。');
    const items = [{ head: '同一连接只换模型，其他连接请手动核对' }];
    if (back) items.push({ v: back.id, t: text(T.back, { name: back.name }) });
    for (const p of l) items.push({ v: p.id, t: p.model && p.model !== p.name ? p.name + '　' + p.model : p.name });
    items.push({ v: null, t: '打开酒馆的 API 连接' });
    heminiPick.show(btn, items, on, async v => {
      if (v === null) return review();
      await use(v);
      if (!runtimeDisposed) after?.();
    }, heminiPick.tint());
  }
  return { status, menu, use, list, pinProvider, get busy() { return busy; } };
})();
