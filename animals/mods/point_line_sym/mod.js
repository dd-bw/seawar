/* ===== 点线对称 — 数学工具(模组) =====
 * 不当成游戏, 是精确计算工具:
 * - 右侧直角坐标系: 滚轮缩放(以光标为中心)、拖拽平移
 * - 左侧输入点/线坐标: 支持精确数字(小数自动转分数)、√k 无理数、
 *   单字母未知数; 输入框右侧"提交"按钮添加
 * - 选中点/线(点击选中): 按 对称 按钮或按住 Shift 再点另一个
 *   点/线作为对称中心/轴 → 添加对称后的新点/线, 然后取消所有选中
 * - 选中线时下方显示各种线形式(默认 Ax+By+C=0; 不可用的形式
 *   显示灰色形式本身, 不带入数值)
 * - 一切分数显示为分数(竖式), 无理数带着根号表示, 精确计算无误差
 * - 选点1 点"连线" 再点 点2 → 创建两点的连线; 交点模式依次点
 *   两线 → 创建交点(平行跳过)
 * 自注册: <script src="mods/point_line_sym/mod.js"> 仅启用装配时执行;
 * UI 带 data-mod-ui 标记, 卸载统一清理。 */
(function (g) {
'use strict';

/* ==================== 1. 精确数值层 ====================
 * 有理数 R: {n: BigInt, d: BigInt} (d>0, 已约分)
 * 数值 Num: {r: R, s: {k: R}, v: {名: R}}
 *   r  = 有理部分
 *   s  = 根号项: 系数 × √k (k 为无平方因子正整数, 已规范化)
 *   v  = 字母项: 系数 × 名 (名: 'a' / 'a^2' / 'ab' — 乘积按字母序)
 * 加法/乘法完全精确(BigInt); 除法只允许"有理数分母",
 * 否则返回 null(该形式按不可用处理)。
 */
function gcd(a, b) {
    a = a < 0n ? -a : a; b = b < 0n ? -b : b;
    while (b) { const t = a % b; a = b; b = t; }
    return a;
}
function R(n, d) {   // 有理数构造(自动约分, 分母恒正)
    if (typeof n !== 'bigint') n = BigInt(n);
    if (typeof d !== 'bigint') d = BigInt(d);
    if (d === 0n) throw new Error('分母为零');
    if (d < 0n) { n = -n; d = -d; }
    const q = gcd(n, d);
    return { n: n / q, d: d / q };
}
const RZ = { n: 0n, d: 1n };
function rIsZero(x) { return x.n === 0n; }
function rEq(a, b) { return a.n === b.n && a.d === b.d; }
function rIsInt(x) { return x.d === 1n; }
function rSign(x) { return x.n < 0n ? -1 : (x.n > 0n ? 1 : 0); }
function rAdd(a, b) { return R(a.n * b.d + b.n * a.d, a.d * b.d); }
function rSub(a, b) { return R(a.n * b.d - b.n * a.d, a.d * b.d); }
function rMul(a, b) { return R(a.n * b.n, a.d * b.d); }
function rDiv(a, b) { return R(a.n * b.d, a.d * b.n); }
function rNeg(a) { return R(-a.n, a.d); }
/* 有理数 → 竖式分数 HTML / 纯文本 */
function rHTML(x) {
    if (x.d === 1n) return x.n.toString();
    let s = '';
    if (x.n < 0n) { s += '−'; x = R(-x.n, x.d); }
    return s + '<span class="pl-frac"><span>' + x.n.toString() +
        '</span><span>' + x.d.toString() + '</span></span>';
}
function rText(x) {
    if (x.d === 1n) return x.n.toString();
    return (x.n < 0n ? '-' : '') + (x.n < 0n ? -x.n : x.n) + '/' + x.d;
}

/* √k 规范化: 提出最大平方因子 → [整数因子, 无平方因子部分] */
function canonSqrt(k) {
    k = k | 0;
    if (k <= 0) throw new Error('开方数必须为正');
    let f = k, i = Math.floor(Math.sqrt(k));
    for (; i >= 2; i--) {
        if (k % (i * i) === 0) { f = k / (i * i); break; }
    }
    return [i, f];   // [i, f]: √k = i·√f
}
function numZero() { return { r: { n: 0n, d: 1n }, s: {}, v: {} }; }
function numIsZero(n) {
    return rIsZero(n.r) &&
        Object.keys(n.s).every(k => rIsZero(n.s[k])) &&
        Object.keys(n.v).every(k => rIsZero(n.v[k]));
}
function numConst(c) {
    if (c && c.__num) return c;
    if (typeof c === 'number')
        return { r: R(BigInt(Math.round(c)), 1n), s: {}, v: {} };
    if (typeof c === 'bigint') return { r: R(c, 1n), s: {}, v: {} };
    return { r: { n: 0n, d: 1n }, s: {}, v: {} };
}
function numEq(a, b) {
    if (!rEq(a.r, b.r)) return false;
    const ks = new Set([...Object.keys(a.s), ...Object.keys(b.s)]);
    for (const k of ks) {
        const x = a.s[k] || RZ, y = b.s[k] || RZ;
        if (!rEq(x, y)) return false;
    }
    const vs = new Set([...Object.keys(a.v), ...Object.keys(b.v)]);
    for (const k of vs) {
        const x = a.v[k] || RZ, y = b.v[k] || RZ;
        if (!rEq(x, y)) return false;
    }
    return true;
}
function numAdd(a, b) {
    const o = { r: rAdd(a.r, b.r), s: Object.assign({}, a.s), v: Object.assign({}, a.v) };
    for (const k of Object.keys(b.s)) o.s[k] = rAdd(o.s[k] || RZ, b.s[k]);
    for (const k of Object.keys(b.v)) o.v[k] = rAdd(o.v[k] || RZ, b.v[k]);
    return o;
}
function numSub(a, b) { return numAdd(a, numNeg(b)); }
function numNeg(a) {
    return { r: rNeg(a.r),
        s: Object.fromEntries(Object.keys(a.s).map(k => [k, rNeg(a.s[k])])),
        v: Object.fromEntries(Object.keys(a.v).map(k => [k, rNeg(a.v[k])])) };
}
function numMul(a, b) {
    const o = { r: R(0n, 1n), s: {}, v: {} };
    /* 有理 × 各项 */
    const rr = rMul(a.r, b.r);
    for (const k of Object.keys(b.s))
        o.s[k] = (o.s[k] || RZ);
    o.r = rr;
    for (const k of Object.keys(a.s)) {
        o.s[k] = rAdd(o.s[k] || RZ, rMul(a.s[k], b.r));
    }
    for (const k of Object.keys(b.s))
        o.s[k] = rAdd(o.s[k] || RZ, rMul(b.s[k], a.r));
    for (const k of Object.keys(a.v))
        o.v[k] = rAdd(o.v[k] || RZ, rMul(a.v[k], b.r));
    for (const k of Object.keys(b.v))
        o.v[k] = rAdd(o.v[k] || RZ, rMul(b.v[k], a.r));
    /* 根号 × 根号: 同 k → 并入有理; 异 k → √(k1k2) 规范化 */
    for (const k1 of Object.keys(a.s))
        for (const k2 of Object.keys(b.s)) {
            const kk = Number(k1) * Number(k2);
            const [cf, sf] = canonSqrt(kk);
            const c = rMul(rMul(a.s[k1], b.s[k2]), R(BigInt(cf), 1n));
            if (sf === 1) o.r = rAdd(o.r, c);
            else o.s[sf] = rAdd(o.s[sf] || RZ, c);
        }
    /* 根号 × 字母 */
    for (const k of Object.keys(a.s))
        for (const vn of Object.keys(b.v))
            o.s[k] = rAdd(o.s[k] || RZ, rMul(a.s[k], b.v[vn]));
    for (const k of Object.keys(b.s))
        for (const vn of Object.keys(a.v))
            o.s[k] = rAdd(o.s[k] || RZ, rMul(b.s[k], a.v[vn]));
    /* 字母 × 字母: 同名 → 平方, 异名 → 按字母序乘积名 */
    for (const n1 of Object.keys(a.v))
        for (const n2 of Object.keys(b.v)) {
            const nm = varMulName(n1, n2);
            o.v[nm] = rAdd(o.v[nm] || RZ, rMul(a.v[n1], b.v[n2]));
        }
    return o;
}
/* 字母名乘积: 'a'×'a'→'a^2', 'a'×'b'→'ab' (幂次只支持到 2) */
function varMulName(n1, n2) {
    if (n1 === n2) {
        const m = n1.match(/^([a-z])(\^2)?$/);
        if (!m) return n1 + n2;   // 高次: 原样并列(极少见)
        if (m[2]) return m[1] + '^' + (parseInt(m[2].slice(1)) + 2);
        return m[1] + '^2';
    }
    const base = (n1.replace(/\^2$/, '') + n2.replace(/\^2$/, '')).split('')
        .sort().join('');
    const e2 = (n1.endsWith('^2') || n2.endsWith('^2')) ? '^2' : '';
    return base + e2;
}
/* 除法: 分母必须是有理数(无根号无字母), 否则 null */
function numDiv(a, b) {
    if (Object.keys(b.s).length || Object.keys(b.v).length) return null;
    if (rIsZero(b.r)) return null;
    return { r: rDiv(a.r, b.r),
        s: Object.fromEntries(Object.keys(a.s).map(k => [k, rDiv(a.s[k], b.r)])),
        v: Object.fromEntries(Object.keys(a.v).map(k => [k, rDiv(a.v[k], b.r)])) };
}
/* 数值是否"纯数"(无字母) — 用于线形式等 */
function numNoVar(n) { return Object.keys(n.v).length === 0; }
/* 纯数值近似(仅画布定位/命中用; 显示永远走精确串)
 * 字母项取当前滑条值(S.vars); 未注册的字母按 0 */
function numApprox(n) {
    if (!n) return 0;
    let x = Number(n.r.n) / Number(n.r.d);
    for (const k of Object.keys(n.s))
        x += Number(n.s[k].n) / Number(n.s[k].d) * Math.sqrt(Number(k));
    for (const k of Object.keys(n.v)) {
        const sv = S && S.vars && S.vars[k.replace(/\^2$/, '')];
        x += Number(n.v[k].n) / Number(n.v[k].d) * (sv ? sv.val : 0);
    }
    return x;
}
/* 是否有字母项(字母点画在可定位处时打 "?" 标记) */
function numHasVar(n) { return Object.keys(n.v).length > 0; }
/* 数值 → HTML(竖式分数 .pl-frac; 根号 √k; 字母斜体)
 * 顺序: 有理部分 + 根号项(按 k) + 字母项(按名) */
function numHTML(n) {
    const parts = [];
    if (!rIsZero(n.r)) parts.push({ sign: rSign(n.r), html: rHTML(rIsZero(n.r) ? RZ : (rSign(n.r) < 0 ? rNeg(n.r) : n.r)) });
    for (const k of Object.keys(n.s).filter(k => !rIsZero(n.s[k])).sort((a, b) => a - b)) {
        const c = n.s[k];
        parts.push({ sign: rSign(c), html: coefHTML(c) + '√' + k });
    }
    for (const k of Object.keys(n.v).filter(k => !rIsZero(n.v[k])).sort()) {
        const c = n.v[k];
        parts.push({ sign: rSign(c), html: coefVarHTML(c, k) });
    }
    if (!parts.length) return '0';
    let out = '';
    parts.forEach((p, i) => {
        if (i === 0) out += (p.sign < 0 ? '−' : '') + p.html;
        else out += (p.sign < 0 ? ' − ' : ' + ') + p.html;
    });
    return out;
}
/* 根号系数: 1→省略, -1→由调用方负号, 分数→竖式 */
function coefHTML(c) {
    const a = rSign(c) < 0 ? rNeg(c) : c;
    if (rEq(a, R(1n, 1n))) return '';
    return rHTML(a);
}
/* 字母项: 系数 1→只名字; 名字 a^2→a², ab→ab */
function coefVarHTML(c, name) {
    const a = rSign(c) < 0 ? rNeg(c) : c;
    const cs = rEq(a, R(1n, 1n)) ? '' : rHTML(a);
    const nm = name.replace(/\^2$/, '²');
    return cs + '<i>' + nm + '</i>';
}
/* 数值 → 纯文本(画布/状态栏用; 分数用 分子/分母 紧排) */
function numText(n) {
    const parts = [];
    if (!rIsZero(n.r)) parts.push({ sign: rSign(n.r), t: rText(rSign(n.r) < 0 ? rNeg(n.r) : n.r) });
    for (const k of Object.keys(n.s).filter(k => !rIsZero(n.s[k])).sort((a, b) => a - b)) {
        const c = n.s[k];
        parts.push({ sign: rSign(c), t: (rEq(rSign(c) < 0 ? rNeg(c) : c, R(1n, 1n)) ? '' : rText(rSign(c) < 0 ? rNeg(c) : c)) + '√' + k });
    }
    for (const k of Object.keys(n.v).filter(k => !rIsZero(n.v[k])).sort()) {
        const c = n.v[k];
        parts.push({ sign: rSign(c), t: (rEq(rSign(c) < 0 ? rNeg(c) : c, R(1n, 1n)) ? '' : rText(rSign(c) < 0 ? rNeg(c) : c)) + k.replace(/\^2$/, '²') });
    }
    if (!parts.length) return '0';
    let out = '';
    parts.forEach((p, i) => {
        if (i === 0) out += (p.sign < 0 ? '-' : '') + p.t;
        else out += (p.sign < 0 ? ' - ' : ' + ') + p.t;
    });
    return out;
}
/* 数值是否为 0/1/-1 等便于判断的特殊值 */
function numIs(n, val) {
    const t = numConst(val);
    return numEq(n, t);
}
/* 线 Ax+By+C=0 的规范文本(各项带符号, 如 2x−3y+5=0 / −x+y−1=0) */
function lineTerm(T, render, varName) {
    const neg = numSign(T) < 0;
    const a = neg ? rNeg2(T) : T;
    const body = varName
        ? (numEq(a, numConst(1)) ? varName : render(a) + varName)
        : render(a);
    return { neg, body };
}
function lineText(A, B, C) {
    const terms = [];
    if (!numIsZero(A)) terms.push(lineTerm(A, numText, 'x'));
    if (!numIsZero(B)) terms.push(lineTerm(B, numText, 'y'));
    if (!numIsZero(C)) terms.push(lineTerm(C, numText, ''));
    if (!terms.length) return '0 = 0';
    let out = terms[0].neg ? '−' + terms[0].body : terms[0].body;
    for (let i = 1; i < terms.length; i++)
        out += (terms[i].neg ? ' − ' : ' + ') + terms[i].body;
    return out + ' = 0';
}
function lineHTML(A, B, C) {
    const terms = [];
    if (!numIsZero(A)) terms.push(lineTerm(A, numHTML, 'x'));
    if (!numIsZero(B)) terms.push(lineTerm(B, numHTML, 'y'));
    if (!numIsZero(C)) terms.push(lineTerm(C, numHTML, ''));
    if (!terms.length) return '0 = 0';
    let out = terms[0].neg ? '−' + terms[0].body : terms[0].body;
    for (let i = 1; i < terms.length; i++)
        out += (terms[i].neg ? ' − ' : ' + ') + terms[i].body;
    return out + ' = 0';
}
function coefSign(s) {
    if (s < 0) return '−';
    return '';
}

/* ==================== 2. 输入解析 ====================
 * 文法(精确, 无求值误差):
 *   点:  x表达式 , y表达式      (如 1,2 / 1/2,√3 / a,b)
 *   线:  含 x 或 y 的一次方程    (如 y=x+1 / 2x+3y=5 / x=1 / y=kx+b 带数字 k,b)
 * 词法: 整数/小数(→分数) 单字母 √k sqrt(k) ( ) + - * / = 逗号
 * 返回 Form = {x: Num, y: Num, c: Num} (x,y 的系数 + 常数项)
 */
function tokenize(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (ch === ' ' || ch === '\t') { i++; continue; }
        if ((ch >= '0' && ch <= '9') || ch === '.') {
            let j = i;
            while (j < src.length && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) j++;
            toks.push({ t: 'num', v: src.slice(i, j) });
            i = j; continue;
        }
        if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
            toks.push({ t: 'id', v: ch.toLowerCase() });
            i++; continue;
        }
        if (ch === '√') { toks.push({ t: 'sqrt' }); i++; continue; }
        if ('+-*/=,()'.indexOf(ch) >= 0) { toks.push({ t: ch }); i++; continue; }
        throw new Error('无法识别的字符: ' + ch);
    }
    return toks;
}
/* 小数/整数 → 精确有理数 */
function numToR(tok) {
    if (tok.indexOf('.') < 0) return R(BigInt(tok), 1n);
    const [ip, dp] = tok.split('.');
    const n = BigInt((ip || '0') + dp);
    const d = 10n ** BigInt(dp.length);
    return R(n, d);
}
/* parseForm(toks) → {x: Num, y: Num, c: Num} 或 null(非线性)
 * 只接受一次式; 出现 x²/y²/xy/x*y/字母×字母 等 → null */
