#!/usr/bin/env node
/* rcd-util.ts 单测：.rcd 纯字节/容器解码工具（varint / readAll / fields / vals / packed / vector / layout / 时间序列 / 匹配） */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-rcd-util.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/rcd-util.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const U = require(out);
let fail = 0, count = 0;
const ok = (n, c) => { count++; if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const bytes = (...a) => Uint8Array.from(a.flat());
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function vi(n) {
  const o = [];
  do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; o.push(b); } while (n);
  return o;
}
const key = (f, w) => vi(f * 8 + w);
const num = (f, v) => [...key(f, 0), ...vi(v)];
const sub = (f, data) => [...key(f, 2), ...vi(data.length), ...data];
const msg = (...parts) => bytes(...parts);

// 1) varint：单字节 / 多字节 / 下标推进
const vb = bytes(...vi(0), ...vi(127), ...vi(128), ...vi(300));
let i = 0, r;
[r, i] = U.varint(vb, i); ok("varint 单字节 0", r === 0 && i === 1);
[r, i] = U.varint(vb, i); ok("varint 单字节上限 127", r === 127 && i === 2);
[r, i] = U.varint(vb, i); ok("varint 两字节 128", r === 128 && i === 4);
[r, i] = U.varint(vb, i); ok("varint 两字节 300 并读到末尾", r === 300 && i === vb.length);

// 2) 64 位大数：2^64-1 按有符号转 -1
const neg = bytes(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01);
const [big, bi] = U.varint(neg, 0);
ok("varint 超 49 位回退 BigInt（2^64-1 → -1）", big === -1 && bi === 10);
const [big2, bi2] = U.varintBig(neg, 0);
ok("varintBig 有符号转换与下标", big2 === -1 && bi2 === 10);

// 3) readAll：wire 0/1/2/5 + 非法 wire 抛错
const all = msg(
  num(1, 150),
  sub(2, [104, 105]),
  [...key(3, 1), 1, 2, 3, 4, 5, 6, 7, 8],
  [...key(4, 5), 9, 9, 9, 9],
);
const parsed = U.readAll(all);
ok("readAll 字段号顺序", parsed.length === 4 && eq(parsed.map((x) => x[0]), [1, 2, 3, 4]));
ok("readAll wire0 varint 值", parsed[0][1] === 150);
ok("readAll wire2 length-delimited 内容", Array.from(parsed[1][1]).join(",") === "104,105");
ok("readAll wire1 8 字节 / wire5 4 字节", parsed[2][1].length === 8 && parsed[3][1].length === 4);
let threw = false;
try { U.readAll(bytes(...key(1, 3))); } catch (e) { threw = /wire 3/.test(String(e.message)); }
ok("readAll 非法 wire 抛错", threw);

// 4) fields：空输入 + 同号字段覆盖
ok("fields 空输入返回空对象", Object.keys(U.fields(null)).length === 0 && Object.keys(U.fields(new Uint8Array(0))).length === 0);
const fm = U.fields(msg(num(1, 5), sub(2, [8, 7]), num(1, 6)));
ok("fields 同号字段后者覆盖前值", fm[1] === 6 && Array.from(fm[2]).join(",") === "8,7");

// 5) vals：按字段号取重复值并保序
const vm = msg(num(1, 10), sub(2, [1, 2]), num(3, 30), sub(2, [3, 4]));
const v2 = U.vals(vm, 2);
ok("vals 取重复字段且保序", v2.length === 2 && Array.from(v2[0]).join(",") === "1,2" && Array.from(v2[1]).join(",") === "3,4");
ok("vals 空输入/无命中返回空数组", U.vals(null, 1).length === 0 && U.vals(vm, 9).length === 0);

// 6) packed：packed repeated varint
ok("packed 解多字节 varint 序列", eq(U.packed(bytes(...vi(1), ...vi(128), ...vi(300))), [1, 128, 300]));
ok("packed 空输入返回空数组", U.packed(null).length === 0 && U.packed(new Uint8Array(0)).length === 0);

// 7) vector：zigzag + /100，越界 tag 忽略，缺省补 0
const vv = U.vector(bytes(...num(1, 200), ...num(2, 1), ...num(3, 400), ...num(4, 999)));
ok("vector zigzag 正/负/缩放并忽略 tag4", Math.abs(vv[0] - 1) < 1e-9 && Math.abs(vv[1] + 0.01) < 1e-9 && Math.abs(vv[2] - 2) < 1e-9);
ok("vector 缺省分量补 0", eq(U.vector(bytes(...num(2, 100))), [0, 0.5, 0]));

// 8) layout：阈值过滤 + 零坐标过滤 + 缺位置过滤 + 坐标/朝向展开
const pos1 = msg(num(1, 10000), num(2, 20000));
const scene = msg(
  sub(15, msg(num(1, 100000), num(2, 7), sub(21, pos1), sub(7, msg(num(1, 200))), sub(8, msg(num(2, 200))))),
  sub(15, msg(num(1, 99999), num(2, 8), sub(21, pos1))),
  sub(15, msg(num(1, 200000), num(2, 9), sub(21, msg(num(1, 0), num(2, 0), num(3, 0))))),
  sub(15, msg(num(1, 150000), num(2, 10))),
);
const L = U.layout(scene);
ok("layout 只保留有效项并展开坐标/朝向", L.length === 1 && eq(L[0], [7, 1, 2, 0, 1, 0, 0, 0, 1, 0]));

// 9) sameRowValues / append：同时间覆盖、跨时间去重
ok("sameRowValues 同值/异值/长度不同",
  U.sameRowValues([100, 1, 2], [1, 2]) === true &&
  U.sameRowValues([100, 1, 2], [1, 3]) === false &&
  U.sameRowValues([100, 1, 2], [1]) === false);
const arr = [];
U.append(arr, 100, [1, 2]);
ok("append 首次追加", eq(arr, [[100, 1, 2]]));
U.append(arr, 100, [3, 4]);
ok("append 同时间戳覆盖最后一行", arr.length === 1 && eq(arr[0], [100, 3, 4]));
U.append(arr, 200, [3, 4]);
ok("append 跨时间同值去重", arr.length === 1);
U.append(arr, 200, [5]);
ok("append 不同值追加新行", arr.length === 2 && eq(arr[1], [200, 5]));

// 10) startsWith / containsSeq（含 upto 边界）
const sb = bytes(1, 2, 3, 2, 3);
ok("startsWith 命中/不命中/模式过长",
  U.startsWith(sb, [1, 2]) === true &&
  U.startsWith(sb, [1, 3]) === false &&
  U.startsWith(sb, [1, 2, 3, 2, 3, 9]) === false);
ok("containsSeq 子序列与 upto 截断边界",
  U.containsSeq(sb, [2, 3]) === true &&
  U.containsSeq(sb, [2, 3], 3) === true &&
  U.containsSeq(sb, [2, 3], 2) === false &&
  U.containsSeq(sb, [3, 2, 9]) === false);

console.log(fail ? "FAILED " + fail + "/" + count : "全部通过（" + count + " 条断言）");
process.exit(fail ? 1 : 0);
