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
/* ==================== 0b. 复数与初等函数 ====================
 * 复数用 [re, im] 二元数组; NaN 按分量传播。
 * Γ(z): Lanczos(g=7, n=9) + 反射公式 Γ(z)Γ(1−z)=π/sin(πz);
 * 阶乘 n! = Γ(n+1) —— 复数域直接成立。 */
const LANCZ = [676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7];
/* 函数名整词(须带括号调用); 未列出的多字母串按旧语义拆单字母 */
const FUNCS = { sin: 1, cos: 1, tan: 1, sinh: 1, cosh: 1, tanh: 1,
    exp: 1, ln: 1, log: 1, abs: 1, arg: 1, re: 1, im: 1, conj: 1,
    floor: 1, ceil: 1 };
function cAdd(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
function cSub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
function cMul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
function cScale(a, k) { return [a[0] * k, a[1] * k]; }
function cDiv(a, b) {
    const d = b[0] * b[0] + b[1] * b[1];
    if (!isFinite(d) || d === 0) return [NaN, NaN];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
}
function cAbs(a) { return Math.hypot(a[0], a[1]); }
function cArg(a) { return Math.atan2(a[1], a[0]); }
function cExp(a) {
    const r = Math.exp(a[0]);
    return [r * Math.cos(a[1]), r * Math.sin(a[1])];
}
function cLog(a) { return [Math.log(cAbs(a)), cArg(a)]; }   // 主值分支
function cPow(a, b) {
    if (a[0] === 0 && a[1] === 0)
        return (b[0] === 0 && b[1] === 0) ? [1, 0] : [0, 0];
    const l = cLog(a);
    return cExp([l[0] * b[0] - l[1] * b[1], l[0] * b[1] + l[1] * b[0]]);
}
function cSqrt(a) { return cPow(a, [0.5, 0]); }
function cSin(a) { return [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])]; }
function cCos(a) { return [Math.cos(a[0]) * Math.cosh(a[1]), -Math.sin(a[0]) * Math.sinh(a[1])]; }
function cTan(a) { return cDiv(cSin(a), cCos(a)); }
function cSinh(a) { return [Math.sinh(a[0]) * Math.cos(a[1]), Math.cosh(a[0]) * Math.sin(a[1])]; }
function cCosh(a) { return [Math.cosh(a[0]) * Math.cos(a[1]), Math.sinh(a[0]) * Math.sin(a[1])]; }
function cTanh(a) { return cDiv(cSinh(a), cCosh(a)); }
function cConj(a) { return [a[0], -a[1]]; }
function cGamma(a) {
    if (!(isFinite(a[0]) && isFinite(a[1]))) return [NaN, NaN];
    if (a[0] < 0.5) {
        /* 反射公式: Γ(z) = π / (sin(πz)·Γ(1−z)) */
        const den = cMul(cSin(cScale(a, Math.PI)), cGamma(cSub([1, 0], a)));
        return cDiv([Math.PI, 0], den);
    }
    const z = cSub(a, [1, 0]);
    let x = [0.99999999999980993, 0];
    for (let i = 0; i < 8; i++)
        x = cAdd(x, cDiv([LANCZ[i], 0], cAdd(z, [i + 1, 0])));
    const t = cAdd(z, [7.5, 0]);
    /* √(2π) · t^(z+0.5) · e^(−t) · x */
    const l = cLog(t);
    return cScale(cMul(cExp(cSub(cMul(cAdd(z, [0.5, 0]), l), t)), x),
        Math.sqrt(2 * Math.PI));
}
function cFact(a) { return cGamma(cAdd(a, [1, 0])); }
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
/* 有理数 → 竖式分数 HTML / 纯文本(小数模式: 精确小数或 6 位有效) */
function decText(x) {
    let d = x.d, term = true;
    while (d > 1n) {
        if (d % 2n === 0n) d /= 2n;
        else if (d % 5n === 0n) d /= 5n;
        else { term = false; break; }
    }
    if (term) {
        const neg = x.n < 0n;
        const n = neg ? -x.n : x.n;
        const ip = n / x.d, rem = n % x.d;
        let s = ip.toString();
        if (rem) {
            let frac = '', r = rem, guard = 20;
            while (r && guard--) {
                r *= 10n;
                frac += (r / x.d).toString();
                r %= x.d;
            }
            s += '.' + frac;
        }
        return (neg ? '-' : '') + s;
    }
    const v = Number(x.n) / Number(x.d);
    const r = Number(v.toPrecision(6));
    return String(Object.is(r, -0) ? 0 : r);
}
function rHTML(x) {
    if (S && !S.frac) return decText(x);
    if (x.d === 1n) return x.n.toString();
    let s = '';
    if (x.n < 0n) { s += '−'; x = R(-x.n, x.d); }
    return s + '<span class="pl-frac"><span>' + x.n.toString() +
        '</span><span>' + x.d.toString() + '</span></span>';
}
function rText(x) {
    if (S && !S.frac) return decText(x);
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
        const base = k.replace(/\^2$/, '');
        let val = 1;
        for (const ch of base) {
            if (ch === 'π') val *= Math.PI;
            else if (ch === 'e') val *= Math.E;
            else {
                const sv = S && S.vars && S.vars[ch];
                val *= sv ? sv.val : 0;
            }
        }
        if (/\^2$/.test(k)) val *= val;
        x += Number(n.v[k].n) / Number(n.v[k].d) * val;
    }
    return x;
}
/* 是否有字母项(字母点画在可定位处时打 "?" 标记);
 * π/e 是常数符号, 不算未知变量 */