function parseForm(toks) {
    let pos = 0;
    const peek = () => toks[pos];
    const next = () => toks[pos++];
    function parseExpr() {
        let f = parseTerm();
        while (peek() && (peek().t === '+' || peek().t === '-')) {
            const op = next().t;
            const t2 = parseTerm();
            f = op === '+' ? formAdd(f, t2) : formSub(f, t2);
        }
        return f;
    }
    function parseTerm() {
        let f = parseFactor();
        while (true) {
            const p = peek();
            if (p && (p.t === '*' || p.t === '/')) {
                const op = next().t;
                const t2 = parseFactor();
                if (op === '*') f = formMul(f, t2);
                else f = formDiv(f, t2);
                if (!f) return null;
            } else if (p && (p.t === 'num' || p.t === 'id' || p.t === 'sqrt' || p.t === '(')) {
                /* 隐式乘法: 2x, x(1+y), 2√3 */
                const t2 = parseFactor();
                f = formMul(f, t2);
                if (!f) return null;
            } else break;
        }
        return f;
    }
    function parseFactor() {
        const p = peek();
        if (!p) return null;
        if (p.t === '+' || p.t === '-') {
            next();
            const f = parseFactor();
            return p.t === '-' ? formNeg(f) : f;
        }
        if (p.t === '(') {
            next();
            const f = parseExpr();
            if (!peek() || peek().t !== ')') return null;
            next();
            return f;
        }
        if (p.t === 'sqrt') {
            next();
            /* √ 后跟原子: 数字或 (表达式) */
            const q = peek();
            if (!q) return null;
            if (q.t === '(') {
                next();
                const inner = parseExpr();
                if (!peek() || peek().t !== ')') return null;
                next();
                if (!inner || !numIsZero(inner.x) || !numIsZero(inner.y))
                    return null;   // 开方内只允许有理数
                const r = inner.c;
                if (!rIsInt(r) || rSign(r) < 0) return null;   // 只开正整数
                return sqrtNum(r.n);
            }
            if (q.t === 'num') {
                next();
                const r = numToR(q.v);
                if (!rIsInt(r) || rSign(r) <= 0) return null;
                return sqrtNum(r.n);
            }
            return null;
        }
        if (p.t === 'num') {
            next();
            return { x: numZero(), y: numZero(), c: { r: numToR(p.v), s: {}, v: {} } };
        }
        if (p.t === 'id') {
            next();
            if (p.v === 'x') return { x: numConst(1), y: numZero(), c: numZero() };
            if (p.v === 'y') return { x: numZero(), y: numConst(1), c: numZero() };
            return { x: numZero(), y: numZero(),
                c: { r: R(0n, 1n), s: {}, v: { [p.v]: R(1n, 1n) } } };
        }
        return null;
    }
    const f = parseExpr();
    if (!f || pos !== toks.length) return null;
    return f;
}
function formAdd(a, b) {
    if (!a || !b) return null;
    return { x: numAdd(a.x, b.x), y: numAdd(a.y, b.y), c: numAdd(a.c, b.c) };
}
function formSub(a, b) { return formAdd(a, formNeg(b)); }
function formNeg(f) {
    if (!f) return null;
    return { x: numNeg(f.x), y: numNeg(f.y), c: numNeg(f.c) };
}
function formMul(a, b) {
    if (!a || !b) return null;
    /* 只允许"常数×一次项"展开; 两个含 x/y 的项相乘 → null */
    const ax = !numIsZero(a.x), ay = !numIsZero(a.y);
    const bx = !numIsZero(b.x), by = !numIsZero(b.y);
    if ((ax || ay) && (bx || by)) return null;
    const o = { x: numZero(), y: numZero(), c: numMul(a.c, b.c) };
    if (ax || ay) {
        o.x = numMul(a.x, b.c);
        o.y = numMul(a.y, b.c);
        o.c = numIsZero(a.x) && numIsZero(a.y) ? o.c : numZero();
    } else {
        o.x = numMul(a.c, b.x);
        o.y = numMul(a.c, b.y);
    }
    return o;
}
function formDiv(f, d) {
    if (!f || !d) return null;
    if (!numIsZero(d.x) || !numIsZero(d.y)) return null;   // 分母必须常数
    const o = { x: numDiv(f.x, d.c), y: numDiv(f.y, d.c), c: numDiv(f.c, d.c) };
    return (o.x && o.y && o.c) ? o : null;
}
function formIsZero(f) {
    return f && numIsZero(f.x) && numIsZero(f.y) && numIsZero(f.c);
}
function sqrtNum(kBig) {
    const k = Number(kBig);
    if (!isFinite(k) || k <= 0) return null;
    const [cf, sf] = canonSqrt(k);
    if (sf === 1) return { x: numZero(), y: numZero(),
        c: { r: R(BigInt(cf), 1n), s: {}, v: {} } };
    return { x: numZero(), y: numZero(),
        c: { r: R(0n, 1n), s: { [sf]: R(BigInt(cf), 1n) }, v: {} } };
}
/* 点输入: "x,y" 或 "(x,y)" —— 顶层逗号分割(括号内不算) */
function parsePointInput(src) {
    src = src.trim();
    /* 剥掉最外层包裹括号: "(a,b)" → "a,b" */
    if (src.startsWith('(') && src.endsWith(')')) {
        let depth = 0, matched = false;
        for (let i = 0; i < src.length; i++) {
            if (src[i] === '(') depth++;
            else if (src[i] === ')') {
                depth--;
                if (depth === 0) { matched = (i === src.length - 1); break; }
            }
        }
        if (matched) src = src.slice(1, -1).trim();
    }
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of src) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; }
        else cur += ch;
    }
    parts.push(cur);
    if (parts.length !== 2) throw new Error('点格式: x,y');
    const pts = parts.map(s => {
        const toks = tokenize(s);
        const f = parseForm(toks);
        if (!f || !numIsZero(f.x) || !numIsZero(f.y))
            throw new Error('点坐标须为常数: ' + s.trim());
        return f.c;
    });
    return { x: pts[0], y: pts[1] };
}
/* 线输入: 含 = 的一次方程, 或含 x/y 的表达式(=0) */
function parseLineInput(src) {
    let eqParts = null;
    const hasEq = src.indexOf('=') >= 0;
    if (hasEq) {
        const idx = src.indexOf('=');
        const toksL = tokenize(src.slice(0, idx));
        const toksR = tokenize(src.slice(idx + 1));
        const L = parseForm(toksL);
        const Rf = parseForm(toksR);
        if (!L || !Rf) throw new Error('线的方程无法解析');
        eqParts = formSub(L, Rf);
        if (!eqParts) throw new Error('线的方程不是一次式');
    } else {
        const toks = tokenize(src);
        eqParts = parseForm(toks);
        if (!eqParts) throw new Error('线的方程无法解析');
    }
    if (numIsZero(eqParts.x) && numIsZero(eqParts.y))
        throw new Error('不是直线方程(须含 x 或 y)');
    return { A: eqParts.x, B: eqParts.y, C: eqParts.c };
}

