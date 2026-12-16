#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""L0 骨架机器门：一致性 / 漂移 / 存在性矩阵校验。

纪律来源：ProcessOverview.md 第五节（事实治理）、第七节（测试闭环）。
- 每条退出路径必打「判定=」行；看判定行不看退出码。
- 统计数禁手写；实体事实只在实体卡；跨卡一致性由本脚本推导。
- 本脚本只读，不创建实体、不写实体卡、不改台账。
"""
from __future__ import annotations

import re
import sys
from datetime import datetime
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
except AttributeError:
    pass

PROCESS = Path(__file__).resolve().parents[1]
OBJECTS = PROCESS / "objects"
LOGS = PROCESS / "logs"
SUMMARY = LOGS / "gate_summary.log"

L0_FILES = ["CONTRACT.md", "EXPERIMENT.md", "LOCKS.md", "LEDGER.md"]
REQUIRED_SECTIONS = ["身份", "参数", "规则", "视觉与UI", "资产与参数签名", "验收判据", "状态"]
ID_KEYS = ["展示名", "逻辑ID", "目录", "字符串键", "图标键", "网格", "白盒", "审查键"]
ID_LINE = re.compile(r"^\s*[-*]\s*(展示名|逻辑ID|目录|字符串键|图标键|网格|白盒|审查键)\s*[:：]")
STATUS = {"现行", "搁置", "退役", "废案", "未实装", "在制", "已实装", "已上线"}
HANDWRITTEN_STAT = re.compile(r"(图标数|字符串条数|帧数|对象卡数|总数)\s*[:：=]\s*\d+")


def verdict(line: str) -> None:
    """唯一判定行出口：同时打印并落盘，供回归汇总与静态断言读取。"""
    stamp = datetime.now().isoformat(timespec="seconds")
    print(f"判定={line}")
    with SUMMARY.open("a", encoding="utf-8") as f:
        f.write(f"{stamp} 判定={line}\n")


def collect_cards() -> list[Path]:
    if not OBJECTS.is_dir():
        return []
    return sorted(p for p in OBJECTS.glob("*.md") if not p.name.startswith("_"))


def check_existence(errors: list[str]) -> int:
    checked = 0
    for name in L0_FILES:
        checked += 1
        if not (PROCESS / name).exists():
            errors.append(f"L0 缺失: {name}")
    for path in [OBJECTS, PROCESS / "registry"]:
        checked += 1
        if not path.exists():
            errors.append(f"存在性矩阵缺失: {path.name}")
    checked += 1
    if not (PROCESS / "CONTRACT.md").exists():
        errors.append("契约未建立，锁引用无法校验")
    else:
        contract = (PROCESS / "CONTRACT.md").read_text(encoding="utf-8")
        if "LOCKS.md" not in contract:
            errors.append("契约未引用锁文件（事实单源被绕开）")
        if re.search(r"\d+\s*(fps|ms|个)\s", contract):
            errors.append("L0 契约疑似手写统计/参数数字（违反 A2）")
    return checked


def check_card(card: Path, errors: list[str]) -> int:
    text = card.read_text(encoding="utf-8")
    checked = 0
    for section in REQUIRED_SECTIONS:
        checked += 1
        if f"## {section}" not in text:
            errors.append(f"{card.name}: 缺必填段 [{section}]")
    found = {m.group(1) for m in (ID_LINE.match(l) for l in text.splitlines()) if m}
    checked += 1
    missing = [k for k in ID_KEYS if k not in found]
    if missing:
        errors.append(f"{card.name}: ID 一条线未配齐 {','.join(missing)}")
    checked += 1
    for m in HANDWRITTEN_STAT.finditer(text):
        errors.append(f"{card.name}: 手写统计数 [{m.group(0)}]，应引用 registry")
    checked += 1
    status_block = text.split("## 状态", 1)[-1]
    for m in re.finditer(r"[-*]\s*(?:实体级|视图级)[:：]\s*(\S+)", status_block):
        value = m.group(1)
        if "/" not in value and value not in STATUS:
            errors.append(f"{card.name}: 非法状态值 [{value}]")
    return checked


def main() -> int:
    LOGS.mkdir(parents=True, exist_ok=True)
    if SUMMARY.exists():
        SUMMARY.unlink()
    errors: list[str] = []
    checked = check_existence(errors)
    cards = collect_cards()
    for card in cards:
        checked += check_card(card, errors)
    for e in errors:
        verdict(f"RED {e}")
    if errors:
        verdict(f"RED 机器门未过 检查项={checked} 对象卡={len(cards)} 错误数={len(errors)}")
        return 1
    verdict(f"GREEN 机器门全绿 检查项={checked} 对象卡={len(cards)}")
    return 0


if __name__ == "__main__":
    try:
        code = main()
    except Exception as exc:  # 异常路径也必须打判定行
        verdict(f"RED 机器门异常 {type(exc).__name__}: {exc}")
        code = 1
    sys.exit(code)
