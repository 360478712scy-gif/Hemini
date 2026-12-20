// 构建与运行时共用。短指纹只用于比较和诊断，不作为权限凭据。
function heminiStamp(value) {
  const s = typeof value === 'string' ? value : '';
  let a = 2166136261, b = 5381;
  for (let i = 0; i < s.length; ++i) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return [s.length, a >>> 0, b >>> 0].join('.');
}