/* ==================== 3. 几何(全精确) ==================== */
function lineThroughPoints(p1, p2) {
    /* A=(y1−y2), B=(x2−x1), C=(x1·y2 − x2·y1): Ax+By+C=0 */
    const A = numSub(p1.y, p2.y);
    const B = numSub(p2.x, p1.x);
    const C = numSub(numMul(p1.x, p2.y), numMul(p2.x, p1.y));
    return { A, B, C };
}
/* 点关于点对称: P' = 2P0 − P */
function reflectPointAboutPoint(p, c) {
    return { x: numSub(numMul(c.x, numConst(2)), p.x),
             y: numSub(numMul(c.y, numConst(2)), p.y) };
}
/* 点关于直线对称: d=(Ax0+By0+C)/(A²+B²), P'=(x0−2Ad, y0−2Bd) */
function reflectPointAboutLine(p, L) {
    const A2B2 = numAdd(numMul(L.A, L.A), numMul(L.B, L.B));
    const t = numDiv(numAdd(numAdd(numMul(L.A, p.x),
        numMul(L.B, p.y)), L.C), A2B2);
    if (!t) return null;   // 分母含字母/根号无法精确除
    return {
        x: numSub(p.x, numMul(numMul(L.A, t), numConst(2))),
        y: numSub(p.y, numMul(numMul(L.B, t), numConst(2))) };
}
/* 取线上两个定位点(用于线的对称/展示) */
function twoPointsOn(L) {
    if (!numIsZero(L.B)) {
        const y0 = numDiv(numNeg(L.C), L.B);        // x=0 处 y=−C/B
        if (!y0) return null;
        const p0 = { x: numConst(0), y: y0 };
        const p1 = { x: numConst(1), y: numSub(y0, numDiv(L.A, L.B)) };
        return [p0, p1];
    }
    const x0 = numDiv(numNeg(L.C), L.A);            // 竖线 x=−C/A
    if (!x0) return null;
    return [{ x: x0, y: numConst(0) },
            { x: x0, y: numConst(1) }];
}
/* 线关于点对称: 取线上两点 → 各自对称 → 过对称两点 */
function reflectLineAboutPoint(L, c) {
    const [p0, p1] = twoPointsOn(L);
    if (!p0) return null;
    const q0 = reflectPointAboutPoint(p0, c);
    const q1 = reflectPointAboutPoint(p1, c);
    return lineThroughPoints(q0, q1);
}
/* 线关于直线对称: 同上, 用点的线对称 */
function reflectLineAboutLine(L, M) {
    const [p0, p1] = twoPointsOn(L);
    if (!p0) return null;
    const q0 = reflectPointAboutLine(p0, M);
    const q1 = reflectPointAboutLine(p1, M);
    if (!q0 || !q1) return null;
    return lineThroughPoints(q0, q1);
}
/* 两线交点(Cramer): det=A1B2−A2B1; det=0 → 平行/重合, 无交点 */
function intersectLines(L1, L2) {
    const det = numSub(numMul(L1.A, L2.B), numMul(L2.A, L1.B));
    if (numIsZero(det)) return null;
    const x = numDiv(numSub(numMul(L1.B, L2.C),
        numMul(L2.B, L1.C)), det);
    const y = numDiv(numSub(numMul(L2.A, L1.C),
        numMul(L1.A, L2.C)), det);
    if (!x || !y) return null;
    return { x, y };
}
/* 两点中垂线: 过中点 M=((x1+x2)/2,(y1+y2)/2), 垂直于 P1P2
 * 法向量即 P1P2 方向 (x2−x1, y2−y1):
 *   (x2−x1)(x−Mx) + (y2−y1)(y−My) = 0 */
