// 三个面板共用。只在下面还有内容时显示边缘提示，滚到底就让出最后一行。
function watchHeminiScroll(dialog, target = '.detail') {
  if (!W.requestAnimationFrame || !W.ResizeObserver || !W.MutationObserver) return;
  const body = dialog.querySelector(target);
  if (!body) return;
  let frame = 0;
  function schedule() {
    if (!frame) frame = W.requestAnimationFrame(() => {
      frame = 0;
      body.toggleAttribute('data-more', body.scrollHeight - body.clientHeight - body.scrollTop > 2);
    });
  }
  const resize = new W.ResizeObserver(schedule);
  const edits = new W.MutationObserver(schedule);
  resize.observe(body);
  edits.observe(body, { childList: true, subtree: true });
  body.addEventListener('scroll', schedule, { passive: true });
  body.addEventListener('toggle', schedule, true);
  function stop() {
    dialog.removeEventListener('close', stop);
    resize.disconnect(); edits.disconnect();
    body.removeEventListener('scroll', schedule);
    body.removeEventListener('toggle', schedule, true);
    if (frame) W.cancelAnimationFrame(frame);
  }
  dialog.addEventListener('close', stop, { once: true });
  schedule();
  return stop;
}
