// 这是给玩家的一次邀请，标记跟随账号，不跟随预设版本、模型开关或当前角色卡。
const heminiVectorOffer = (() => {
  const key = 'hemini-vector-offer';
  let finished = false, watch = 0, calm = 0;
  const storage = () => adapter.getST()?.accountStorage || W.localStorage;
  const stop = () => { if (watch) W.clearInterval(watch); watch = 0; };
  function mark() {
    stop();
    if (finished) return;
    finished = true;
    try { storage().setItem(key, '1'); } catch { try { W.localStorage.setItem(key, '1'); } catch { } }
  }
  function seen() {
    try { if (storage().getItem(key) === '1') return true; } catch { }
    try { return W.localStorage.getItem(key) === '1'; } catch { return false; }
  }
  // 先让升级、主题和教程走完。玩家在引导里看过向量步骤，或自己先打开配置，就不用再问。
  async function check() {
    if (runtimeDisposed || finished || seen()) return stop();
    const api = externalProtocol, state = api?.retrievalState?.();
    if (!state) return;
    if (state.embed || state.configured || D.getElementById('hemini-models-host')) return mark();
    if (guide.busy() || heminiCoachBusy() || heminiBarGuide.live || D.getElementById('hemini-coach-host')) {
      calm = 0; return;
    }
    if (++calm < 3) return;
    stop();
    const answer = await heminiAsk({
      title: '推荐开启向量化召回',
      lead: '对话变长后，换种说法也能找到以前聊过的事。你可以在电脑上部署向量模型，也可以连接在线服务。',
      note: '稍后可在「剧情档案 → 归档设置」开启。',
      yes: '去配置', no: '暂不开启', onShown: mark
    });
    if (answer?.yes && !runtimeDisposed && externalProtocol === api) api.action('models');
  }
  watch = W.setInterval(() => { check().catch(stop); }, 850);
  cleanupFns.push(stop);
  return { mark };
})();