function perpBisectorLine(p1, p2) {
    const A = numSub(p2.x, p1.x);
    const B = numSub(p2.y, p1.y);
    if (numIsZero(A) && numIsZero(B)) return null;   // 同一点
    const Mx = numDiv(numAdd(p1.x, p2.x), numConst(2));
    const My = numDiv(numAdd(p1.y, p2.y), numConst(2));
    if (!Mx || !My) return null;
    const C = numNeg(numAdd(numMul(A, Mx), numMul(B, My)));
    return { A, B, C };
}
/* 线平行判定(含重合): det=0 */
function linesParallel(L1, L2) {
    return numIsZero(numSub(numMul(L1.A, L2.B), numMul(L2.A, L1.B)));
}

/* ---------- 线的五种形式 ----------
 * 默认 Ax+By+C=0; 某式不可用(如斜率不存在) → 灰色形式本身 */
function lineForms(L) {
    const A = L.A, B = L.B, C = L.C;
    const out = [];
    /* 1) 一般式(恒可用) */
    out.push({ name: '一般式', html: lineHTML(A, B, C) });
    /* 斜率 k = −A/B (B=0 → 斜率不存在) */
    const k = !numIsZero(B) ? numDiv(numNeg(A), B) : null;
    /* 2) 斜截式 y = kx + b (需 k 存在; b = −C/B) */
    if (k) {
        const b = numDiv(numNeg(C), B);
        if (b) {
            let h;
            if (numIsZero(k)) h = 'y = ' + numHTML(b);
            else h = 'y = ' + (numIs(k, 1) ? '' :
                (numIs(k, -1) ? '−' : numHTML(k))) + 'x'
                + (numIsZero(b) ? ''
                    : (numSign(b) < 0 ? ' − ' : ' + ')
                        + numHTML(numSign(b) < 0 ? rNeg2(b) : b));
            out.push({ name: '斜截式', html: h });
        } else out.push({ name: '斜截式', gray: 'y=kx+b' });
    } else out.push({ name: '斜截式', gray: 'y=kx+b' });
    /* 3) 点斜式 y−y0 = k(x−x0) (需 k 存在; 取点 (0,−C/B)) */
    if (k) {
        const y0 = numDiv(numNeg(C), B);
        if (y0) {
            const h = 'y' + ptSignTerm(y0) + ' = '
                + (numIs(k, 1) ? '' : (numIs(k, -1) ? '−' : numHTML(k)))
                + '(x)';
            out.push({ name: '点斜式', html: h });
        } else out.push({ name: '点斜式', gray: 'y−y0=k(x−x0)' });
    } else out.push({ name: '点斜式', gray: 'y−y0=k(x−x0)' });
    /* 4) 两点式 (y−y0)/(y1−y0) = (x−x0)/(x1−x0)
     * 需非竖线(B≠0)且非水平(k≠0); 取 (0,y0) 与 (1,y0+k) */
    if (k && !numIsZero(k)) {
        const y0 = numDiv(numNeg(C), B);
        if (y0) {
            const h = '(y' + ptSignTerm(y0) + ')/(y1−y0) = '
                + '(x − 0)/(1 − 0)';
            out.push({ name: '两点式', html: h
                + '  (点 (0,' + numText(y0) + ') 与 (1,'
                + numText(numAdd(y0, k)) + '))' });
        } else out.push({ name: '两点式', gray: '(y−y0)/(y1−y0)=(x−x0)/(x1−x0)' });
    } else out.push({ name: '两点式',
        gray: '(y−y0)/(y1−y0)=(x−x0)/(x1−x0)' });
    /* 5) 截距式 x/a + y/b = 1 (需 A,B,C 均非零) */
    if (!numIsZero(A) && !numIsZero(B) && !numIsZero(C)) {
        const a = numDiv(numNeg(C), A);
        const b = numDiv(numNeg(C), B);
        if (a && b) {
            out.push({ name: '截距式',
                html: 'x/' + numHTML(a) + ' + y/' + numHTML(b) + ' = 1' });
        } else out.push({ name: '截距式', gray: 'x/a+y/b=1' });
    } else out.push({ name: '截距式', gray: 'x/a+y/b=1' });
    return out;
}
/* "y ± y0" 项: y0=0 → 'y'; y0>0 → 'y − y0'; y0<0 → 'y + |y0|' */
function ptSignTerm(y0) {
    const s = numSign(y0);
    if (s === 0) return '';
    return (s < 0 ? ' + ' : ' − ') + numHTML(s < 0 ? rNeg2(y0) : y0);
}
/* 数值整体符号: 有理部分 → 根号项 → 字母项 依次找非零 */
function numSign(n) {
    if (!rIsZero(n.r)) return rSign(n.r);
    for (const k of Object.keys(n.s).sort((a, b) => a - b))
        if (!rIsZero(n.s[k])) return rSign(n.s[k]);
    for (const k of Object.keys(n.v).sort())
        if (!rIsZero(n.v[k])) return rSign(n.v[k]);
    return 0;
}
function rSignOf(n) { return numSign(n); }
function absNum(n) {
    return { r: rNeg(n.r), s: Object.fromEntries(
        Object.keys(n.s).map(k => [k, rNeg(n.s[k])])),
        v: Object.fromEntries(Object.keys(n.v).map(k => [k, rNeg(n.v[k])])) };
}
/* 系数前的负号工具 */
function rNeg2(n) {
    return { r: rNeg(n.r), s: Object.fromEntries(
        Object.keys(n.s).map(k => [k, rNeg(n.s[k])])),
        v: Object.fromEntries(Object.keys(n.v).map(k => [k, rNeg(n.v[k])])) };
}

/* ==================== 4. 状态与对象 ==================== */
const S = {
    pts: [], lines: [],          // 对象: {kind:'pt'|'ln', id, label, color, ...}
    sel: null,                   // 当前选中对象
    mode: null,                  // 'sym'|'conn'|'xint'|'perp'
    modeSrc: null,               // 模式已选第一个对象
    ptSeq: 0, lnSeq: 0,
    vars: {},                    // 字母 → {val, min, max}(滑条运行时取值)
    view: { ox: 0, oy: 0, scale: 48 },   // 视图: 原点屏幕偏移 + 每单位像素
    el: null, canvas: null, ctx: null,
};
const PALETTE = ['#4fc3f7', '#ffb74d', '#81c784', '#e57373', '#ba68c8',
    '#4dd0e1', '#ffd54f', '#f06292'];
/* 从若干 Num 收集字母名(基础字母: a^2→a, ab→a+b 拆分) */
function collectVarNames(nums) {
    const out = [];
    const seen = new Set();
    for (const n of nums) {
        if (!n) continue;
        for (const k of Object.keys(n.v)) {
            for (const ch of k.replace(/\^2$/, '').split(''))
                if (!seen.has(ch)) { seen.add(ch); out.push(ch); }
        }
    }
    return out;
}
/* 新字母 → 建滑条(默认 1, 范围 -10..10) */
function registerVars(nums) {
    for (const name of collectVarNames(nums)) {
        if (!S.vars[name]) {
            S.vars[name] = { val: 1, min: -10, max: 10 };
        }
    }
    if (Object.keys(S.vars).length) refreshVarPanel();
}
function nextPtLabel() {
    S.ptSeq++;
    const n = S.ptSeq;
    if (n <= 26) return String.fromCharCode(64 + n);
    return 'P' + n;
}
function nextLnLabel() { S.lnSeq++; return 'L' + S.lnSeq; }
function addPoint(x, y) {
    const dup = S.pts.find(p => numEq(p.x, x) && numEq(p.y, y));
    if (dup) { dup._dup = true; return dup; }
    const p = { kind: 'pt', id: 'pt' + S.ptSeq, label: nextPtLabel(),
        x, y, color: PALETTE[(S.pts.length) % PALETTE.length], width: 1.5 };
    S.pts.push(p);
    registerVars([x, y]);
    refreshObjList();
    return p;
}
function addLine(A, B, C) {
    const dup = S.lines.find(l => sameLine(l, { A, B, C }));
    if (dup) { dup._dup = true; return dup; }
    const l = { kind: 'ln', id: 'ln' + S.lnSeq, label: nextLnLabel(),
        A, B, C, color: PALETTE[(S.lines.length + 3) % PALETTE.length], width: 1.5 };
    S.lines.push(l);
    registerVars([A, B, C]);
    refreshObjList();
    return l;
}
/* 两线完全重合: 系数两两乘积相等(含倍数, 精确比较) */
function sameLine(l1, l2) {
    if (numIsZero(l1.A) && numIsZero(l1.B)) return false;
    return numEq(numMul(l1.A, l2.B), numMul(l2.A, l1.B))
        && numEq(numMul(l1.A, l2.C), numMul(l2.A, l1.C))
        && numEq(numMul(l1.B, l2.C), numMul(l2.B, l1.C));
}
function clearAll() {
    S.pts = []; S.lines = []; S.ptSeq = 0; S.lnSeq = 0;
    S.sel = null; S.mode = null; S.modeSrc = null;
    S.vars = {};
    setStatus('已清空');
    refreshVarPanel();
    refreshObjList();
    closeObjPanel();
    refreshForms();
}