function numHasVar(n) {
    return Object.keys(n.v).some(k => {
        const base = k.replace(/\^2$/, '');
        return base.split('').some(ch => ch !== 'π' && ch !== 'e');
    });
}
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
/* 输入归一化: Unicode 减号/全角运算符/上标 → ASCII(粘贴外部式子也能解) */
function normalizeInput(s) {
    return s.replace(/−/g, '-').replace(/－/g, '-').replace(/＋/g, '+')
        .replace(/×/g, '*').replace(/÷/g, '/').replace(/＝/g, '=')
        .replace(/，/g, ',').replace(/（/g, '(').replace(/）/g, ')')
        .replace(/²/g, '^2').replace(/³/g, '^3').replace(/∕/g, '/');
}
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
            /* 词法: 已知函数/常数为整词, 未知串拆回单字母(ab = a·b 旧语义) */
            let j = i, w = '';
            while (j < src.length && ((src[j] >= 'a' && src[j] <= 'z')
                || (src[j] >= 'A' && src[j] <= 'Z'))) {
                w += src[j].toLowerCase(); j++;
            }
            if (w === 'sqrt') toks.push({ t: 'sqrt' });
            else if (w === 'pi') toks.push({ t: 'id', v: 'pi' });
            else if (w === 'gamma') toks.push({ t: 'fn', v: 'gamma' });
            else if (FUNCS[w]) toks.push({ t: 'fn', v: w });
            else if (w.length > 1) { for (const c of w) toks.push({ t: 'id', v: c }); }
            else toks.push({ t: 'id', v: w });
            i = j; continue;
        }
        if (ch === '√') { toks.push({ t: 'sqrt' }); i++; continue; }
        if (ch === 'Γ') { toks.push({ t: 'fn', v: 'gamma' }); i++; continue; }
        if (ch === 'π') { toks.push({ t: 'id', v: 'pi' }); i++; continue; }
        if ('+-*/=,()^!'.indexOf(ch) >= 0) { toks.push({ t: ch }); i++; continue; }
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
        let f = parsePow();
        while (true) {
            const p = peek();
            if (p && (p.t === '*' || p.t === '/')) {
                const op = next().t;
                const t2 = parsePow();
                if (op === '*') f = formMul(f, t2);
                else f = formDiv(f, t2);
                if (!f) return null;
            } else if (p && (p.t === 'num' || p.t === 'id' || p.t === 'sqrt' || p.t === '(')) {
                /* 隐式乘法: 2x, x(1+y), 2√3 */
                const t2 = parsePow();
                f = formMul(f, t2);
                if (!f) return null;
            } else break;
        }
        return f;
    }
    function parsePow() {
        const b = parseUnary();
        if (!b) return null;
        if (peek() && peek().t === '^') {
            next();
            const e = parsePow();   // 右结合
            if (!e) return null;
            return formPow(b, e);
        }
        return b;
    }
    function parseUnary() {
        const p = peek();
        if (!p) return null;
        if (p.t === '+' || p.t === '-') {
            next();
            const f = parseUnary();
            return p.t === '-' ? formNeg(f) : f;
        }
        return parseFactor();
    }
    function parseFactor() {
        const p = peek();
        if (!p) return null;
        if (p.t === '(') {
            next();
            const f = parseExpr();
            if (!peek() || peek().t !== ')') return null;
            next();
            return f;
        }
        if (p.t === 'sqrt') {
            next();
            /* √ 后跟数字或 (任意常数表达式), 统一精确开方 */
            const q = peek();
            if (!q) return null;
            if (q.t === '(') {
                next();
                const inner = parseExpr();
                if (!peek() || peek().t !== ')') return null;
                next();
                return formSqrt(inner);
            }
            if (q.t === 'num') {
                next();
                const r = numToR(q.v);
                if (rSign(r) < 0) return null;
                return formSqrt({ x: numZero(), y: numZero(),
                    c: { r, s: {}, v: {} } });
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
            if (p.v === 'e') return { x: numZero(), y: numZero(),
                c: { r: R(0n, 1n), s: {}, v: { 'e': R(1n, 1n) } } };
            if (p.v === 'pi') return { x: numZero(), y: numZero(),
                c: { r: R(0n, 1n), s: {}, v: { 'π': R(1n, 1n) } } };
            return { x: numZero(), y: numZero(),
                c: { r: R(0n, 1n), s: {}, v: { [p.v]: R(1n, 1n) } } };
        }
        return null;
    }
    const f = parseExpr();
    if (!f || pos !== toks.length) return null;
    return f;
}
/* 常数开方: √(p/q) = √(p·q)/q (p,q>0 BigInt); 字母/根号嵌套不支持 */
function formSqrt(f) {
    if (!f || !numIsZero(f.x) || !numIsZero(f.y)) return null;
    const c = f.c;
    if (Object.keys(c.s).length ||
        Object.keys(c.v).some(k => !rIsZero(c.v[k]))) return null;
    const p = c.r.n, q = c.r.d;
    if (rSign(c.r) < 0) return null;
    if (p === 0n) return { x: numZero(), y: numZero(), c: numZero() };
    const pq = Number(p * q);
    if (!Number.isSafeInteger(pq)) return null;
    const [cf, sf] = canonSqrt(pq);
    const coef = R(BigInt(cf), q);
    if (sf === 1) return { x: numZero(), y: numZero(), c: { r: coef, s: {}, v: {} } };
    return { x: numZero(), y: numZero(),
        c: { r: R(0n, 1n), s: { [sf]: coef }, v: {} } };
}
/* 常数幂: 整数指数直接乘(|n|≤8); 半指数 n/2 → √(b^n); 其余不支持 */
function formPow(b, e) {
    if (!b || !e || !numIsZero(e.x) || !numIsZero(e.y)) return null;
    if (!numIsZero(b.x) || !numIsZero(b.y)) return null;   // 底须常数式
    const c = e.c;
    if (Object.keys(c.s).length ||
        Object.keys(c.v).some(k => !rIsZero(c.v[k]))) return null;
    const p = c.r.n, q = c.r.d;
    const ipow = (base, n) => {
        let acc = base;
        for (let i = 1; i < n; i++) {
            acc = formMul(acc, base);
            if (!acc) return null;
        }
        return acc;
    };
    if (q === 1n) {
        const n = Number(p);
        if (!Number.isFinite(n) || Math.abs(n) > 8) return null;
        if (n === 0) return { x: numZero(), y: numZero(), c: numConst(1) };
        const acc = ipow(b, Math.abs(n));
        if (!acc) return null;
        return n < 0
            ? formDiv({ x: numZero(), y: numZero(), c: numConst(1) }, acc)
            : acc;
    }
    if (q === 2n) {
        const n = Number(p);
        if (!Number.isFinite(n) || n < 0 || n > 8) return null;
        const acc = n === 0
            ? { x: numZero(), y: numZero(), c: numConst(1) } : ipow(b, n);
        if (!acc) return null;
        return formSqrt(acc);
    }
    return null;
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

/* ==================== 2b. 通用方程解析(复数域) ====================
 * 文法与点/线相同, 另支持: ^ 幂(右结合)、后缀阶乘 !、初等函数
 * sin/cos/tan/sinh/cosh/tanh/exp/ln/log/sqrt/abs/arg/re/im/conj、
 * Γ(gamma)、常数 π(pi)/e、虚数单位 i、复变量 z=x+iy。
 * 求值闭包统一为复数: f(x, y, V) → [re, im] (V=滑条当前值)。
 * 实数模式画 {re=0}; 复数模式画零集 {re=0} ∩ {im=0}。
 * 返回 { f, vars:[字母], src, fkey } 或 null(无法解析) */
function parseCurveInput(src) {
    src = src.trim();
    if (src.indexOf('=') < 0) return null;
    let toks;
    try { toks = tokenize(src); } catch (e) { return null; }
    let pos = 0;
    const peek = () => toks[pos];
    const next = () => toks[pos++];
    const vars = new Set();
    let hasXY = false;
    let zUsed = false, xyUsed = false, nonAnalytic = false;
    function applyFn(name, inner) {
        const M = { sin: cSin, cos: cCos, tan: cTan, sinh: cSinh,
            cosh: cCosh, tanh: cTanh, exp: cExp, sqrt: cSqrt,
            ln: cLog, log: cLog, gamma: cGamma };
        if (name === 'abs') {
            nonAnalytic = true;
            return (x, y, V) => { const v = inner(x, y, V); return [cAbs(v), 0]; };
        }
        if (name === 'arg') {
            nonAnalytic = true;
            return (x, y, V) => { const v = inner(x, y, V); return [cArg(v), 0]; };
        }
        if (name === 're') {
            nonAnalytic = true;
            return (x, y, V) => [inner(x, y, V)[0], 0];
        }
        if (name === 'im') {
            nonAnalytic = true;
            return (x, y, V) => [inner(x, y, V)[1], 0];
        }
        if (name === 'conj') {
            nonAnalytic = true;
            return (x, y, V) => cConj(inner(x, y, V));
        }
        if (name === 'floor' || name === 'ceil') {
            nonAnalytic = true;
            const g = Math[name];
            /* 只对实数有定义; 虚部非 0 → NaN(同除 0 不管) */
            return (x, y, V) => {
                const v = inner(x, y, V);
                if (!isFinite(v[0]) || !isFinite(v[1]) || v[1] !== 0)
                    return [NaN, NaN];
                return [g(v[0]), 0];
            };
        }
        const f = M[name];
        if (!f) return null;
        return (x, y, V) => f(inner(x, y, V));
    }
    function parseExpr() {
        let f = parseTerm();
        if (!f) return null;
        while (peek() && (peek().t === '+' || peek().t === '-')) {
            const op = next().t;
            const t2 = parseTerm();
            if (!t2) return null;
            const l = f, r = t2;
            f = op === '+' ? (x, y, V) => cAdd(l(x, y, V), r(x, y, V))
                : (x, y, V) => cSub(l(x, y, V), r(x, y, V));
        }
        return f;
    }
    function parseTerm() {
        let f = parsePow();
        if (!f) return null;
        while (true) {
            const p = peek();
            if (p && (p.t === '*' || p.t === '/')) {
                const op = next().t;
                const t2 = parsePow();
                if (!t2) return null;
                const l = f, r = t2;
                f = op === '*' ? (x, y, V) => cMul(l(x, y, V), r(x, y, V))
                    : (x, y, V) => cDiv(l(x, y, V), r(x, y, V));
            } else if (p && (p.t === 'num' || p.t === 'id' || p.t === 'sqrt'
                || p.t === 'fn' || p.t === '(')) {
                /* 隐式乘法: 2x, 3(x+1), 2sin(x) */
                const t2 = parsePow();
                if (!t2) return null;
                const l = f, r = t2;
                f = (x, y, V) => cMul(l(x, y, V), r(x, y, V));
            } else break;
        }
        return f;
    }
    function parsePow() {
        const b = parseUnary();
        if (!b) return null;
        if (peek() && peek().t === '^') {
            next();
            const e = parsePow();   // 右结合: 2^3^2 = 2^9
            if (!e) return null;
            return (x, y, V) => cPow(b(x, y, V), e(x, y, V));
        }
        return b;
    }
    function parseUnary() {
        const p = peek();
        if (p && (p.t === '+' || p.t === '-')) {
            next();
            const f = parseUnary();
            if (!f) return null;
            return p.t === '-' ? (x, y, V) => cScale(f(x, y, V), -1) : f;
        }
        return parsePostfix();
    }
    function parsePostfix() {
        let f = parseAtom();
        if (!f) return null;
        while (peek() && peek().t === '!') {
            next();
            const g = f;
            f = (x, y, V) => cFact(g(x, y, V));
        }
        return f;
    }
    function parseAtom() {
        const p = peek();
        if (!p) return null;
        if (p.t === 'fn') {
            next();
            if (!peek() || peek().t !== '(') return null;
            next();
            const inner = parseExpr();
            if (!peek() || peek().t !== ')') return null;
            next();
            return applyFn(p.v, inner);
        }
        if (p.t === 'sqrt') {
            next();
            const q = peek();
            if (q && q.t === '(') {
                next();
                const inner = parseExpr();
                if (!peek() || peek().t !== ')') return null;
                next();
                return (x, y, V) => cSqrt(inner(x, y, V));
            }
            if (q && q.t === 'num') {
                next();
                const k = parseFloat(q.v);
                return (x, y, V) => [Math.sqrt(k), 0];
            }
            return null;
        }
        if (p.t === '(') {
            next();
            const f = parseExpr();
            if (!peek() || peek().t !== ')') return null;
            next();
            return f;
        }
        if (p.t === 'num') {
            next();
            const k = parseFloat(p.v);
            return (x, y, V) => [k, 0];
        }
        if (p.t === 'id') {
            next();
            if (p.v === 'x') { hasXY = true; xyUsed = true; return (x, y, V) => [x, 0]; }
            if (p.v === 'y') { hasXY = true; xyUsed = true; return (x, y, V) => [y, 0]; }
            if (p.v === 'z') { hasXY = true; zUsed = true; return (x, y, V) => [x, y]; }
            if (p.v === 'i') return (x, y, V) => [0, 1];
            if (p.v === 'e') return (x, y, V) => [Math.E, 0];
            if (p.v === 'pi') return (x, y, V) => [Math.PI, 0];
            vars.add(p.v);
            return (x, y, V) => [(V && V[p.v]) || 0, 0];
        }
        return null;
    }
    const lhs = parseExpr();
    if (!lhs || !peek() || peek().t !== '=') return null;
    next();
    const rhs = parseExpr();
    if (!rhs || pos !== toks.length || !hasXY) return null;
    /* 规范化去重键: 去空白小写, 等号两侧交换取字典序小者 */
    const norm = s => s.replace(/\s+/g, '').toLowerCase();
    const eq = src.indexOf('=');
    const k1 = norm(src.slice(0, eq)) + '=' + norm(src.slice(eq + 1));
    const k2 = norm(src.slice(eq + 1)) + '=' + norm(src.slice(0, eq));
    return { f: (x, y, V) => cSub(lhs(x, y, V), rhs(x, y, V)),
        vars: [...vars], src, fkey: k1 < k2 ? k1 : k2,
        zOnly: zUsed && !xyUsed && !nonAnalytic };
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
    pts: [], lines: [], cvs: [],   // 对象: {kind:'pt'|'ln'|'cv', id, label, color, ...}
    sel: null,                   // 当前选中对象
    mode: null,                  // 'sym'|'conn'|'xint'|'perp'
    modeSrc: null,               // 模式已选第一个对象
    ptSeq: 0, lnSeq: 0, cvSeq: 0,
    vars: {},                    // 字母 → {val, min, max}(滑条运行时取值)
    cmplx: false,                // false=实数(直角坐标) true=复数(复平面)
    frac: true,                  // true=分数显示 false=小数显示(非整数有理数)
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
/* 新字母 → 建滑条(默认 1, 范围 -10..10); π/e 为常数符号不建 */
function registerVarNames(names) {
    let added = false;
    for (const name of names) {
        if (name === 'π' || name === 'e') continue;
        if (!S.vars[name]) {
            S.vars[name] = { val: 1, min: -10, max: 10 };
            added = true;
        }
    }
    if (added && Object.keys(S.vars).length) refreshVarPanel();
}
function registerVars(nums) {
    registerVarNames(collectVarNames(nums));
}
/* 清理已无任何对象使用的滑条(删除物体后调用) */
function pruneVars() {
    const used = new Set();
    for (const p of S.pts)
        for (const n of collectVarNames([p.x, p.y])) used.add(n);
    for (const l of S.lines)
        for (const n of collectVarNames([l.A, l.B, l.C])) used.add(n);
    for (const c of S.cvs)
        for (const n of (c.vars || [])) used.add(n);
    let removed = false;
    for (const k of Object.keys(S.vars))
        if (!used.has(k)) { delete S.vars[k]; removed = true; }
    if (removed) refreshVarPanel();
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
function nextCvLabel() { S.cvSeq++; return 'C' + S.cvSeq; }
/* 滑条当前值映射(曲线求值用) */
function curVars() {
    const V = {};
    for (const k in S.vars) V[k] = S.vars[k].val;
    return V;
}
/* 曲线求值闭包(复数, 异常/非有限 → NaN 分量) */
function curveFn(c) {
    return (x, y) => {
        try {
            const v = c.f(x, y, curVars());
            return [isFinite(v[0]) ? v[0] : NaN, isFinite(v[1]) ? v[1] : NaN];
        } catch (e) { return [NaN, NaN]; }
    };
}
function addCurve(c) {
    const dup = S.cvs.find(v => v.fkey === c.fkey);
    if (dup) { dup._dup = true; return dup; }
    const v = { kind: 'cv', id: 'cv' + S.cvSeq, label: nextCvLabel(),
        src: c.src, f: c.f, fkey: c.fkey, vars: c.vars.slice(),
        zOnly: !!c.zOnly,
        color: PALETTE[(S.cvs.length + 6) % PALETTE.length], width: 1.5 };
    S.cvs.push(v);
    registerVarNames(c.vars);
    refreshObjList();
    return v;
}
/* 曲线关于点/线对称 —— 直接复合现成对称公式, 不做数值求解:
 * 点(a,b): (x,y) → (2a−x, 2b−y), 新方程 f(2a−x, 2b−y)=0
 * 线 Ax+By+C=0: 对称映射 x'=x−2A·d, y'=y−2B·d,
 *   其中 d=(Ax+By+C)/(A²+B²) → 新方程 f(x', y')=0 */
function reflectCurve(c, center) {
    if (center.kind === 'pt') {
        const ax = numApprox(center.x), ay = numApprox(center.y);
        if (!isFinite(ax) || !isFinite(ay)) return null;
        return { src: c.src + ' 关于点' + center.label + ' 的对称像',
            vars: c.vars.slice(),
            fkey: 'sym|pt|' + center.label + '|' + c.fkey,
            f: (x, y, V) => c.f(2 * ax - x, 2 * ay - y, V) };
    }
    if (center.kind !== 'ln') return null;
    const A = numApprox(center.A), B = numApprox(center.B), C = numApprox(center.C);
    if (!isFinite(A) || !isFinite(B) || !isFinite(C) || (A === 0 && B === 0))
        return null;
    const den = A * A + B * B;
    return { src: c.src + ' 关于线' + center.label + ' 的对称像',
        vars: c.vars.slice(),
        fkey: 'sym|ln|' + center.label + '|' + c.fkey,
        f: (x, y, V) => {
            const t = (A * x + B * y + C) / den;
            return c.f(x - 2 * A * t, y - 2 * B * t, V);
        } };
}
function clearAll() {
    S.pts = []; S.lines = []; S.cvs = [];
    S.ptSeq = 0; S.lnSeq = 0; S.cvSeq = 0;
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
        + 'border-radius:6px;font-size:14px;" placeholder="1,2 / y=x+1 / x^2+y^2=25">'
        + '<button id="plsymSubmit" style="padding:7px 14px;background:#2c6e8f;'
        + 'color:#fff;border:none;border-radius:6px;cursor:pointer;'
        + 'font-size:14px;">提交</button></div>'
        + '<div style="font-size:11px;color:#7d95ad;line-height:1.6;">'
        + '点: 1,2 / (1,2) / 1/2,√3 / a,b<br>线: y=x+1 / 2x-y=3 / x/2+y/3=1<br>'
        + '小数自动转分数; 支持 √k 与单字母<br>'
        + '字母自动创建滑条, 拖动即时更新图形<br>'
        + '支持初等函数 sin/cos/tan/exp/ln/abs/Γ(gamma) 与阶乘 n!, '
        + '如 y=5!/x、y=Γ(x)、z^2=1(复数模式)<br>'
        + '点选中后按 对称/连线/交点/中垂, 或按住 Shift 直接点第二个对象</div>'
        + '<div style="display:flex;gap:6px;flex-wrap:wrap;">'
        + '<button class="plMode" data-m="sym" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">对称</button>'
        + '<button class="plMode" data-m="conn" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">连线</button>'
        + '<button class="plMode" data-m="xint" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">交点</button>'
        + '<button class="plMode" data-m="perp" style="padding:6px 10px;background:#12253a;color:#8fc7ff;border:1px solid #3a5570;border-radius:6px;cursor:pointer;">中垂</button>'
        + '<button id="plsymClear" style="padding:6px 10px;background:#3a2328;color:#e89aa4;border:1px solid #7a4450;border-radius:6px;cursor:pointer;">清空</button>'
        + '<button id="plsymDel" style="padding:6px 10px;background:#3a2328;color:#e89aa4;border:1px solid #7a4450;border-radius:6px;cursor:pointer;">删除</button>'
        + '<button id="plsymCM" style="padding:6px 10px;background:#123a2a;color:#8fe0b0;border:1px solid #3a7055;border-radius:6px;cursor:pointer;">实数</button>'
        + '<button id="plsymFR" style="padding:6px 10px;background:#3a2a12;color:#e0c78f;border:1px solid #705a3a;border-radius:6px;cursor:pointer;">分数</button></div>'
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
    setStatus('输入点/线/方程后点 提交(复数模式见按钮切换)');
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
        return escHtml(o.label) + (S.cmplx
            ? ': z=' + cplxPlain(o.x, o.y)
            : '(' + numText(o.x) + ', ' + numText(o.y) + ')');
    if (o.kind === 'cv')
        return escHtml(o.label) + ': ' + escHtml(o.src);
    return escHtml(o.label) + ': ' + lineText(o.A, o.B, o.C);
}
/* 对象详情 HTML(点=坐标双形式; 线=各种形式; 曲线=方程+变量) */
function objDetailHTML(o) {
    if (o.kind === 'pt')
        return S.cmplx
            ? '<div>z = ' + cplxText(o.x, o.y) + '</div>'
                + '<div>= (' + numHTML(o.x) + ', ' + numHTML(o.y) + ')</div>'
            : '<div>x = ' + numHTML(o.x) + '</div>'
                + '<div>y = ' + numHTML(o.y) + '</div>';
    if (o.kind === 'cv')
        return '<div>方程: ' + escHtml(o.src) + '</div>'
            + (o._cxWarn && !S.cmplx
                ? '<div style="color:#e8b96a;">复数值方程 — 请切换到复数模式</div>'
                : '')
            + (o.vars && o.vars.length
                ? '<div style="color:#9fb4c9;">字母变量: ' + o.vars.join(', ')
                    + '(左栏滑条可调)</div>' : '');
    return lineForms(o).map(f => f.gray
        ? '<div style="color:#4a5d72;">' + f.name + ': <span style="opacity:.85;">' + f.gray + '</span></div>'
        : '<div>' + f.name + ': ' + f.html + '</div>').join('');
}
function refreshObjList() {
    const box = document.getElementById('plsymObjList');
    if (!box) return;
    box.innerHTML = '';
    const all = S.pts.concat(S.lines, S.cvs);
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
                    if (!modeAccept(S.mode, o.kind)) {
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
        + kindText(o) + ' ' + escHtml(o.label) + '</b>'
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
        if (t) t.textContent = kindText(o) + ' ' + v;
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
        + 'margin-bottom:4px;">' + kindText(o) + ' ' + o.label
        + '</div>' + objDetailHTML(o);
    box.style.display = 'block';
}
function hideHover() {
    const box = document.getElementById('plsymHover');
    if (box) box.style.display = 'none';
}
/* ---------- 复制 / 删除 / 小工具 ---------- */
/* 复数点输入: "a+bi"(顶层项分割, 系数可为精确表达式如 √2i) → {x,y} */
function parseCplxPoint(src) {
    src = src.trim();
    if (!src || src.indexOf(',') >= 0 || src.indexOf('i') < 0) return null;
    const terms = [];
    let depth = 0, cur = '', sign = 1;
    for (let k = 0; k < src.length; k++) {
        const ch = src[k];
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if ((ch === '+' || ch === '-') && depth === 0 && cur.trim() !== '') {
            terms.push({ s: sign, b: cur.trim() });
            cur = '';
            sign = ch === '-' ? -1 : 1;
        } else if ((ch === '+' || ch === '-') && depth === 0 && cur.trim() === '') {
            if (ch === '-') sign = -sign;
        } else cur += ch;
    }
    terms.push({ s: sign, b: cur.trim() });
    let re = numZero(), im = numZero();
    for (const t of terms) {
        if (!t.b) return null;
        if (t.b === 'i') { im = numAdd(im, numConst(t.s)); continue; }
        if (t.b.endsWith('i')) {
            const coef = t.b.slice(0, -1).replace(/\*+$/, '').trim() || '1';
            const f = parseForm(tokenize(coef));
            if (!f || !numIsZero(f.x) || !numIsZero(f.y)) return null;
            im = numAdd(im, numMul(f.c, numConst(t.s)));
            continue;
        }
        const f = parseForm(tokenize(t.b));
        if (!f || !numIsZero(f.x) || !numIsZero(f.y)) return null;
        re = numAdd(re, numMul(f.c, numConst(t.s)));
    }
    return { x: re, y: im };
}
/* 复数点文本 a+bi(HTML/纯文本; im=0 时只 a);
 * 虚部含字母项时写 b*i(避免 bi 被误读/复制后语义歧义) */
function cplxSuffix(y) {
    const hasLetter = Object.keys(y.v || {})
        .some(k => !rIsZero(y.v[k]));
    return hasLetter ? '*i' : 'i';
}
function cplxText(x, y) {
    if (numIsZero(y)) return numHTML(x);
    const sg = numSign(y);
    return numHTML(x) + (sg < 0 ? ' − ' : ' + ')
        + numHTML(sg < 0 ? rNeg2(y) : y) + cplxSuffix(y);
}
function cplxPlain(x, y) {
    if (numIsZero(y)) return numText(x);
    const sg = numSign(y);
    return numText(x) + (sg < 0 ? '-' : '+')
        + numText(sg < 0 ? rNeg2(y) : y) + cplxSuffix(y);
}
function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/* 物体的表达式(复制用; 复数模式点= a+bi) */
function objFormula(o) {
    if (o.kind === 'pt')
        return S.cmplx ? cplxPlain(o.x, o.y)
            : o.label + '(' + numText(o.x) + ', ' + numText(o.y) + ')';
    if (o.kind === 'cv') return o.src;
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
    const txt = objFormula(o).replace(/\s+/g, '').replace(/−/g, '-');
    copyText(txt).then(okk => {
        setStatus(okk ? '✓ 已复制: ' + txt : '✗ 复制失败(浏览器限制)');
    });
}
/* 删除物体(点/线/曲线), 清理选中/操作源/面板 */
function removeObject(o) {
    let i = S.pts.indexOf(o);
    if (i >= 0) S.pts.splice(i, 1);
    i = S.lines.indexOf(o);
    if (i >= 0) S.lines.splice(i, 1);
    i = S.cvs.indexOf(o);
    if (i >= 0) S.cvs.splice(i, 1);
    pruneVars();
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
        const src = normalizeInput(inp.value.replace(/\s+/g, ''));
        if (!src) return;
        try {
            const hasEq = src.indexOf('=') >= 0;
            const looksXY = /[xy]/i.test(src.replace(/sqrt/g, ''));
            let handled = false;
            if (hasEq && looksXY) {
                try {
                    const L = parseLineInput(src);
                    const l = addLine(L.A, L.B, L.C);
                    setStatus(l._dup ? '线 ' + l.label + ' 已存在(完全重合), 不重复创建'
                        : '已加线 ' + l.label + ': ' + lineText(l.A, l.B, l.C));
                    handled = true;
                } catch (e1) { /* 非一次方程 → 落到曲线解析 */ }
            }
            if (!handled && hasEq) {
                const cvp = parseCurveInput(src);
                if (!cvp)
                    throw new Error('无法解析方程(支持 + - * / ^ 括号 √ 函数与字母, 须含 x、y 或 z)');
                const c = addCurve(cvp);
                setStatus(c._dup ? '曲线 ' + c.label + ' 已存在(同方程), 不重复创建'
                    : '已加曲线 ' + c.label + ': ' + c.src);
            } else if (!handled) {
                let P = S.cmplx ? parseCplxPoint(src) : null;
                if (!P && S.cmplx && src.indexOf(',') < 0) {
                    /* 复数模式: 单独一个数就是一个点(z = 该数 + 0i);
                     * a,b / (a,b) 对仍走 parsePointInput(要求均为实数) */
                    let t = src.trim();
                    if (t.startsWith('(') && t.endsWith(')'))
                        t = t.slice(1, -1).trim();
                    try {
                        const f = parseForm(tokenize(t));
                        if (f && numIsZero(f.x) && numIsZero(f.y))
                            P = { x: f.c, y: numZero() };
                    } catch (e2) { P = null; }
                }
                if (!P) P = parsePointInput(src);
                const p = addPoint(P.x, P.y);
                setStatus(p._dup ? '点 ' + p.label + ' 已存在(同位置), 不重复创建'
                    : S.cmplx ? '已加点 ' + p.label + ': z=' + cplxPlain(P.x, P.y)
                        : '已加点 ' + p.label + '(' + numText(P.x) + ', '
                            + numText(P.y) + ')');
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
    root.querySelector('#plsymFR').onclick = () => {
        S.frac = !S.frac;
        const fb = root.querySelector('#plsymFR');
        if (fb) fb.textContent = S.frac ? '分数' : '小数';
        refreshObjList();
        refreshForms();
        drawAll();
    };
    /* 输入框提示随模式切换 */
    const setPh = () => {
        inp.placeholder = S.cmplx
            ? '1+2i / z^2=1 / abs(z)=1' : '1,2 / y=x+1 / x^2+y^2=25';
    };
    setPh();
    root.querySelector('#plsymCM').onclick = () => {
        S.cmplx = !S.cmplx;
        const cm = root.querySelector('#plsymCM');
        if (cm) cm.textContent = S.cmplx ? '复数' : '实数';
        setPh();
        refreshObjList();
        drawAll();
        setStatus(S.cmplx
            ? '复数模式: 复平面(横 Re, 纵 Im); 支持初等函数/Γ(n)/阶乘 n!/z/i/π'
            : '实数模式: 直角坐标系');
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
    const first = { sym: '对象', conn: '第一个点', xint: '第一条线或曲线', perp: '第一个点' };
    const second = { sym: '对称中心/轴(点或线)', conn: '第二个点', xint: '第二条线或曲线', perp: '第二个点' };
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
            if (r.d === 1n || (S && !S.frac)) {
                const t = r.d === 1n ? r.n.toString() : decText(r);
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
    let step = mag, mSel = 1;
    for (const mm of [1, 2, 5, 10]) if (mm * mag >= raw) { step = mm * mag; mSel = mm; break; }
    /* step 的精确有理(mSel×10^k10) → 网格值标签永远显示标准确值 */
    const k10 = Math.floor(Math.log10(raw));
    const stepR = k10 >= 0
        ? { r: R(BigInt(mSel) * 10n ** BigInt(k10), 1n), s: {}, v: {} }
        : { r: R(BigInt(mSel), 10n ** BigInt(-k10)), s: {}, v: {} };
    const gridTxt = n => {
        if (n === 0) return '';
        return rText({ n: BigInt(n) * stepR.r.n, d: stepR.r.d });
    };
    const x0 = Math.floor(toMX(0) / step) * step;
    const x1 = toMX(W);
    const y0 = Math.floor(toMY(H) / step) * step;
    const y1 = toMY(0);
    ctx.lineWidth = 1;
    ctx.font = '10px "Segoe UI",sans-serif';
    for (let x = x0; x <= x1; x += step) {
        const sx = toSX(x);
        ctx.strokeStyle = Math.abs(x) < step / 2 ? '#3a5570' : '#15243a';
        ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
        const n = Math.round(x / step);
        if (n !== 0) {
            ctx.fillStyle = '#5f7891';
            ctx.fillText(gridTxt(n), sx + 2, toSY(0) + 12);
        }
    }
    for (let y = y0; y <= y1; y += step) {
        const sy = toSY(y);
        ctx.strokeStyle = Math.abs(y) < step / 2 ? '#3a5570' : '#15243a';
        ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
        const n = Math.round(y / step);
        if (n !== 0) {
            ctx.fillStyle = '#5f7891';
            ctx.fillText(gridTxt(n), toSX(0) + 2, sy - 3);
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
    ctx.fillText(S.cmplx ? 'Re' : 'x', W - 14, oy - 8);
    ctx.fillText(S.cmplx ? 'Im' : 'y', ox + 8, 14);
    /* 线 */
    for (const l of S.lines) drawLine(l);
    /* 曲线(marching squares 折线) */
    for (const c of S.cvs) drawCurve(c);
    /* 点(后画, 压在线上) */
    for (const p of S.pts) drawPoint(p);
}
function highlight(o) {
    if (S.sel === o || S.modeSrc === o) return '#ffffff';
    return o.color;
}
/* ==================== 6b. 隐式曲线绘制与数值求交 ====================
 * marching squares: 屏幕网格步长 6px 采样 f, 符号变化处线性插值出边;
 * 边缓存按 视口/缩放/滑条值 失效。 */
function curveSig() {
    const vv = [];
    for (const k in S.vars) vv.push(k + '=' + S.vars[k].val);
    return vv.join(',');
}
/* 世界网格采样参数: 原点量化到步长并外扩 35% ——
 * 平移不超过余量时 (x0,y0) 不变 → 缓存命中, 拖拽不重采样 */
function worldGrid() {
    const cv = S.canvas, W = cv.clientWidth, H = cv.clientHeight;
    const scale = S.view.scale, wstep = 6 / scale;
    const mgx = W / scale * 0.35, mgy = H / scale * 0.35;
    const x0 = Math.floor((toMX(0) - mgx) / wstep) * wstep;
    const y0 = Math.floor((toMY(H) - mgy) / wstep) * wstep;
    const nx = Math.ceil((W / scale + 2 * mgx) / wstep) + 1;
    const ny = Math.ceil((H / scale + 2 * mgy) / wstep) + 1;
    return { wstep, x0, y0, nx, ny };
}
/* z-only 解析方程直接解根: 粗扫 |f| 局部极小 + Newton 迭代(数值导数)。
 * 根与视口无关 → 缓存只随滑条失效, 平移缩放零重算, 不再逐点试 */
function curveRoots(c) {
    const cv = S.canvas, W = cv.clientWidth, H = cv.clientHeight;
    const scale = S.view.scale, st = 12 / scale;
    /* 缓存键含量化视口中心: 拖拽(中心移动 < 1/4 扫描步长×4)保持命中,
     * 大幅平移才重扫 */
    const qcx = Math.round(toMX(W / 2) / (st * 4));
    const qcy = Math.round(toMY(H / 2) / (st * 4));
    const sig = 'R|' + curveSig() + '|' + qcx + ',' + qcy;
    if (c._roots && c._rootSig === sig) return c._roots;
    const fn = curveFn(c);
    const mgx = W / scale + st * 4, mgy = H / scale + st * 4;
    const x0 = toMX(0) - mgx, y0 = toMY(H) - mgy;
    const nx = Math.ceil(2 * mgx / st), ny = Math.ceil(2 * mgy / st);
    const M = new Float64Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j++) {
        const wy = y0 + j * st;
        for (let i = 0; i <= nx; i++) {
            const v = fn(x0 + i * st, wy);
            M[j * (nx + 1) + i] = Math.hypot(v[0], v[1]);
        }
    }
    const cands = [];
    for (let j = 1; j < ny; j++) {
        for (let i = 1; i < nx; i++) {
            const m = M[j * (nx + 1) + i];
            if (!isFinite(m) || m > 1e9) continue;
            if (M[j * (nx + 1) + i - 1] < m || M[j * (nx + 1) + i + 1] < m
                || M[(j - 1) * (nx + 1) + i] < m || M[(j + 1) * (nx + 1) + i] < m
                || M[(j - 1) * (nx + 1) + i - 1] < m
                || M[(j - 1) * (nx + 1) + i + 1] < m
                || M[(j + 1) * (nx + 1) + i - 1] < m
                || M[(j + 1) * (nx + 1) + i + 1] < m) continue;
            cands.push([m, x0 + i * st, y0 + j * st]);
        }
    }
    cands.sort((a, b) => a[0] - b[0]);
    const roots = [];
    for (let ci = 0; ci < cands.length && ci < 24 && roots.length < 32; ci++) {
        let zx = cands[ci][1], zy = cands[ci][2];
        for (let it = 0; it < 40; it++) {
            const v = fn(zx, zy);
            if (!isFinite(v[0]) || !isFinite(v[1])) { zx = NaN; break; }
            const h = 1e-7;
            const vx = fn(zx + h, zy), vx2 = fn(zx - h, zy);
            const vy = fn(zx, zy + h), vy2 = fn(zx, zy - h);
            const dr = (vx[0] - vx2[0]) / (2 * h), di = (vy[0] - vy2[0]) / (2 * h);
            const den = dr * dr + di * di;
            if (!isFinite(den) || den < 1e-30) break;
            const qr = (v[0] * dr + v[1] * di) / den;
            const qi = (v[1] * dr - v[0] * di) / den;
            zx -= qr; zy -= qi;
            if (!isFinite(zx) || !isFinite(zy)) { zx = NaN; break; }
            if (Math.hypot(qr, qi) < 1e-12) break;
        }
        if (!isFinite(zx) || !isFinite(zy)) continue;
        const m2 = Math.hypot(...fn(zx, zy));
        if (m2 > 1e-7 * (1 + Math.abs(zx) + Math.abs(zy))) continue;
        let dup = false;
        for (const r of roots)
            if (Math.hypot(r[0] - zx, r[1] - zy) < 1e-6 * (1 + Math.abs(zx))) {
                dup = true; break;
            }
        if (!dup) roots.push([zx, zy]);
    }
    c._roots = roots;
    c._rootSig = sig;
    return roots;
}
function pushMap(m, k, v) {
    const a = m.get(k);
    if (a) a.push(v); else m.set(k, [v]);
}
function curveEdges(c) {
    const w = worldGrid();
    const sig = [S.cmplx ? 1 : 0, +w.wstep.toFixed(5), +w.x0.toFixed(5),
        +w.y0.toFixed(5), w.nx, w.ny, curveSig()].join('|');
    if (c._edges && c._sig === sig) return c._edges;
    let edges;
    if (S.cmplx && c.zOnly) {
        /* z-only: 解根(视口无关) */
        const roots = curveRoots(c);
        if (c._rootEdgesSrc !== roots) {
            c._rootEdges = roots.map(p => [p[0], p[1], p[0], p[1]]);
            c._rootEdgesSrc = roots;
        }
        edges = c._rootEdges;
        c._cxWarn = false;
    } else {
        const fn = curveFn(c);
        const vre = new Float64Array((w.nx + 1) * (w.ny + 1));
        const vim = new Float64Array((w.nx + 1) * (w.ny + 1));
        let reM = 0, imM = 0;
        for (let j = 0; j <= w.ny; j++) {
            const wy = w.y0 + j * w.wstep;
            for (let i = 0; i <= w.nx; i++) {
                const v = fn(w.x0 + i * w.wstep, wy);
                const k = j * (w.nx + 1) + i;
                vre[k] = v[0]; vim[k] = v[1];
                if (isFinite(v[0])) reM = Math.max(reM, Math.abs(v[0]));
                if (isFinite(v[1])) imM = Math.max(imM, Math.abs(v[1]));
            }
        }
        /* 实数模式: 只画实值方程; 复数模式: 零集 = {re=0} ∩ {im=0}
         * (一 arrive 分量恒 0 时退化为单分量 marching; 都不恒 0 →
         * 按单元求交得离散点, 存为退化边[点云]) */
        c._cxWarn = !S.cmplx && imM > 1e-9 * (1 + reM);
        if (!S.cmplx) {
            edges = c._cxWarn ? [] : marchGrid(vre, w).edges;
        } else {
            const imFlat = imM < 1e-12 * (1 + reM);
            const reFlat = reM < 1e-12 * (1 + imM);
            if (imFlat) edges = marchGrid(vre, w).edges;
            else if (reFlat) edges = marchGrid(vim, w).edges;
            else {
                /* 按单元求交: 插值边严格落在所属单元内, 同单元跨族求交
                 * 即完备 —— O(单元数) 替代 O(边²) */
                const A = marchGrid(vre, w), B = marchGrid(vim, w);
                const mapA = new Map(), mapB = new Map();
                for (let k = 0; k < A.edges.length; k++)
                    pushMap(mapA, A.cells[k], A.edges[k]);
                for (let k = 0; k < B.edges.length; k++)
                    pushMap(mapB, B.cells[k], B.edges[k]);
                const pts = [];
                for (const [cell, ea] of mapA) {
                    const eb = mapB.get(cell);
                    if (!eb) continue;
                    for (const e1 of ea) for (const e2 of eb) {
                        const p = segX([e1[0], e1[1]], [e1[2], e1[3]],
                            [e2[0], e2[1]], [e2[2], e2[3]]);
                        if (p && isFinite(p[0]) && isFinite(p[1])) pts.push(p);
                    }
                }
                const merged = [];
                for (const p of pts) {
                    let dup = false;
                    for (const q of merged) {
                        const dx = (p[0] - q[0]) * S.view.scale;
                        const dy = (p[1] - q[1]) * S.view.scale;
                        if (dx * dx + dy * dy < 16) { dup = true; break; }
                    }
                    if (!dup) merged.push(p);
                }
                /* 相邻点(≤1.5 格)连成短边 → 连续曲线; 孤立点保留为点。
                 * 不设硬数量上限(旧版按数量截断会砍掉长曲线末端) */
                const used = new Array(merged.length).fill(false);
                edges = [];
                const lim = 2.25 * w.wstep * w.wstep;
                for (let a = 0; a < merged.length; a++) {
                    if (used[a]) continue;
                    let best = -1, bd = lim;
                    for (let b = a + 1; b < merged.length; b++) {
                        if (used[b]) continue;
                        const dx = merged[b][0] - merged[a][0];
                        const dy = merged[b][1] - merged[a][1];
                        const d2 = dx * dx + dy * dy;
                        if (d2 < bd) { bd = d2; best = b; }
                    }
                    if (best >= 0) {
                        used[a] = used[best] = true;
                        edges.push([merged[a][0], merged[a][1],
                            merged[best][0], merged[best][1]]);
                    } else {
                        edges.push([merged[a][0], merged[a][1],
                            merged[a][0], merged[a][1]]);
                    }
                }
            }
        }
    }
    c._edges = edges;
    c._sig = sig;
    return edges;
}
/* marching squares(世界网格) → { edges, cells }:
 * 每条边记录所属单元(用于按单元求交) */
function marchGrid(vals, w) {
    const lerp = (va, vb, pa, pb) => {
        const t = va / (va - vb);
        return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
    };
    const edges = [], cells = [];
    const { wstep, x0, y0, nx, ny } = w;
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            const va = vals[j * (nx + 1) + i], vb = vals[j * (nx + 1) + i + 1],
                vc = vals[(j + 1) * (nx + 1) + i + 1],
                vd = vals[(j + 1) * (nx + 1) + i];
            if (isNaN(va) || isNaN(vb) || isNaN(vc) || isNaN(vd)) continue;
            const code = (va > 0 ? 1 : 0) | (vb > 0 ? 2 : 0)
                | (vc > 0 ? 4 : 0) | (vd > 0 ? 8 : 0);
            if (code === 0 || code === 15) continue;
            const A = [x0 + i * wstep, y0 + j * wstep];
            const B = [A[0] + wstep, A[1]];
            const C2 = [B[0], A[1] + wstep];
            const D = [A[0], C2[1]];
            const e0 = () => lerp(va, vb, A, B);
            const e1 = () => lerp(vb, vc, B, C2);
            const e2 = () => lerp(vd, vc, D, C2);
            const e3 = () => lerp(va, vd, A, D);
            const add = (p, q) => {
                edges.push([p[0], p[1], q[0], q[1]]);
                cells.push(i * (ny + 1) + j);
            };
            switch (code) {
                case 1: case 14: add(e0(), e3()); break;
                case 2: case 13: add(e0(), e1()); break;
                case 3: case 12: add(e3(), e1()); break;
                case 4: case 11: add(e1(), e2()); break;
                case 6: case 9: add(e0(), e2()); break;
                case 7: case 8: add(e3(), e2()); break;
                case 5: add(e0(), e3()); add(e1(), e2()); break;
                case 10: add(e0(), e1()); add(e3(), e2()); break;
            }
        }
    }
    return { edges, cells };
}
function drawCurve(c) {
    const ctx = S.ctx;
    const eds = curveEdges(c);
    if (!eds.length) return;
    const col = highlight(c);
    ctx.lineWidth = (c.width || 1.5) + ((S.sel === c || S.modeSrc === c) ? 1 : 0);
    const segs = [], dots = [];
    for (const e of eds)
        (Math.abs(e[0] - e[2]) + Math.abs(e[1] - e[3]) < 1e-9 ? dots : segs).push(e);
    ctx.strokeStyle = col;
    if (segs.length) {
        ctx.beginPath();
        for (const e of segs) {
            ctx.moveTo(toSX(e[0]), toSY(e[1]));
            ctx.lineTo(toSX(e[2]), toSY(e[3]));
        }
        ctx.stroke();
    }
    if (dots.length) {
        ctx.fillStyle = col;
        for (const d of dots) {
            ctx.beginPath();
            ctx.arc(toSX(d[0]), toSY(d[1]), 2.5 + (c.width || 1.5) * 0.5, 0, 7);
            ctx.fill();
        }
    }
    ctx.font = '12px "Segoe UI",sans-serif';
    ctx.fillStyle = col;
    const m = eds[Math.floor(eds.length / 2)];
    ctx.fillText(c.label, toSX((m[0] + m[2]) / 2) + 4, toSY((m[1] + m[3]) / 2) - 6);
}
/* 对象的可见线段(ln = 视口内整条线; cv = marching squares 边) */
function objEdges(o) {
    if (o.kind === 'cv') return curveEdges(o);
    if (o.kind !== 'ln') return [];
    const W = S.canvas.clientWidth, H = S.canvas.clientHeight;
    const A = numApprox(o.A), B = numApprox(o.B), C = numApprox(o.C);
    if (Math.abs(B) < 1e-12) {
        if (Math.abs(A) < 1e-12) return [];
        const xw = -C / A;
        return [[xw, toMY(H + 40), xw, toMY(-40)]];
    }
    const k = -A / B, b0 = -C / B;
    const x1 = toMX(-40), x2 = toMX(W + 40);
    return [[x1, k * x1 + b0, x2, k * x2 + b0]];
}
/* 两线段求交(含端点); 平行且共线时两零线重合 → 整段为解, 取中点 */
function segX(p1, p2, p3, p4) {
    const d1x = p2[0] - p1[0], d1y = p2[1] - p1[1];
    const d2x = p4[0] - p3[0], d2y = p4[1] - p3[1];
    const den = d1x * d2y - d1y * d2x;
    if (!isFinite(den)) return null;
    if (Math.abs(den) < 1e-15) {
        /* 平行: 共线判定(s2 到 e1 所在直线的距离) */
        const len1 = Math.hypot(d1x, d1y);
        if (!len1) return null;
        const cr = (p3[0] - p1[0]) * d1y - (p3[1] - p1[1]) * d1x;
        if (Math.abs(cr) / len1 > 0.15) return null;
        return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    }
    const t = ((p3[0] - p1[0]) * d2y - (p3[1] - p1[1]) * d2x) / den;
    const u = ((p3[0] - p1[0]) * d1y - (p3[1] - p1[1]) * d1x) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    return [p1[0] + t * d1x, p1[1] + t * d1y];
}
/* 曲线/线 交点(数值, 逐线段对求交后按屏幕距离合并), 最多 8 个 */
function intersectObjs(a, b) {
    const EA = objEdges(a), EB = objEdges(b);
    const raw = [];
    for (const e1 of EA) {
        const s1 = [e1[0], e1[1]], t1 = [e1[2], e1[3]];
        for (const e2 of EB) {
            const p = segX(s1, t1, [e2[0], e2[1]], [e2[2], e2[3]]);
            if (p && isFinite(p[0]) && isFinite(p[1])) raw.push(p);
        }
    }
    const merged = [];
    for (const p of raw) {
        let dup = false;
        for (const q of merged) {
            const dx = (p[0] - q[0]) * S.view.scale;
            const dy = (p[1] - q[1]) * S.view.scale;
            if (dx * dx + dy * dy < 16) { dup = true; break; }
        }
        if (!dup) merged.push(p);
    }
    return merged.slice(0, 8);
}
/* 浮点 → 精确有理(1e-6 四舍五入约分), 供数值交点建点 */
function numFromFloat(v) {
    if (!isFinite(v)) return null;
    const neg = v < 0;
    const m = Math.round(Math.abs(v) * 1e6);
    if (m === 0) return numConst(0);
    const r = R(BigInt(m), 1000000n);
    return neg ? { r: { n: -r.n, d: r.d }, s: {}, v: {} } : { r, s: {}, v: {} };
}
/* 复数模式: 曲线零集离散点(退化边端点) */
function zeroPts(o) {
    const out = [];
    for (const e of objEdges(o))
        if (Math.abs(e[0] - e[2]) + Math.abs(e[1] - e[3]) < 1e-9)
            out.push([e[0], e[1]]);
    return out;
}
/* 点是否落在对象上(线=距离; 曲线=|f| 小) */
function onObjPt(p, o) {
    if (o.kind === 'ln') {
        const A = numApprox(o.A), B = numApprox(o.B), C = numApprox(o.C);
        const den = Math.sqrt(A * A + B * B);
        if (!den) return false;
        return Math.abs(A * p[0] + B * p[1] + C) / den * S.view.scale < 4;
    }
    if (o.kind === 'cv') {
        const v = curveFn(o)(p[0], p[1]);
        return Math.hypot(v[0], v[1]) < 1e-6;
    }
    return false;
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
    let bx = px + 8, by = py - 8;
    ctx.fillText(lab, bx, by);
    let cx = bx + ctx.measureText(lab).width;
    if (S.cmplx) {
        cx += drawNumC(ctx, p.x, cx, by, col);
        if (!numIsZero(p.y)) {
            const sg = numSign(p.y);
            const op = sg < 0 ? '−' : '+';
            ctx.fillText(op, cx, by); cx += ctx.measureText(op).width + 2;
            cx += drawNumC(ctx, sg < 0 ? rNeg2(p.y) : p.y, cx, by, col);
            ctx.fillText('i', cx, by); cx += ctx.measureText('i').width;
        }
        ctx.fillText(')', cx, by);
    } else {
        const w2 = drawNumC(ctx, p.x, cx, by, col);
        ctx.fillText(', ', cx + w2, by);
        const w3 = ctx.measureText(', ').width;
        drawNumC(ctx, p.y, cx + w2 + w3, by, col);
        cx = cx + w2 + w3;
    }
    if (hasVar) { ctx.fillStyle = '#ffd54f'; ctx.fillText('?', cx + 14, by); }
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
    /* 曲线(点到边最短屏幕距离 < 6px) */
    let bestCv = null, bestD = 36;
    for (let i = S.cvs.length - 1; i >= 0; i--) {
        const c = S.cvs[i];
        for (const e of curveEdges(c)) {
            const ax = toSX(e[0]), ay = toSY(e[1]);
            const bx = toSX(e[2]), by = toSY(e[3]);
            const dx = bx - ax, dy = by - ay;
            const len2 = dx * dx + dy * dy;
            let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
            t = Math.max(0, Math.min(1, t));
            const qx = ax + t * dx - px, qy = ay + t * dy - py;
            const d2 = qx * qx + qy * qy;
            if (d2 < bestD) { bestD = d2; bestCv = c; }
        }
    }
    if (bestCv) return bestCv;
    return null;
}
function handleClick(ev) {
    if (!S.el) return;
    const obj = hitTest(ev);
    /* 模式执行 */
    if (S.mode) {
        if (!obj) return;
        if (!S.modeSrc) {
            if (!modeAccept(S.mode, obj.kind)) {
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
function kindText(o) {
    return o.kind === 'pt' ? '点' : (o.kind === 'cv' ? '曲线' : '线');
}
/* 模式首对象类型: sym 任意; xint 线或曲线; conn/perp 只点 */
function modeAccept(m, kind) {
    if (m === 'sym') return true;
    if (m === 'xint') return kind === 'ln' || kind === 'cv';
    return kind === 'pt';
}
function modeNeedText(m) {
    return { sym: '第一个对象任意, 中心/轴须为点或线', conn: '连线需要点',
        xint: '交点需要两条线或曲线', perp: '中垂需要点' }[m];
}
function runMode(a, b) {
    try {
        let msg = '';
        if (S.mode === 'sym' || a === S.sel) {
            /* 对称: 中心/轴只能是点或线(结论公式直接复合映射) */
            if (b.kind === 'cv')
                throw new Error('对称中心/轴只能是点或线(不能是曲线)');
            if (a.kind === 'cv') {
                const nc = reflectCurve(a, b);
                if (!nc) throw new Error('对称曲线构造失败(中心含未赋值字母?)');
                const nv = addCurve(nc);
                msg = nv._dup ? nv.label + ' 与已有对象重合, 不重复创建'
                    : nv.label + ' 是 ' + a.label + ' 关于' + kindText(b) + b.label
                        + ' 的对称曲线';
            } else if (a.kind === 'pt') {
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
            if (a.kind === 'ln' && b.kind === 'ln') {
                if (linesParallel(a, b)) throw new Error('两线平行(或重合), 无交点, 跳过');
                const P = intersectLines(a, b);
                if (!P) throw new Error('交点无法精确表示(分母含字母/根号)');
                const np = addPoint(P.x, P.y);
                msg = np._dup ? np.label + ' 与已有对象重合, 不重复创建'
                    : np.label + ' 是 ' + a.label + ' 与 ' + b.label + ' 的交点';
            } else {
                /* 含曲线: 实数模式走 marching 边逐对求交;
                 * 复数模式零集为离散点 → 取落在对方上的点 */
                if (a.kind === 'pt' || b.kind === 'pt')
                    throw new Error('交点需要两条线或曲线');
                let ps;
                if (S.cmplx) {
                    const cv = a.kind === 'cv' ? a : b;
                    const other = cv === a ? b : a;
                    const zp = zeroPts(cv);
                    ps = zp.length ? zp.filter(p => onObjPt(p, other))
                        : intersectObjs(cv, other);
                } else ps = intersectObjs(a, b);
                if (!ps.length)
                    throw new Error('可视范围内没找到交点(可缩放/平移后再试)');
                const labels = [];
                for (const p of ps) {
                    const np = addPoint(numFromFloat(p[0]), numFromFloat(p[1]));
                    labels.push(np._dup ? np.label + '(重合)' : np.label);
                }
                msg = labels.join(', ') + ' ≈ ' + a.label + ' 与 ' + b.label
                    + ' 的交点(数值解)';
            }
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
