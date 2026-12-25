// 找出成品脚本里“用到了、却哪儿都没定义”的名字。改写时漏掉一个函数，平时看不出来，走到那一步才报错。
// 用法：node --expose-internals tests/undefined-names.cjs 脚本文件（用 Node 自带的语法解析器，不需要安装别的东西）
const fs = require('node:fs'), acorn = require('internal/deps/acorn/acorn/dist/acorn');
const src = fs.readFileSync(process.argv[2], 'utf8'), ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
const FN = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/, missing = new Map();
const kids = n => Object.entries(n).filter(([k]) => k !== 'loc').flatMap(([, v]) => Array.isArray(v) ? v : [v]).filter(v => v && typeof v.type === 'string');
const names = p => !p ? [] : p.type === 'Identifier' ? [p.name] : p.type === 'ObjectPattern' ? p.properties.flatMap(x => names(x.type === 'RestElement' ? x.argument : x.value)) : p.type === 'ArrayPattern' ? p.elements.flatMap(names) : p.type === 'AssignmentPattern' ? names(p.left) : p.type === 'RestElement' ? names(p.argument) : [];
// var 和函数声明归整个函数；let、const、class 归所在的花括号
const vars = (n, out, top) => { if (!top && FN.test(n.type)) return; if (n.type === 'VariableDeclaration' && n.kind === 'var') for (const d of n.declarations) names(d.id).forEach(x => out.add(x)); for (const k of kids(n)) { if (k.type === 'FunctionDeclaration') out.add(k.id.name); vars(k, out); } };
const lets = (list, out) => { for (const s of list || []) { if (s.type === 'VariableDeclaration') for (const d of s.declarations) names(d.id).forEach(x => out.add(x)); if (/^(Class|Function)Declaration$/.test(s.type)) out.add(s.id.name); } return out; };
const use = (id, scope) => { for (let s = scope; s; s = s.up) if (s.set.has(id.name)) return; if (id.name in globalThis || id.name === 'arguments') return; (missing.get(id.name) || missing.set(id.name, []).get(id.name)).push(id.loc.start.line); };
const pattern = (p, scope) => { if (!p) return; if (p.type === 'ObjectPattern') for (const x of p.properties) { if (x.computed) walk(x.key, scope); pattern(x.type === 'RestElement' ? x.argument : x.value, scope); } else if (p.type === 'ArrayPattern') p.elements.forEach(x => pattern(x, scope)); else if (p.type === 'AssignmentPattern') { pattern(p.left, scope); walk(p.right, scope); } else if (p.type === 'RestElement') pattern(p.argument, scope); else walk(p, scope); };
function walk(n, scope) {
  if (!n) return;
  if (n.type === 'Identifier') return use(n, scope);
  if (FN.test(n.type)) { const set = new Set([...n.params.flatMap(names), ...(n.type === 'FunctionExpression' && n.id ? [n.id.name] : [])]); vars(n.body, set, true); const s = { set, up: scope }; n.params.forEach(p => pattern(p, s)); return n.body.type === 'BlockStatement' ? n.body.body.forEach((lets(n.body.body, set), x => walk(x, s))) : walk(n.body, s); }
  if (n.type === 'BlockStatement' || n.type === 'StaticBlock') { const s = { set: lets(n.body, new Set()), up: scope }; return n.body.forEach(x => walk(x, s)); }
  if (n.type === 'SwitchStatement') { walk(n.discriminant, scope); const s = { set: lets(n.cases.flatMap(c => c.consequent), new Set()), up: scope }; return n.cases.forEach(c => { walk(c.test, s); c.consequent.forEach(x => walk(x, s)); }); }
  if (/^For/.test(n.type)) { const head = n.init || n.left, s = { set: lets([head].filter(x => x?.type === 'VariableDeclaration'), new Set()), up: scope }; return kids(n).forEach(x => x === n.left && x.type !== 'VariableDeclaration' ? pattern(x, s) : walk(x, s)); }
  if (n.type === 'CatchClause') { const s = { set: new Set(names(n.param)), up: scope }; pattern(n.param, s); return walk(n.body, s); }
  if (n.type === 'VariableDeclarator') { pattern(n.id, scope); return walk(n.init, scope); }
  if (n.type === 'AssignmentExpression') { pattern(n.left, scope); return walk(n.right, scope); }
  if (n.type === 'MemberExpression') { walk(n.object, scope); if (n.computed) walk(n.property, scope); return; }
  if (n.type === 'Property' || n.type === 'PropertyDefinition' || n.type === 'MethodDefinition') { if (n.computed) walk(n.key, scope); return walk(n.value, scope); }
  if (/^(LabeledStatement|BreakStatement|ContinueStatement)$/.test(n.type)) return walk(n.body, scope);
  if (/^Class/.test(n.type) && n.type !== 'ClassBody') { const s = { set: new Set(n.id ? [n.id.name] : []), up: scope }; walk(n.superClass, s); return walk(n.body, s); }
  if (n.type === 'UnaryExpression' && n.operator === 'typeof' && n.argument.type === 'Identifier') return;
  kids(n).forEach(x => walk(x, scope));
}
const top = new Set(); vars(ast, top, true); lets(ast.body, top); ast.body.forEach(x => walk(x, { set: top, up: null }));
const lines = src.split('\n'); console.log(JSON.stringify([...missing].map(([name, at]) => ({ name, times: at.length, line: at[0], code: lines[at[0] - 1].trim().slice(0, 140) }))));