/* ==================== 5. UI 构建 ==================== */
function buildTool() {
    const old = document.getElementById('plsymTool');
    if (old) old.remove();
    const root = document.createElement('div');
    root.id = 'plsymTool';
    root.setAttribute('data-mod-ui', 'point_line_sym');
    root.style.cssText = 'position:fixed;inset:0;z-index:320;display:flex;'
        + 'background:#080f1a;color:#cfe3f5;'
        + 'font-family:"Segoe UI",system-ui,sans-serif;';
    root.innerHTML =
        '<style>.pl-frac{display:inline-flex;flex-direction:column;align-items:center;'
        + 'vertical-align:middle;line-height:1.12;font-size:0.82em;margin:0 1px;'
        + 'transform:translateY(-0.08em);}'
        + '.pl-frac span:first-child{border-bottom:1px solid currentColor;'
        + 'padding:0 2px 1px;}.pl-frac span:last-child{padding:0 2px;}</style>'
        + '<div style="width:300px;min-width:300px;padding:14px;box-sizing:border-box;'
        + 'display:flex;flex-direction:column;gap:10px;border-right:1px solid #22364e;">'
        + '<div style="font-size:18px;font-weight:700;color:#8fc7ff;">点线对称 · 数学工具</div>'
        + '<div style="display:flex;gap:6px;align-items:center;">'
        + '<input id="plsymIn" style="flex:1;min-width:0;padding:7px 9px;'
        + 'background:#0d1b2b;color:#e8f2fb;border:1px solid #3a5570;'
        + 'border-radius:6px;font-size:14px;" placeholder="1,2 或 y=x+1">'
        + '<button id="plsymSubmit" style="padding:7px 14px;background:#2c6e8f;'
        + 'color:#fff;border:none;border-radius:6px;cursor:pointer;'
        + 'font-size:14px;">提交</button></div>'
        + '<div style="font-size:11px;color:#7d95ad;line-height:1.6;">'
        + '点: 1,2 / (1,2) / 1/2,√3 / a,b<br>线: y=x+1 / 2x-y=3 / x/2+y/3=1<br>'
        + '小数自动转分数; 支持 √k 与单字母<br>'
        + '字母自动创建滑条, 拖动即时更新图形<br>'
        + '点选中后按 对称/连线/交点/中垂, 或按住 Shift 直接点第二个对象</div>'
        + '<div style="display:flex;gap:6px;flex-wrap:wrap;">'
        + '<button class="plMode" data-m="sym" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">对称</button>'
        + '<button class="plMode" data-m="conn" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">连线</button>'
        + '<button class="plMode" data-m="xint" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">交点</button>'
        + '<button class="plMode" data-m="perp" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">中垂</button>'
        + '<button id="plsymClear" style="padding:6px 10px;background:#3a2328;color:#e89aa4;border:1px solid #7a4450;border-radius:6px;cursor:pointer;">清空</button>'
        + '<button id="plsymDel" style="padding:6px 10px;background:#3a2328;color:#e89aa4;border:1px solid #7a4450;border-radius:6px;cursor:pointer;">删除</button></div>'
        + '<div id="plsymStatus" style="font-size:12px;color:#9fe0b0;min-height:16px;"></div>'
        + '<div id="plsymVars" style="display:flex;flex-direction:column;gap:6px;"></div>'
        + '<div id="plsymObjList" style="flex:1;overflow-y:auto;font-size:12px;'
        + 'background:#0d1826;border:1px solid #22364e;'
        + 'border-radius:8px;padding:4px;"></div>'
        + '</div>'
        + '<div id="plsymCvBox" style="flex:1;position:relative;min-width:0;">'
        + '<canvas id="plsymCv" style="position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;"></canvas>'
        + '<div id="plsymForms" style="position:absolute;left:8px;bottom:8px;width:220px;'
        + 'max-height:45%;overflow-y:auto;font-size:13px;line-height:2.1;color:#dce9f5;'
        + 'background:rgba(13,24,38,0.95);border:1px solid #22364e;'
        + 'border-radius:10px;padding:10px 12px;z-index:330;"></div>'
        + '<div id="plsymObjPanel" style="position:absolute;left:236px;bottom:8px;width:280px;'
        + 'max-height:55%;overflow-y:auto;background:#12253a;border:1px solid #3a5570;'
        + 'border-radius:10px;padding:10px 12px;z-index:340;display:none;font-size:13px;'
        + 'line-height:1.9;box-shadow:0 4px 18px rgba(0,0,0,0.5);"></div>'
        + '<div id="plsymHover" style="position:absolute;left:236px;bottom:8px;width:280px;'
        + 'background:rgba(18,37,58,0.97);border:1px solid #3a5570;border-radius:10px;'
        + 'padding:8px 12px;z-index:341;display:none;font-size:12px;line-height:1.8;'
        + 'pointer-events:none;"></div>'
        + '<div style="position:absolute;bottom:8px;right:12px;font-size:11px;color:#5f7891;">滚轮缩放 · 拖拽平移 · 点击选中 · Esc 取消</div></div>'
        + '<button id="plsymX" title="关闭工具" style="position:absolute;top:10px;right:14px;'
        + 'z-index:345;width:30px;height:30px;font-size:18px;line-height:1;color:#9fb4c9;'
        + 'background:#12253a;border:1px solid #3a5570;border-radius:8px;cursor:pointer;">×</button>';
    document.body.appendChild(root);
    S.el = root;
    S.canvas = root.querySelector('#plsymCv');
    S.ctx = S.canvas.getContext('2d');
    wireTool(root);
    sizeCanvas();
    setStatus('输入点或线后点 提交');
}
function setStatus(t) {
    const e = document.getElementById('plsymStatus');
    if (e) e.textContent = t;
}
/* ---------- 对象列表(左下, 可滚动) + 设置面板(类安全模组) ---------- */
function closeTool() {
    try { S.el.remove(); S.el = null; } catch (e) {}
}
/* 对象短文本(列表行) */
function objShort(o) {
    if (o.kind === 'pt')
        return escHtml(o.label) + '(' + numText(o.x) + ', ' + numText(o.y) + ')';
    return escHtml(o.label) + ': ' + lineText(o.A, o.B, o.C);
}
/* 对象详情 HTML(点=坐标; 线=各种形式) */
function objDetailHTML(o) {
    if (o.kind === 'pt')
        return '<div>x = ' + numHTML(o.x) + '</div>'
            + '<div>y = ' + numHTML(o.y) + '</div>';
    return lineForms(o).map(f => f.gray
        ? '<div style="color:#4a5d72;">' + f.name + ': <span style="opacity:.85;">' + f.gray + '</span></div>'
        : '<div>' + f.name + ': ' + f.html + '</div>').join('');
}
function refreshObjList() {
    const box = document.getElementById('plsymObjList');
    if (!box) return;
    box.innerHTML = '';
    const all = S.pts.concat(S.lines);
    if (!all.length) {
        const e = document.createElement('div');
        e.style.cssText = 'padding:6px 8px;font-size:11px;color:#5f7891;';
        e.textContent = '(暂无对象)';
        box.appendChild(e);
        return;
    }
    for (const o of all) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 8px;'
            + 'border-radius:6px;cursor:pointer;font-size:12px;'
            + ((S.sel === o || S.modeSrc === o) ? 'background:#1d3550;' : '');
        row.innerHTML = '<span style="width:8px;height:8px;border-radius:50%;flex:none;background:'
            + o.color + '"></span>'
            + '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
            + objShort(o) + '</span>'
            + '<button class="plRowCopy" title="复制表达式" style="flex:none;padding:0 4px;'
            + 'background:none;border:none;color:#7d95ad;cursor:pointer;font-size:13px;">⧉</button>';
        const cp = row.querySelector('button.plRowCopy');
        if (cp) cp.onclick = (ev) => { ev.stopPropagation(); copyFormula(o); };
        row.onclick = () => {
            /* 模式激活: 行点第一对象 → 点第二对象执行(与画布点击同规则) */
            if (S.mode) {
                if (!S.modeSrc) {
                    const need = S.mode === 'xint' ? 'ln'
                        : (S.mode === 'sym' ? null : 'pt');
                    if (need && o.kind !== need) {
                        setStatus('✗ ' + modeNeedText(S.mode) + '(当前点的是' + kindText(o) + ')');
                        return;
                    }
                    S.modeSrc = o; S.sel = null;
                    setStatus(modeHint(S.mode, true));
                    refreshForms(); refreshObjList(); drawAll();
                    return;
                }
                if (S.modeSrc === o) return;
                runMode(S.modeSrc, o);
                return;
            }
            S.sel = o; S.modeSrc = null;
            refreshForms(); refreshObjList(); drawAll();
            openObjPanel(o);
        };
        row.onmouseenter = () => showHover(o, row);
        row.onmouseleave = hideHover;
        box.appendChild(row);
    }
}
function openObjPanel(o) {
    const panel = document.getElementById('plsymObjPanel');
    if (!panel) return;
    hideHover();
    S._panelObj = o;
    panel.innerHTML = '<div style="display:flex;align-items:center;'
        + 'justify-content:space-between;margin-bottom:6px;">'
        + '<b id="plsymPanelTitle" style="color:' + o.color + ';">'
        + (o.kind === 'pt' ? '点 ' : '线 ') + escHtml(o.label) + '</b>'
        + '<span id="plsymPanelX" style="cursor:pointer;color:#9fb4c9;'
        + 'font-size:15px;padding:0 4px;">×</span></div>'
        + '<div style="display:flex;gap:6px;align-items:center;margin:8px 0;'
        + 'font-size:12px;color:#9fb4c9;flex-wrap:wrap;">'
        + '<span>名</span><input id="plsymNameIn" value="' + escHtml(o.label) + '"'
        + ' style="width:70px;padding:3px 6px;background:#0d1b2b;color:#e8f2fb;'
        + 'border:1px solid #3a5570;border-radius:5px;font-size:12px;">'
        + '<span>色</span><input id="plsymColorIn" type="color" value="' + o.color + '"'
        + ' style="width:30px;height:22px;border:none;background:none;padding:0;cursor:pointer;">'
        + '<span>粗细</span><input id="plsymWidthIn" type="range" min="0.5" max="6"'
        + ' step="0.5" value="' + o.width + '" style="flex:1;min-width:40px;'
        + 'accent-color:#4fc3f7;">'
        + '<span id="plsymWidthVal" style="width:24px;text-align:right;">'
        + o.width + '</span>'
        + '</div>'
        + objDetailHTML(o)
        + '<div style="display:flex;gap:6px;margin-top:10px;">'
        + '<button id="plsymCopyF" style="flex:1;padding:5px 0;background:#2c6e8f;color:#fff;'
        + 'border:none;border-radius:6px;cursor:pointer;font-size:12px;">复制表达式</button>'
        + '<button id="plsymDelObj" style="flex:1;padding:5px 0;background:#3a2328;color:#e89aa4;'
        + 'border:1px solid #7a4450;border-radius:6px;cursor:pointer;font-size:12px;">删除</button>'
        + '</div>';
    panel.style.display = 'block';
    const x = document.getElementById('plsymPanelX');
    if (x) x.onclick = closeObjPanel;
    const ni = document.getElementById('plsymNameIn');
    if (ni) ni.oninput = () => {
        const v = ni.value.trim();
        if (!v) return;
        o.label = v;
        const t = document.getElementById('plsymPanelTitle');
        if (t) t.textContent = (o.kind === 'pt' ? '点 ' : '线 ') + v;
        refreshObjList(); drawAll();
    };
    const ci = document.getElementById('plsymColorIn');
    if (ci) ci.oninput = () => {
        o.color = ci.value;
        const t = document.getElementById('plsymPanelTitle');
        if (t) t.style.color = o.color;
        refreshObjList(); drawAll();
    };
    const wi = document.getElementById('plsymWidthIn');
    if (wi) wi.oninput = () => {
        o.width = parseFloat(wi.value) || 1.5;
        const wv = document.getElementById('plsymWidthVal');
        if (wv) wv.textContent = wi.value;
        drawAll();
    };
    const cp = document.getElementById('plsymCopyF');
    if (cp) cp.onclick = () => copyFormula(o);
    const di = document.getElementById('plsymDelObj');
    if (di) di.onclick = () => removeObject(o);
}
function closeObjPanel() {
    const panel = document.getElementById('plsymObjPanel');
    if (panel) panel.style.display = 'none';
}
/* 悬浮快速查看(行 hover; 面板打开时不叠加; 固定画布左下形式区右侧) */
function showHover(o, row) {
    const box = document.getElementById('plsymHover');
    const panel = document.getElementById('plsymObjPanel');
    if (!box || (panel && panel.style.display !== 'none')) return;
    box.innerHTML = '<div style="font-weight:700;color:' + o.color + ';"'
        + 'margin-bottom:4px;">' + (o.kind === 'pt' ? '点 ' : '线 ') + o.label
        + '</div>' + objDetailHTML(o);
    box.style.display = 'block';
}
function hideHover() {
    const box = document.getElementById('plsymHover');
    if (box) box.style.display = 'none';
}
/* ---------- 复制 / 删除 / 小工具 ---------- */
function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/* 物体的表达式(复制用) */
function objFormula(o) {
    if (o.kind === 'pt')
        return o.label + '(' + numText(o.x) + ', ' + numText(o.y) + ')';
    return lineText(o.A, o.B, o.C);
}
function legacyCopy(s) {
    try {
        const t = document.createElement('textarea');
        t.value = s;
        t.style.cssText = 'position:fixed;opacity:0;';
        document.body.appendChild(t);
        t.select();
        const okk = document.execCommand('copy');
        t.remove();
        return okk;
    } catch (e) { return false; }
}
function copyText(s) {
    if (navigator.clipboard && navigator.clipboard.writeText)
        return navigator.clipboard.writeText(s).then(
            () => true, () => legacyCopy(s));
    return Promise.resolve(legacyCopy(s));
}
function copyFormula(o) {
    copyText(objFormula(o)).then(okk => {
        setStatus(okk ? '✓ 已复制: ' + objFormula(o) : '✗ 复制失败(浏览器限制)');
    });
}
/* 删除物体(点/线), 清理选中/操作源/面板 */
function removeObject(o) {
    const i1 = S.pts.indexOf(o);
    if (i1 >= 0) S.pts.splice(i1, 1);
    const i2 = S.lines.indexOf(o);
    if (i2 >= 0) S.lines.splice(i2, 1);
    if (S.sel === o) S.sel = null;
    if (S.modeSrc === o) S.modeSrc = null;
    if (S._panelObj === o) S._panelObj = null;
    closeObjPanel();
    setStatus('已删除 ' + o.label);
    refreshObjList();
    refreshForms();
    drawAll();
}
/* 字母滑条面板: 每个字母一行(名 + range + 当前值), 拖动即时重算重绘 */
function refreshVarPanel() {
    const box = document.getElementById('plsymVars');
    if (!box) return;
    box.innerHTML = '';
    for (const name of Object.keys(S.vars)) {
        const v = S.vars[name];
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:13px;';
        row.innerHTML = '<i style="width:14px;color:#ffd54f;font-size:15px;">'
            + name + '</i>'
            + '<input type="range" min="' + v.min + '" max="' + v.max
            + '" step="0.1" value="' + v.val
            + '" style="flex:1;min-width:0;accent-color:#4fc3f7;">'
            + '<span style="width:40px;text-align:right;color:#9fb4c9;"></span>';
        const inp = row.querySelector('input');
        const valEl = row.querySelector('span');
        valEl.textContent = v.val;
        inp.addEventListener('input', () => {
            v.val = parseFloat(inp.value);
            valEl.textContent = inp.value;
            drawAll();
        });
        box.appendChild(row);
    }
}
function wireTool(root) {
    const inp = root.querySelector('#plsymIn');
    const submit = () => {
        const src = inp.value.trim();
        if (!src) return;
        try {
            if (/[xy]/i.test(src.replace(/sqrt/g, ''))) {
                const L = parseLineInput(src);
                const l = addLine(L.A, L.B, L.C);
                setStatus(l._dup ? '线 ' + l.label + ' 已存在(完全重合), 不重复创建'
                    : '已加线 ' + l.label + ': ' + lineText(l.A, l.B, l.C));
            } else {
                const P = parsePointInput(src);
                const p = addPoint(P.x, P.y);
                setStatus(p._dup ? '点 ' + p.label + ' 已存在(坐标相同), 不重复创建'
                    : '已加点 ' + p.label + '(' + numText(P.x) + ', ' + numText(P.y) + ')');
            }
            inp.value = '';
            S.sel = null;
            refreshForms();
            drawAll();
        } catch (e) { setStatus('✗ ' + e.message); }
    };
    root.querySelector('#plsymSubmit').onclick = submit;
    inp.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.stopPropagation(); submit(); }
    });
    root.querySelectorAll('.plMode').forEach(b => {
        b.onclick = () => {
            const m = b.getAttribute('data-m');
            if (S.mode === m) { S.mode = null; S.modeSrc = null; paintModes(); drawAll(); return; }
            S.mode = m;
            S.modeSrc = null;
            /* 若当前选中对象类型匹配 → 直接作为第一个 */
            const need = m === 'sym' ? null : (m === 'xint' ? 'ln' : 'pt');
            if (S.sel && (!need || S.sel.kind === need)) {
                S.modeSrc = S.sel;
                S.sel = null;
                setStatus(modeHint(m, true));
            } else {
                S.sel = null;
                setStatus(modeHint(m, false));
            }
            refreshForms();
            paintModes();
            drawAll();
        };
    });
    root.querySelector('#plsymClear').onclick = () => { clearAll(); paintModes(); drawAll(); };
    root.querySelector('#plsymDel').onclick = () => {
        if (!S.sel) { setStatus('✗ 先选中一个物体再删除'); return; }
        removeObject(S.sel);
    };
    /* Delete 键删除选中物体(输入框内除外) */
    document.addEventListener('keydown', ev => {
        if (!S.el || ev.key !== 'Delete') return;
        const t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
        if (S.sel) { ev.preventDefault(); removeObject(S.sel); }
    });
    root.querySelector('#plsymX').onclick = closeTool;
    /* 点设置面板/对象列表之外 → 关闭面板 */
    document.addEventListener('mousedown', ev => {
        const panel = document.getElementById('plsymObjPanel');
        if (!panel || panel.style.display === 'none') return;
        if (panel.contains(ev.target)) return;
        const list = document.getElementById('plsymObjList');
        if (list && list.contains(ev.target)) return;
        closeObjPanel();
    });
    /* 画布交互 */
    let dragging = false, moved = false, sx = 0, sy = 0, sovX = 0, sovY = 0;
    const cv = S.canvas;
    cv.addEventListener('mousedown', ev => {
        dragging = true; moved = false;
        sx = ev.clientX; sy = ev.clientY;
        sovX = S.view.ox; sovY = S.view.oy;
    });
    window.addEventListener('mousemove', plMouseMove);
    window.addEventListener('mouseup', ev => {
        if (!dragging) return;
        dragging = false;
        if (!moved) handleClick(ev);
    });
    function plMouseMove(ev) {
        if (!dragging) return;
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        S.view.ox = sovX + dx;
        S.view.oy = sovY + dy;
        drawAll();
    }
    cv.addEventListener('wheel', ev => {
        ev.preventDefault();
        const rect = cv.getBoundingClientRect();
        const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
        const k = Math.pow(1.1, -ev.deltaY / 120);
        const ns = Math.min(400, Math.max(6, S.view.scale * k));
        const f = ns / S.view.scale;
        S.view.ox = mx - (mx - S.view.ox) * f;
        S.view.oy = my - (my - S.view.oy) * f;
        S.view.scale = ns;
        drawAll();
    }, { passive: false });
    window.addEventListener('keydown', plKey);
    function plKey(ev) {
        if (!S.el || !document.body.contains(S.el)) return;
        if (ev.key === 'Escape') {
            S.mode = null; S.modeSrc = null; S.sel = null;
            paintModes(); refreshForms(); drawAll();
        }
    }
    window.addEventListener('resize', () => {
        if (S.el && document.body.contains(S.el)) { sizeCanvas(); drawAll(); }
    });
}
function sizeCanvas() {
    const box = document.getElementById('plsymCvBox');
    if (!box || !S.canvas) return;
    const dpr = window.devicePixelRatio || 1;
    S.canvas.width = box.clientWidth * dpr;
    S.canvas.height = box.clientHeight * dpr;
    S.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function modeHint(m, hasSrc) {
    const names = { sym: '对称', conn: '连线', xint: '交点', perp: '中垂' };
    const first = { sym: '对象', conn: '第一个点', xint: '第一条线', perp: '第一个点' };
    const second = { sym: '对称中心/轴', conn: '第二个点', xint: '第二条线', perp: '第二个点' };
    return hasSrc ? names[m] + '模式: 请点击' + second[m] : names[m] + '模式: 请点击' + first[m];
}
function paintModes() {
    if (!S.el) return;
    S.el.querySelectorAll('.plMode').forEach(b => {
        const on = b.getAttribute('data-m') === S.mode;
        b.style.background = on ? '#2c6e8f' : '#12253a';
        b.style.color = on ? '#fff' : '#8fc7ff';
    });
}
/* 线形式显示区 */
function refreshForms() {
    const box = document.getElementById('plsymForms');
    if (!box) return;
    const l = (S.sel && S.sel.kind === 'ln') ? S.sel
        : (S.modeSrc && S.modeSrc.kind === 'ln' ? S.modeSrc : null);
    if (!l) {
        box.innerHTML = '<span style="color:#5f7891;">选中一条线, 这里显示它的各种形式</span>';
        return;
    }
    const forms = lineForms(l);
    box.innerHTML = '<div style="color:' + l.color + ';font-weight:700;">'
        + l.label + ' 的各种形式</div>'
        + forms.map(f => {
            if (f.gray) return '<div style="color:#4a5d72;">'
                + f.name + ': <span style="opacity:.85;">' + f.gray + '</span></div>';
            return '<div>' + f.name + ': ' + f.html + '</div>';
        }).join('');
}

/* ==================== 6. 画布绘制 ==================== */
/* 屏幕坐标 ↔ 数学坐标 */
function toSX(x) { return S.view.ox + x * S.view.scale; }
function toSY(y) { return S.view.oy - y * S.view.scale; }
function toMX(px) { return (px - S.view.ox) / S.view.scale; }
function toMY(py) { return (S.view.oy - py) / S.view.scale; }
/* 画布竖式分数: 分子/横线/分母 小字堆叠; 返回绘制宽度 */
function drawNumC(ctx, n, x, y, color, base) {
    const parts = [];
    if (!rIsZero(n.r)) parts.push({ sign: rSign(n.r), num: rSign(n.r) < 0 ? rNeg(n.r) : n.r, isRat: true });
    for (const k of Object.keys(n.s).filter(k => !rIsZero(n.s[k])).sort((a, b) => a - b))
        parts.push({ sign: rSign(n.s[k]), t: (rEq(rSign(n.s[k]) < 0 ? rNeg(n.s[k]) : n.s[k], R(1n, 1n)) ? '' : rText(rSign(n.s[k]) < 0 ? rNeg(n.s[k]) : n.s[k])) + '√' + k });
    for (const k of Object.keys(n.v).filter(k => !rIsZero(n.v[k])).sort())
        parts.push({ sign: rSign(n.v[k]), t: (rEq(rSign(n.v[k]) < 0 ? rNeg(n.v[k]) : n.v[k], R(1n, 1n)) ? '' : rText(rSign(n.v[k]) < 0 ? rNeg(n.v[k]) : n.v[k])) + k.replace(/\^2$/, '²') });
    if (!parts.length) { ctx.fillText('0', x, y + 3); return ctx.measureText('0').width; }
    const fs = 12;
    ctx.font = fs + 'px "Segoe UI",sans-serif';
    let cx = x;
    let first = true;
    for (const p of parts) {
        if (!first) {
            const op = p.sign < 0 ? ' − ' : ' + ';
            ctx.fillText(op, cx, y + 3);
            cx += ctx.measureText(op).width;
        }
        first = false;
        if (p.isRat) {
            const r = p.num;
            if (r.d === 1n) {
                const t = r.n.toString();
                ctx.fillText(t, cx, y + 3);
                cx += ctx.measureText(t).width;
            } else {
                /* 竖式分数 */
                const nt = r.n.toString(), dt = r.d.toString();
                ctx.font = '9px "Segoe UI",sans-serif';
                const w = Math.max(ctx.measureText(nt).width,
                    ctx.measureText(dt).width) + 2;
                ctx.fillText(nt, cx + 1, y - 3);
                ctx.fillText(dt, cx + 1, y + 10);
                ctx.beginPath();
                ctx.moveTo(cx, y); ctx.lineTo(cx + w, y);
                ctx.strokeStyle = color; ctx.lineWidth = 1;
                ctx.stroke();
                ctx.font = fs + 'px "Segoe UI",sans-serif';
                cx += w;
            }
        } else {
            ctx.fillText(p.t, cx, y + 3);
            cx += ctx.measureText(p.t).width;
        }
    }
    return cx - x;
}
function drawAll() {
    const cv = S.canvas, ctx = S.ctx;
    if (!cv || !ctx) return;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    ctx.clearRect(0, 0, W, H);
    /* 网格(自适应步长 1/2/5×10^k) */
    let raw = 64 / S.view.scale;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = mag;
    for (const m of [1, 2, 5, 10]) if (m * mag >= raw) { step = m * mag; break; }
    const x0 = Math.floor(toMX(0) / step) * step;
    const x1 = toMX(W);
    const y0 = Math.floor(toMY(H) / step) * step;
    const y1 = toMY(0);
    const stepInt = Math.abs(step - Math.round(step)) < 1e-9;
    ctx.lineWidth = 1;
    ctx.font = '10px "Segoe UI",sans-serif';
    for (let x = x0; x <= x1; x += step) {
        const sx = toSX(x);
        ctx.strokeStyle = Math.abs(x) < step / 2 ? '#3a5570' : '#15243a';
        ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
        if (Math.abs(x) > step / 2 && stepInt) {
            ctx.fillStyle = '#5f7891';
            ctx.fillText(String(Math.round(x)), sx + 2, toSY(0) + 12);
        }
    }
    for (let y = y0; y <= y1; y += step) {
        const sy = toSY(y);
        ctx.strokeStyle = Math.abs(y) < step / 2 ? '#3a5570' : '#15243a';
        ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
        if (Math.abs(y) > step / 2 && stepInt) {
            ctx.fillStyle = '#5f7891';
            ctx.fillText(String(Math.round(y)), toSX(0) + 2, sy - 3);
        }
    }
    /* 坐标轴 + 箭头 */
    const ox = toSX(0), oy = toSY(0);
    ctx.strokeStyle = '#6d8aa5'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, oy); ctx.lineTo(W, oy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox, H); ctx.lineTo(ox, 0); ctx.stroke();
    ctx.fillStyle = '#6d8aa5';
    ctx.beginPath(); ctx.moveTo(W - 10, oy - 5); ctx.lineTo(W, oy); ctx.lineTo(W - 10, oy + 5); ctx.fill();
    ctx.beginPath(); ctx.moveTo(ox - 5, 10); ctx.lineTo(ox, 0); ctx.lineTo(ox + 5, 10); ctx.fill();
    ctx.font = '13px "Segoe UI",sans-serif';
    ctx.fillText('x', W - 14, oy - 8);
    ctx.fillText('y', ox + 8, 14);
    /* 线 */
    for (const l of S.lines) drawLine(l);
    /* 点(后画, 压在线上) */
    for (const p of S.pts) drawPoint(p);
}
function highlight(o) {
    if (S.sel === o || S.modeSrc === o) return '#ffffff';
    return o.color;
}
function drawPoint(p) {
    const ctx = S.ctx;
    const hasVar = numHasVar(p.x) || numHasVar(p.y);
    const px = toSX(numApprox(p.x)), py = toSY(numApprox(p.y));
    const col = highlight(p);
    const r = (p.width || 1.5) * 3;
    if (S.sel === p || S.modeSrc === p) {
        ctx.beginPath(); ctx.arc(px, py, r + 3.5, 0, 7);
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(px, py, r, 0, 7);
    ctx.fillStyle = col; ctx.fill();
    ctx.font = '12px "Segoe UI",sans-serif';
    const lab = p.label + '(';
    ctx.fillStyle = col;
    const w1 = ctx.measureText(lab).width;
    let bx = px + 8, by = py - 8;
    ctx.fillText(lab, bx, by);
    const w2 = drawNumC(ctx, p.x, bx + w1, by, col);
    ctx.fillText(', ', bx + w1 + w2, by);
    const w3 = ctx.measureText(', ').width;
    drawNumC(ctx, p.y, bx + w1 + w2 + w3, by, col);
    if (hasVar) { ctx.fillStyle = '#ffd54f'; ctx.fillText('?', bx + w1 + w2 + w3 + ctx.measureText('1').width + 14, by); }
}
function drawLine(l) {
    const ctx = S.ctx, W = S.canvas.clientWidth, H = S.canvas.clientHeight;
    const col = highlight(l);
    /* 位置走浮点近似(系数含字母时取滑条值); 精确值只在文本显示 */
    const A = numApprox(l.A), B = numApprox(l.B), C = numApprox(l.C);
    let ax, ay, bx, by;
    if (Math.abs(B) < 1e-12) {
        if (Math.abs(A) < 1e-12) {
            ctx.font = '12px "Segoe UI",sans-serif';
            ctx.fillStyle = col;
            ctx.fillText(l.label + '(退化, 无法绘制)', W / 2 - 60, 20);
            return;
        }
        ax = bx = toSX(-C / A); ay = -40; by = H + 40;
    } else {
        const k = -A / B, b = -C / B;
        ax = -40; ay = toSY(k * toMX(-40) + b);
        bx = W + 40; by = toSY(k * toMX(W + 40) + b);
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = (l.width || 1.5) + ((S.sel === l || S.modeSrc === l) ? 1 : 0);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    /* 标签: 靠近屏幕中心处 */
    ctx.font = '12px "Segoe UI",sans-serif';
    const mid = (ax + bx) / 2, my = (ay + by) / 2;
    ctx.fillStyle = col;
    ctx.fillText(l.label, mid + 4, my - 6);
}

/* ==================== 7. 点击与模式执行 ==================== */
function hitTest(ev) {
    const rect = S.canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
    /* 点优先(半径 8px) */
    for (let i = S.pts.length - 1; i >= 0; i--) {
        const p = S.pts[i];
        const dx = toSX(numApprox(p.x)) - px, dy = toSY(numApprox(p.y)) - py;
        if (dx * dx + dy * dy <= 64) return p;
    }
    /* 线(到无限直线距离 < 5px) */
    for (let i = S.lines.length - 1; i >= 0; i--) {
        const l = S.lines[i];
        const mx = toMX(px), my = toMY(py);
        const den = numApprox(numMul(l.A, l.A)) + numApprox(numMul(l.B, l.B));
        if (!den) continue;
        const d = Math.abs(numApprox(numAdd(numAdd(numMul(l.A, numConst(mx)),
            numMul(l.B, numConst(my))), l.C))) / Math.sqrt(den);
        if (d * S.view.scale < 5) return l;
    }
    return null;
}
function handleClick(ev) {
    if (!S.el) return;
    const obj = hitTest(ev);
    /* 模式执行 */
    if (S.mode) {
        if (!obj) return;
        if (!S.modeSrc) {
            const need = S.mode === 'xint' ? 'ln' : (S.mode === 'sym' ? null : 'pt');
            if (need && obj.kind !== need) {
                setStatus('✗ ' + modeNeedText(S.mode) + '(当前点的是' + kindText(obj) + ')');
                return;
            }
            S.modeSrc = obj;
            setStatus(modeHint(S.mode, true));
            drawAll();
            return;
        }
        runMode(S.modeSrc, obj);
        return;
    }
    /* 普通选择: 点选; Shift+点 → 立即以它为中心/轴做对称 */
    if (ev.shiftKey && S.sel) { runMode(S.sel, obj || S.sel); return; }
    S.sel = obj;
    S.modeSrc = null;
    if (!obj) setStatus('');
    else setStatus('选中 ' + obj.label + (obj.kind === 'ln'
        ? ': ' + lineText(obj.A, obj.B, obj.C)
        : '(' + numText(obj.x) + ', ' + numText(obj.y) + ')'));
    refreshForms();
    drawAll();
}
function kindText(o) { return o.kind === 'pt' ? '点' : '线'; }
function modeNeedText(m) {
    return { sym: '第一个对象可为点或线', conn: '连线需要点',
        xint: '交点需要线', perp: '中垂需要点' }[m];
}
function runMode(a, b) {
    try {
        let msg = '';
        if (S.mode === 'sym' || a === S.sel) {
            /* 对称: 点→点/线, 线→点/线 */
            if (a.kind === 'pt') {
                const p = b.kind === 'pt'
                    ? reflectPointAboutPoint(a, b)
                    : reflectPointAboutLine(a, b);
                if (!p) throw new Error('对称中心计算失败(分母含字母/根号无法精确除)');
                const np = addPoint(p.x, p.y);
                msg = np._dup ? np.label + ' 与已有对象重合, 不重复创建'
                    : np.label + ' 是 ' + a.label + ' 关于' + kindText(b) + b.label + ' 的对称点';
            } else {
                const L = b.kind === 'pt'
                    ? reflectLineAboutPoint(a, b)
                    : reflectLineAboutLine(a, b);
                if (!L) throw new Error('对称后直线无法精确表示');
                const nl = addLine(L.A, L.B, L.C);
                msg = nl._dup ? nl.label + ' 与已有对象重合, 不重复创建'
                    : nl.label + ' 是 ' + a.label + ' 关于' + kindText(b) + b.label + ' 的对称线';
            }
        } else if (S.mode === 'conn') {
            if (a.kind !== 'pt' || b.kind !== 'pt') throw new Error('连线需要两个点');
            if (numEq(a.x, b.x) && numEq(a.y, b.y)) throw new Error('两点重合');
            const L = lineThroughPoints(a, b);
            const nl = addLine(L.A, L.B, L.C);
            msg = nl._dup ? nl.label + ' 与已有对象重合, 不重复创建'
                : nl.label + ' 是 ' + a.label + b.label + ' 的连线';
        } else if (S.mode === 'xint') {
            if (a.kind !== 'ln' || b.kind !== 'ln') throw new Error('交点需要两条线');
            if (linesParallel(a, b)) throw new Error('两线平行(或重合), 无交点, 跳过');
            const P = intersectLines(a, b);
            if (!P) throw new Error('交点无法精确表示(分母含字母/根号)');
            const np = addPoint(P.x, P.y);
            msg = np._dup ? np.label + ' 与已有对象重合, 不重复创建'
                : np.label + ' 是 ' + a.label + ' 与 ' + b.label + ' 的交点';
        } else if (S.mode === 'perp') {
            if (a.kind !== 'pt' || b.kind !== 'pt') throw new Error('中垂线需要两个点');
            const L = perpBisectorLine(a, b);
            if (!L) throw new Error('两点重合, 无法做中垂线');
            const nl = addLine(L.A, L.B, L.C);
            msg = nl._dup ? nl.label + ' 与已有对象重合, 不重复创建'
                : nl.label + ' 是 ' + a.label + b.label + ' 的中垂线';
        } else { S.mode = null; return; }
        S.mode = null; S.modeSrc = null; S.sel = null;
        paintModes();
        setStatus('✓ ' + msg);
        refreshForms();
        refreshObjList();
        drawAll();
    } catch (e) {
        setStatus('✗ ' + e.message);
    }
}

/* ==================== 8. 显隐与注册 ==================== */
function vis() {
    if (!S.el) return;
    const game = g.game;
    const show = game && game.phase === 'menu';
    S.el.style.display = show ? 'flex' : 'none';
    if (show) { sizeCanvas(); drawAll(); }
}
g.ModEngine.registerMod('point_line_sym', {
    meta: {
        name: '点线对称',
        apiVersion: 2,
        icon: 'icon.svg',
        defaultOn: false,
        desc: '数学工具: 精确输入点/线(分数/√k/字母), 坐标系滚轮缩放拖拽; 点线可对称(点/线为心或轴)、连线、交点、两点中垂线; 选中线显示五种形式, 精确计算显示分数与根号。',
    },
    patches: {
        'game._bindUI': { wrap: prev => function () {
            try { buildTool(); } catch (e) { /* 装饰异常不影响游戏 */ }
            const r = prev.apply(this, arguments);
            setTimeout(() => { try { vis(); } catch (e) {} }, 50);
            return r;
        } },
        'game._enterDeploy': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
        'game.startAI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
        'game._backToMenu': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
    },
});
})(window);
