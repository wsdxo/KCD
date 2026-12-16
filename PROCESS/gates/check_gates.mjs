// L0 骨架机器门（本机实际入口）：一致性 / 漂移 / 存在性矩阵校验。
// 纪律来源：ProcessOverview.md 第五节（事实治理）、第七节（测试闭环）。
// - 每条退出路径必打「判定=」行；看判定行不看退出码。
// - 统计数禁手写；实体事实只在实体卡；跨卡一致性由本脚本推导。
// 本机运行时：Node（管线锁登记），等价规格另见 check_gates.py。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const gatesDir = path.dirname(fileURLToPath(import.meta.url));
const PROCESS = path.dirname(gatesDir);
const OBJECTS = path.join(PROCESS, "objects");
const LOGS = path.join(PROCESS, "logs");
const SUMMARY = path.join(LOGS, "gate_summary.log");

const L0_FILES = ["CONTRACT.md", "EXPERIMENT.md", "LOCKS.md", "LEDGER.md"];
const REQUIRED_SECTIONS = ["身份", "参数", "规则", "视觉与UI", "资产与参数签名", "验收判据", "状态"];
const ID_KEYS = ["展示名", "逻辑ID", "目录", "字符串键", "图标键", "网格", "白盒", "审查键"];
const ID_LINE = /^\s*[-*]\s*(展示名|逻辑ID|目录|字符串键|图标键|网格|白盒|审查键)\s*[:：]/;
const STATUS = new Set(["现行", "搁置", "退役", "废案", "未实装", "在制", "已实装", "已上线"]);
const HANDWRITTEN_STAT = /(图标数|字符串条数|帧数|对象卡数|总数)\s*[:：=]\s*\d+/g;

function verdict(line) {
  // 唯一判定行出口：同时打印并落盘，供回归汇总与静态断言读取。
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "");
  const text = `判定=${line}`;
  console.log(text);
  fs.appendFileSync(SUMMARY, `${stamp} ${text}\n`, "utf8");
}

function collectCards() {
  if (!fs.existsSync(OBJECTS)) return [];
  return fs.readdirSync(OBJECTS).filter(n => n.endsWith(".md") && !n.startsWith("_")).sort();
}

function checkExistence(errors) {
  let checked = 0;
  for (const name of L0_FILES) {
    checked++;
    if (!fs.existsSync(path.join(PROCESS, name))) errors.push(`L0 缺失: ${name}`);
  }
  for (const p of [OBJECTS, path.join(PROCESS, "registry")]) {
    checked++;
    if (!fs.existsSync(p)) errors.push(`存在性矩阵缺失: ${path.basename(p)}`);
  }
  checked++;
  const contractPath = path.join(PROCESS, "CONTRACT.md");
  if (!fs.existsSync(contractPath)) {
    errors.push("契约未建立，锁引用无法校验");
  } else {
    const contract = fs.readFileSync(contractPath, "utf8");
    if (!contract.includes("LOCKS.md")) errors.push("契约未引用锁文件（事实单源被绕开）");
  }
  return checked;
}

function checkCard(name, errors) {
  const text = fs.readFileSync(path.join(OBJECTS, name), "utf8");
  let checked = 0;
  for (const section of REQUIRED_SECTIONS) {
    checked++;
    if (!text.includes(`## ${section}`)) errors.push(`${name}: 缺必填段 [${section}]`);
  }
  const found = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = ID_LINE.exec(line);
    if (m) found.add(m[1]);
  }
  checked++;
  const missing = ID_KEYS.filter(k => !found.has(k));
  if (missing.length) errors.push(`${name}: ID 一条线未配齐 ${missing.join(",")}`);
  checked++;
  for (const m of text.matchAll(HANDWRITTEN_STAT)) {
    errors.push(`${name}: 手写统计数 [${m[0]}]，应引用 registry`);
  }
  checked++;
  const statusBlock = text.split("## 状态")[1] || "";
  for (const m of statusBlock.matchAll(/[-*]\s*(?:实体级|视图级)[:：]\s*(\S+)/g)) {
    const value = m[1];
    if (!value.includes("/") && !STATUS.has(value)) errors.push(`${name}: 非法状态值 [${value}]`);
  }
  return checked;
}

function main() {
  fs.mkdirSync(LOGS, { recursive: true });
  if (fs.existsSync(SUMMARY)) fs.unlinkSync(SUMMARY);
  const errors = [];
  let checked = checkExistence(errors);
  const cards = collectCards();
  for (const card of cards) checked += checkCard(card, errors);
  for (const e of errors) verdict(`RED ${e}`);
  if (errors.length) {
    verdict(`RED 机器门未过 检查项=${checked} 对象卡=${cards.length} 错误数=${errors.length}`);
    return 1;
  }
  verdict(`GREEN 机器门全绿 检查项=${checked} 对象卡=${cards.length}`);
  return 0;
}

try {
  process.exitCode = main();
} catch (exc) {
  verdict(`RED 机器门异常 ${exc.name}: ${exc.message}`);
  process.exitCode = 1;
}
