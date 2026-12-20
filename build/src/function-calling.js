// 旧版升级器会保留旧的 function_calling。只在本次旧版升级回执或用户主动点选时执行。
const heminiCalling = (() => {
  let saving = false;
  const owns = preset => preset?.extensions?.tavern_helper?.scripts?.some(s =>
    s?.id === PANEL_SCRIPT_ID && s.enabled !== false &&
    typeof s.content === 'string' && s.content.includes("const PRESET_VER = '" + PRESET_VER + "';"));

  async function enable(from = '') {
    if (saving || runtimeDisposed) return false;
    saving = true;
    try {
      const ctx = adapter.getST(), current = ctx?.chatCompletionSettings;
      const pm = ctx?.getPresetManager?.('openai');
      const name = pm?.getSelectedPresetName?.();
      const stored = name && pm.getCompletionPresetByName?.(name);
      if (ctx?.mainApi !== 'openai' || !name || current?.preset_settings_openai !== name ||
          !owns(stored) || !owns(current) || typeof pm.savePreset !== 'function') return false;
      const before = current.function_calling;
      if (from) {
        // 正式 1.1.0 新装已默认开启。只修复从 1.0.x 原地升级留下的旧默认值。
        if (PRESET_VER !== '1.1.1' || !(/^1\.0\.\d+$/.test(from) ||
            (from === '1.1.0' && /^Hemini-1\.0\.\d+$/.test(name)))) return false;
        const cfg = externalProtocol?.getConfig();
        if (cfg?.mode !== 'full' || !cfg.toolBody || stored.function_calling !== false) return false;
      }
      if (stored.function_calling !== true) {
        // 只改已存预设的一项，不把当前在用的临时采样参数一起覆盖进去。
        await pm.savePreset(name, { ...stored, function_calling: true }, { skipUpdate: true });
        stored.function_calling = true;
      }
      if (runtimeDisposed || pm.getSelectedPresetName() !== name ||
          adapter.getST()?.chatCompletionSettings !== current || current.preset_settings_openai !== name ||
          current.function_calling !== before) return false;
      if (before !== true) {
        current.function_calling = true;
        const box = D.getElementById('openai_function_calling');
        if (box) {
          box.checked = true;
          box.dispatchEvent(new W.Event('input', { bubbles: true }));
        }
        if (typeof ctx.saveSettingsDebounced === 'function') ctx.saveSettingsDebounced();
        else await ctx.saveSettings?.();
      }
      return true;
    } catch { return false; }
    finally { saving = false; if (!runtimeDisposed) notifyPanelRefresh(); }
  }
  return { enable };
})();
