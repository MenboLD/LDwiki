#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ラッキー傭兵団 DPS シミュレーター 日本語版 v45
- 28ユニットのLv6/Lv12設定と参照結果をユニット別Excelブックに統合
- 統合ブック内のレベル別設定シートを --level 6 / --level 12 で選択可能
- スキル属性ダメージは物理/魔法倍率×ユニット固有スキル属性補正で計算し、秘伝書ボーナスを加算
- 防御減少倍率は物理ダメージにのみ適用
- クールタイム型速度12パターン、マナ型84パターン測定に対応
"""
from __future__ import annotations

SCRIPT_VERSION = "JP-combined-20261214-v45"

import argparse
import csv
import math
import random
import statistics
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from openpyxl import Workbook, load_workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
except ImportError as exc:
    raise SystemExit("openpyxl が必要です。`pip install openpyxl` を実行してください。") from exc

FRAMES_PER_SECOND = 40.0
ROUND_DIGITS_DEFAULT = 6
EMILY_KING_UNIT_ID = "EMILY_KING"  # シミュレーター内部識別子。ゲーム公式IDではない。
GROUP_TAR_UNIT_IDS = {"GROUP_TAR_L12", "GROUP_TAR_L6"}
ROCKETCHU_LEVEL_UNIT_IDS = {"ROCKETCHU_L12", "ROCKETCHU_L6"}
IAMNYAN_LEVEL_UNIT_IDS = {"IAMNYAN_L12", "IAMNYAN_L6"}
LEADER_ORC_SHAMAN_L6_ID = "LEADER_ORC_SHAMAN_L6"
GREAT_CAT_UNIT_IDS = {"GREAT_CAT_L6", "GREAT_CAT_L12"}
LANCELOT_UNIT_IDS = {"LANCELOT_L6", "LANCELOT_L12"}
DAMAGE_EFFECT_TRACKING_UNIT_IDS = {LEADER_ORC_SHAMAN_L6_ID} | GREAT_CAT_UNIT_IDS
DRAGON_LEVEL_UNIT_IDS = {"DRAGON_L6", "DRAGON_L12"}
BOSS_BIRD_TELLER_UNIT_IDS = {"BOSS_BIRD_TELLER_L6", "BOSS_BIRD_TELLER_L12"}
SENNIN_KUN_UNIT_IDS = {"SENNIN_KUN_L6", "SENNIN_KUN_L12"}
MAGIC_SCHOLAR_UNIT_IDS = {"MAGIC_SCHOLAR_L6", "MAGIC_SCHOLAR_L12"}


def r6(value: float, digits: int = ROUND_DIGITS_DEFAULT) -> float:
    if value is None:
        return value
    scale = 10 ** digits
    x = float(value) * scale
    if x >= 0:
        return math.floor(x + 0.5) / scale
    return math.ceil(x - 0.5) / scale


def is_blank(value: Any) -> bool:
    return value is None or value == ""


def as_str(value: Any, default: str = "") -> str:
    if is_blank(value):
        return default
    return str(value).strip()


def as_float(value: Any, default: float = 0.0) -> float:
    if is_blank(value):
        return default
    return float(value)


def as_int(value: Any, default: int = 0) -> int:
    if is_blank(value):
        return default
    return int(float(value))


def as_bool(value: Any, default: bool = False) -> bool:
    if is_blank(value):
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    s = str(value).strip().lower()
    if s in {"true", "t", "yes", "y", "1", "○", "あり", "有", "有効", "on", "はい"}:
        return True
    if s in {"false", "f", "no", "n", "0", "×", "なし", "無", "無効", "off", "いいえ"}:
        return False
    return default


def split_ids(value: Any) -> List[str]:
    if is_blank(value):
        return []
    text = str(value).replace("、", ",")
    return [part.strip() for part in text.split(",") if part.strip()]


def normalize_kind(kind: str) -> str:
    mapping = {
        "基本攻撃": "basic",
        "確率スキル": "probability_skill",
        "確率型スキル": "probability_skill",
        "規定回数スキル": "count_skill",
        "規定回数型スキル": "count_skill",
        "究極": "ultimate",
        "究極キュウキョク": "ultimate",
        "パッシブ": "passive",
    }
    return mapping.get(kind, kind)


def normalize_target(target: str) -> str:
    # 読み仮名付き表記（例：範囲ハンイ）にも軽く耐える。
    if "単体" in target:
        return "single"
    if "範囲" in target:
        return "area"
    return target


def normalize_damage_type(dtype: str) -> str:
    # 読み仮名付き表記（例：魔法マホウ）にも軽く耐える。
    if "物理" in dtype:
        return "physical"
    if "魔法" in dtype:
        return "magic"
    return dtype


def japanese_target(target: str) -> str:
    return {"single": "単体", "area": "範囲"}.get(target, target)


def japanese_damage_type(dtype: str) -> str:
    return {"physical": "物理", "magic": "魔法"}.get(dtype, dtype)


def japanese_action_kind(kind: str) -> str:
    return {
        "basic": "基本攻撃",
        "probability_skill": "確率スキル",
        "count_skill": "規定回数スキル",
        "ultimate": "究極",
        "passive": "パッシブ",
    }.get(kind, kind)


@dataclass
class UnitConfig:
    unit_id: str
    unit_name: str
    base_attack: float
    base_speed: float
    fairy_bow_multiplier: float
    shared_speed_multiplier: float
    ultimate_type: str
    ultimate_max_gauge: float
    trial_seconds: float
    trial_count: int
    rounding_digits: int


@dataclass
class ActionConfig:
    unit_id: str
    action_id: str
    action_name: str
    action_kind: str
    damage_multiplier_percent: Optional[float]
    fixed_frames: Optional[float]
    probability: float
    required_count: int
    count_targets: List[str]
    target_type: str
    damage_type: str
    has_damage: bool
    has_basic_attr: bool
    has_skill_attr: bool
    has_ultimate_attr: bool
    notes: str = ""
    # 1行動のダメージを属性別に分割する場合の各倍率。未指定なら従来どおり単一倍率で計算。
    basic_attr_component_percent: Optional[float] = None
    skill_attr_component_percent: Optional[float] = None


@dataclass
class Multipliers:
    single_multiplier: float = 1.0
    area_multiplier: float = 1.0
    physical_multiplier: float = 1.0
    magic_multiplier: float = 1.0
    secret_book_bonus: float = 0.0
    basic_attr_multiplier: float = 1.0
    ultimate_attr_multiplier: float = 1.0
    defense_reduction_multiplier: float = 1.0
    final_damage_multiplier: float = 1.0
    # スキル属性ダメージに対するユニット固有補正。通常ユニットは1.0。
    skill_attr_damage_multiplier: float = 1.0


@dataclass
class CriticalConfig:
    critical_rate: float = 0.0
    physical_crit_multiplier: float = 1.0
    magic_crit_multiplier: float = 1.0


@dataclass
class ActiveEffect:
    effect_name: str
    effect_stat: str
    operation: str
    value: float
    target_action_ids: List[str] = field(default_factory=list)
    target_action_attrs: List[str] = field(default_factory=list)
    target_damage_type: str = ""
    start_frame: float = 0.0
    end_frame: Optional[float] = None
    remaining_count: Optional[int] = None
    applies_to_self_action: bool = True
    created_serial: int = 0


@dataclass
class DamageSnapshot:
    has_basic_attr: bool
    has_skill_attr: bool
    has_ultimate_attr: bool
    final_damage_multiplier_extra: float
    basic_attr_multiplier_extra: float
    crit_multiplier: float
    is_critical: bool
    target_type: str
    damage_multiplier_percent: Optional[float]


@dataclass
class TrialResult:
    trial_index: int
    total_damage: float = 0.0
    elapsed_frames: float = 0.0
    elapsed_seconds: float = 0.0
    dps: float = 0.0
    action_counts: Dict[str, int] = field(default_factory=dict)
    action_damage: Dict[str, float] = field(default_factory=dict)
    target_damage: Dict[str, float] = field(default_factory=dict)
    damage_type_damage: Dict[str, float] = field(default_factory=dict)
    attr_damage: Dict[str, float] = field(default_factory=dict)
    critical_count: int = 0
    probability_roll_count: int = 0
    probability_hit_count: int = 0
    count_skill_cast_count: int = 0
    ultimate_cast_count: int = 0
    ct_reduction_count: int = 0
    ct_reduction_seconds: float = 0.0
    ultimate_single_count: int = 0
    ultimate_area_count: int = 0
    ultimate_area_critical_count: int = 0
    mini_summon_skill_cast_count: int = 0
    mini_summon_count: int = 0
    mini_bonus_summon_count: int = 0
    mini_time_expire_count: int = 0
    mini_ultimate_consume_count: int = 0
    mini_max_alive_count: int = 0
    king_summon_count: int = 0
    king_time_expire_count: int = 0
    king_max_alive_count: int = 0
    rei_pierce_roll_count: int = 0
    rei_pierce_hit_count: int = 0
    lucky_stone_count: int = 0
    lucky_stone_bonus_count: int = 0
    topvein_arrow_extract_count: int = 0
    topvein_burst_extra_count: int = 0
    topvein_ultimate_buff_count: int = 0
    maou_fire_mark_count: int = 0
    pulse_overheat_buff_count: int = 0
    pulse_overheat_delayed_damage_count: int = 0
    pulse_overheat_boost_gain_damage: float = 0.0
    pulse_overheat_window_actual_damage: float = 0.0
    pulse_overheat_delayed_damage_total: float = 0.0
    timed_ultimate_window_damage: float = 0.0
    timed_ultimate_window_action_count: int = 0
    cat_mana_gain: float = 0.0
    cat_sp_gain: float = 0.0
    cat_sp_gain_by_second: Dict[int, float] = field(default_factory=dict)
    cat_magic_damage_bonus_pct_seconds: Dict[int, float] = field(default_factory=dict)
    lancelot_percentage_damage_by_source_by_second: Dict[str, Dict[int, float]] = field(default_factory=dict)
    emily_buff_count: int = 0
    magic_scholar_accumulated_damage_total: float = 0.0
    magic_scholar_echo_damage_total: float = 0.0
    magic_scholar_echo_count: int = 0
    damage_taken_increase_pct_seconds: Dict[str, Dict[int, float]] = field(default_factory=dict)
    effect_active_frames_by_name: Dict[str, float] = field(default_factory=dict)
    effect_descriptors: Dict[str, Dict[str, Any]] = field(default_factory=dict)


@dataclass
class SimulationInput:
    unit: UnitConfig
    actions: List[ActionConfig]
    multipliers: Multipliers
    critical: CriticalConfig
    special_settings: Dict[str, Any] = field(default_factory=dict)


def read_records(xlsx_path: Path, sheet_name: str) -> List[Dict[str, Any]]:
    wb = load_workbook(xlsx_path, data_only=True, read_only=True)
    if sheet_name not in wb.sheetnames:
        return []
    ws = wb[sheet_name]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return []
    headers = [as_str(h) for h in rows[0]]
    records = []
    for row in rows[1:]:
        if not any(not is_blank(v) for v in row):
            continue
        rec = {headers[i]: row[i] if i < len(row) else None for i in range(len(headers)) if headers[i]}
        records.append(rec)
    return records


def read_special_settings(xlsx_path: Path, level: Optional[int] = None) -> Dict[str, Any]:
    """特殊設定シートを key/value 形式で読み込む。

    想定形式は A列=項目、B列=値。シートがない場合は空辞書。
    後方互換のため、「特殊仕様設定」シート名にも対応する。
    """
    wb = load_workbook(xlsx_path, data_only=True, read_only=True)
    sheet_name = None
    candidates = ([f"特殊設定_Lv{level}", f"特殊仕様設定_Lv{level}"] if level is not None else []) + ["特殊設定", "特殊仕様設定"]
    for candidate in candidates:
        if candidate in wb.sheetnames:
            sheet_name = candidate
            break
    if sheet_name is None:
        return {}
    ws = wb[sheet_name]
    out: Dict[str, Any] = {}
    for row in ws.iter_rows(min_row=2, values_only=True):
        key = as_str(row[0] if len(row) > 0 else None)
        if not key:
            continue
        out[key] = row[1] if len(row) > 1 else None
    return out


def setting_bool(settings: Dict[str, Any], key: str, default: bool = False) -> bool:
    if key not in settings:
        return default
    return as_bool(settings.get(key), default)


def setting_float(settings: Dict[str, Any], key: str, default: float = 0.0) -> float:
    if key not in settings:
        return default
    return as_float(settings.get(key), default)


def setting_percent_bonus(settings: Dict[str, Any], key: str, default: float = 0.0) -> float:
    """+150% のような設定値を 1.5 として読む。

    Excelで 150% と入力されて数値 1.5 として保存された場合も、
    文字列 "150%" として保存された場合も同じ意味になる。
    また、数値 150 と入っていた場合は 150% と見なす。
    """
    if key not in settings or is_blank(settings.get(key)):
        return default
    value = settings.get(key)
    if isinstance(value, str):
        text = value.strip().replace("％", "%")
        if text.endswith("%"):
            return float(text[:-1].strip()) / 100.0
        num = float(text)
    else:
        num = float(value)
    # 150 のような入力は 150%、1.5 や 0.5 はExcelの百分率/小数入力としてそのまま扱う。
    if abs(num) > 10:
        return num / 100.0
    return num


def mana_auto_gain_per_second(settings: Dict[str, Any]) -> float:
    """マナ型究極の時間経過回復量。基礎1マナ/秒にマナ回復速度ボーナスを加える。"""
    return max(0.0, 1.0 + setting_percent_bonus(settings, "マナ回復速度", 0.0))


def ultimate_enabled(settings: Dict[str, Any]) -> bool:
    """特殊設定!究極使用。未指定時はON。OFF/無効/FALSE/0 で究極を完全に発動しない。"""
    return setting_bool(settings, "究極使用", True)


def load_simulation_input(xlsx_path: Path, unit_id: Optional[str] = None, level: Optional[int] = None) -> SimulationInput:
    wb_names = load_workbook(xlsx_path, data_only=True, read_only=True)
    has_level_sheets = level is not None and f"ユニット_Lv{level}" in wb_names.sheetnames
    wb_names.close()
    def input_records(name: str) -> List[Dict[str, Any]]:
        return read_records(xlsx_path, f"{name}_Lv{level}" if has_level_sheets else name)
    unit_records = input_records("ユニット")
    if not unit_records:
        raise ValueError("ユニット シートにデータがありません。")
    if unit_id is None:
        unit_rec = unit_records[0]
        unit_id = as_str(unit_rec.get("ユニットID"))
    else:
        unit_rec = next((r for r in unit_records if as_str(r.get("ユニットID")) == unit_id), None)
        if unit_rec is None:
            raise ValueError(f"ユニットID={unit_id} が ユニット シートに見つかりません。")

    unit = UnitConfig(
        unit_id=as_str(unit_rec.get("ユニットID")),
        unit_name=as_str(unit_rec.get("ユニット名")),
        base_attack=as_float(unit_rec.get("基礎攻撃力")),
        base_speed=as_float(unit_rec.get("基礎攻撃速度")),
        fairy_bow_multiplier=as_float(unit_rec.get("妖精の弓倍率"), 1.0),
        shared_speed_multiplier=as_float(unit_rec.get("共有攻撃速度倍率"), 1.0),
        ultimate_type=as_str(unit_rec.get("究極タイプ"), "クールタイム"),
        ultimate_max_gauge=as_float(unit_rec.get("究極必要値")),
        trial_seconds=as_float(unit_rec.get("試行秒数"), 5000.0),
        trial_count=as_int(unit_rec.get("試行回数"), 100),
        rounding_digits=as_int(unit_rec.get("丸め桁"), ROUND_DIGITS_DEFAULT),
    )

    actions: List[ActionConfig] = []
    for r in input_records("行動"):
        if as_str(r.get("ユニットID")) != unit.unit_id:
            continue
        dmg = None if is_blank(r.get("ダメージ倍率%")) else as_float(r.get("ダメージ倍率%"))
        fixed = None if is_blank(r.get("固定フレーム")) else as_float(r.get("固定フレーム"))
        actions.append(ActionConfig(
            unit_id=unit.unit_id,
            action_id=as_str(r.get("行動ID")),
            action_name=as_str(r.get("行動名")),
            action_kind=normalize_kind(as_str(r.get("行動種類"))),
            damage_multiplier_percent=dmg,
            fixed_frames=fixed,
            probability=as_float(r.get("発動確率"), 0.0),
            required_count=as_int(r.get("必要回数"), 0),
            count_targets=split_ids(r.get("カウント対象行動ID")),
            target_type=normalize_target(as_str(r.get("対象"), "単体")),
            damage_type=normalize_damage_type(as_str(r.get("ダメージ種別"), "物理")),
            has_damage=as_bool(r.get("ダメージあり"), False),
            has_basic_attr=as_bool(r.get("基本攻撃属性"), False),
            has_skill_attr=as_bool(r.get("スキル属性"), False),
            has_ultimate_attr=as_bool(r.get("究極属性"), False),
            notes=as_str(r.get("備考")),
            basic_attr_component_percent=None if is_blank(r.get("基本攻撃属性部分倍率%")) else as_float(r.get("基本攻撃属性部分倍率%")),
            skill_attr_component_percent=None if is_blank(r.get("スキル属性部分倍率%")) else as_float(r.get("スキル属性部分倍率%")),
        ))

    if not actions:
        raise ValueError("行動 シートに対象ユニットの行動がありません。")
    for action in actions:
        split_values = [v for v in (action.basic_attr_component_percent, action.skill_attr_component_percent) if v is not None]
        if split_values:
            split_total = sum(split_values)
            if action.damage_multiplier_percent is not None and abs(split_total - action.damage_multiplier_percent) > 1e-6:
                raise ValueError(
                    f"{action.action_name}: 属性別部分倍率の合計({split_total:g}%)と"
                    f"ダメージ倍率({action.damage_multiplier_percent:g}%)が一致しません。"
                )
    action_ids = {a.action_id for a in actions}
    for action in actions:
        for target in action.count_targets:
            if target not in action_ids:
                raise ValueError(f"{action.action_id} のカウント対象行動IDに未定義の行動IDがあります: {target}")

    mult_rec = next((r for r in input_records("倍率") if as_str(r.get("ユニットID")) == unit.unit_id), {})
    multipliers = Multipliers(
        single_multiplier=as_float(mult_rec.get("単体倍率"), 1.0),
        area_multiplier=as_float(mult_rec.get("範囲倍率"), 1.0),
        physical_multiplier=as_float(mult_rec.get("物理倍率"), 1.0),
        magic_multiplier=as_float(mult_rec.get("魔法倍率"), 1.0),
        secret_book_bonus=as_float(mult_rec.get("秘伝書ボーナス"), 0.0),
        basic_attr_multiplier=as_float(mult_rec.get("基本攻撃属性倍率"), 1.0),
        ultimate_attr_multiplier=as_float(mult_rec.get("究極属性倍率"), 1.0),
        defense_reduction_multiplier=as_float(mult_rec.get("防御減少倍率"), 1.0),
        final_damage_multiplier=as_float(mult_rec.get("最終ダメージ倍率"), 1.0),
        skill_attr_damage_multiplier=as_float(mult_rec.get("スキル属性ダメージ補正"), 1.0),
    )

    crit_rec = next((r for r in input_records("クリティカル") if as_str(r.get("ユニットID")) == unit.unit_id), {})
    critical = CriticalConfig(
        critical_rate=as_float(crit_rec.get("クリティカル率"), 0.0),
        physical_crit_multiplier=as_float(crit_rec.get("物理クリティカル倍率"), 1.0),
        magic_crit_multiplier=as_float(crit_rec.get("魔法クリティカル倍率"), 1.0),
    )

    special_settings = read_special_settings(xlsx_path, level if has_level_sheets else None)

    if unit.unit_id == "15011":
        # トップヴェイン：設定Excel側の旧IDや自己参照カウントに耐えるため補正。
        # 黄金の矢は基本攻撃2回ごとの規定回数スキルとして扱う。
        for a in actions:
            if a.action_id == "15011-0" and a.count_targets == ["15011-0"]:
                a.count_targets = ["15011-2"]
            if a.action_id == "15011-4" and a.fixed_frames is None:
                a.fixed_frames = 2.0
        enemy_def = setting_float(special_settings, "敵Wave防御値", 105.0)
        burst_extra_percent = enemy_def * 100.0
        if "15011-3追加" not in {a.action_id for a in actions}:
            burst_action = next((a for a in actions if a.action_id == "15011-3"), None)
            actions.append(ActionConfig(
                unit_id=unit.unit_id,
                action_id="15011-3追加",
                action_name="破裂の矢_防御値追加",
                action_kind="passive",
                damage_multiplier_percent=burst_extra_percent,
                fixed_frames=None,
                probability=0.0,
                required_count=0,
                count_targets=[],
                target_type=burst_action.target_type if burst_action else "single",
                damage_type=burst_action.damage_type if burst_action else "physical",
                has_damage=True,
                has_basic_attr=False,
                has_skill_attr=False,
                has_ultimate_attr=False,
                notes=f"敵Wave防御値{enemy_def}×100%={burst_extra_percent}%の追加ダメージ。基本/スキル/究極属性なし。",
            ))

    if unit.unit_id == "15006":
        # 魔王ドラゴン：火炎の印は行動フレームを持たない瞬間effectとして扱う。
        # 15006-2/15006-3/15006-4が合計5回発動するたび、2500%魔法ダメージを発生させる。
        unit.unit_name = "魔王ドラゴン"
        for a in actions:
            if a.action_id == "15006-0":
                a.action_name = "火炎の印"
                a.action_kind = "passive"
                a.damage_multiplier_percent = 2500.0
                a.fixed_frames = None
                a.probability = 0.0
                a.required_count = a.required_count or 5
                if not a.count_targets:
                    a.count_targets = ["15006-2", "15006-3", "15006-4"]
                a.target_type = "single"
                a.damage_type = "magic"
                a.has_damage = True
                a.has_basic_attr = False
                a.has_skill_attr = True
                a.has_ultimate_attr = False
                a.notes = "フレームなしeffect。対象スキルが5回発動するたび、2500%魔法ダメージ。スキル属性あり。"

    if unit.unit_id == "152102":
        # バットマン打者：特殊設定!バット強化(10～20、デフォルト15)によって
        # 竜巻スマッシュの倍率、および究極ホームラン乱打の倍率/モーションを上書きする。
        unit.unit_name = "バットマン打者"
        raw_bat = setting_float(special_settings, "バット強化", 15.0)
        bat_level = int(raw_bat)
        bat_level = max(10, min(20, bat_level))
        special_settings["バット強化"] = bat_level
        ultimate_table = {
            10: (90.0, 65000.0),
            11: (90.0, 65500.0),
            12: (105.0, 79200.0),
            13: (105.0, 79800.0),
            14: (120.0, 93800.0),
            15: (120.0, 94500.0),
            16: (150.0, 108800.0),
            17: (150.0, 109600.0),
            18: (170.0, 124200.0),
            19: (170.0, 125100.0),
            20: (200.0, 140000.0),
        }
        ultimate_frames, ultimate_damage = ultimate_table[bat_level]
        tornado_damage = 25000.0 + 80.0 * bat_level
        for a in actions:
            if a.action_id == "152102-1" or a.action_name == "竜巻スマッシュ":
                a.action_id = "152102-1"
                a.action_name = "竜巻スマッシュ"
                a.action_kind = "count_skill"
                a.damage_multiplier_percent = tornado_damage
                a.notes = f"バット強化{bat_level}: 25000 + 80×{bat_level} = {tornado_damage}%"
            elif a.action_id == "152102-2" or a.action_name == "ホームラン乱打":
                a.action_id = "152102-2"
                a.action_name = "ホームラン乱打"
                a.action_kind = "ultimate"
                a.fixed_frames = ultimate_frames
                a.damage_multiplier_percent = ultimate_damage
                a.notes = f"バット強化{bat_level}: モーション{ultimate_frames}F、ダメージ{ultimate_damage}%"


    if unit.unit_id == "14002":
        # ドクターパルス：4機のドローンが基本攻撃/スキルを並列実行するため、
        # 非究極攻撃の実ダメージと行動回数は集計時に4倍する。究極のバフは共有し、
        # 400F中は全ドローンに最終ダメージ2倍と速度上昇を適用する。
        # 400F後の40Fモーションで発生する追加32000%魔法ダメージは1回のみで、
        # ドローン数倍率と過熱中の最終ダメージ2倍を適用しない。
        unit.unit_name = "ドクターパルス"
        for a in actions:
            if a.action_id == "14002-2" or a.action_name == "過熱":
                a.action_id = "14002-2"
                a.action_name = "過熱"
                a.action_kind = "ultimate"
                a.fixed_frames = 0.0
                a.damage_multiplier_percent = 32000.0
                a.has_damage = False
                a.has_basic_attr = False
                a.has_skill_attr = True
                a.has_ultimate_attr = True
                a.notes = "発動時モーションなし。開始から400Fまでは通常行動継続＋最終ダメージ2倍＋速度上昇。400F後に40Fモーションで32000%魔法ダメージ。"

    if unit.unit_id == "5115":
        # ロケッチュー（変身後）。ユーザー指定の戦闘値を優先。
        # 究極クールタイム80秒は同梱の基礎テーブル値を採用。
        unit.unit_name = "ロケッチュー"
        unit.ultimate_type = "クールタイム"
        unit.ultimate_max_gauge = 80.0
        for a in actions:
            if a.action_name == "基本攻撃":
                a.action_id = "5115-0"; a.action_kind = "basic"
                a.damage_multiplier_percent = 100.0; a.fixed_frames = None; a.probability = 0.0
                a.required_count = 0; a.count_targets = []; a.target_type = "single"; a.damage_type = "physical"
                a.has_damage = True; a.has_basic_attr = True; a.has_skill_attr = False; a.has_ultimate_attr = False
                a.notes = "攻撃速度からフレーム算出"
            elif a.action_name == "チューチュービーム":
                a.action_id = "5115-1"; a.action_kind = "probability_skill"
                a.damage_multiplier_percent = 6000.0; a.fixed_frames = 40.0; a.probability = 0.10
                a.required_count = 0; a.count_targets = []; a.target_type = "area"; a.damage_type = "physical"
                a.has_damage = True; a.has_basic_attr = False; a.has_skill_attr = True; a.has_ultimate_attr = False
                a.notes = "発動率10%"
            elif a.action_name == "超爆破ロケット":
                a.action_id = "5115-2"; a.action_kind = "count_skill"
                a.damage_multiplier_percent = 16000.0; a.fixed_frames = 44.0; a.probability = 0.0
                a.required_count = 15; a.count_targets = ["5115-0", "5115-1"]
                a.target_type = "area"; a.damage_type = "physical"
                a.has_damage = True; a.has_basic_attr = False; a.has_skill_attr = True; a.has_ultimate_attr = False
                a.notes = "基本攻撃またはチューチュービームが合計15回発動するたびに発動。特殊設定で有無を切替。"
            elif a.action_name == "ミニチュー":
                a.action_id = "5115-3"; a.action_kind = "ultimate"
                a.damage_multiplier_percent = 70000.0; a.fixed_frames = 60.0; a.probability = 0.0
                a.required_count = 0; a.count_targets = []; a.target_type = "area"; a.damage_type = "physical"
                a.has_damage = True; a.has_basic_attr = False; a.has_skill_attr = False; a.has_ultimate_attr = True
                a.notes = "究極。クールタイム80秒。"

    return SimulationInput(unit, actions, multipliers, critical, special_settings)


class DPSSimulator:
    def __init__(self, sim_input: SimulationInput, seed: int = 12345):
        self.input = sim_input
        self.seed = seed
        self.tar_contaminant_expiries: List[float] = []
        self.digits = sim_input.unit.rounding_digits
        self.bird_mark_bonus_action = None
        if sim_input.unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS:
            bonus_action_id = f"{sim_input.unit.unit_id}-5"
            self.bird_mark_bonus_action = next((a for a in sim_input.actions if a.action_id == bonus_action_id), None)
            if self.bird_mark_bonus_action is None:
                self.bird_mark_bonus_action = ActionConfig(
                    unit_id=sim_input.unit.unit_id,
                    action_id=bonus_action_id,
                    action_name="トリックトークン_印追加",
                    action_kind="passive",
                    damage_multiplier_percent=2600.0,
                    fixed_frames=None,
                    probability=0.0,
                    required_count=0,
                    count_targets=[],
                    target_type="single",
                    damage_type="magic",
                    has_damage=True,
                    has_basic_attr=False,
                    has_skill_attr=True,
                    has_ultimate_attr=False,
                    notes="トリックトークン発動時、印が有効なら追加2600%魔法ダメージ。スキルBの+110%は適用しない。",
                )
                sim_input.actions.append(self.bird_mark_bonus_action)
        self.actions_by_id = {a.action_id: a for a in sim_input.actions}
        self.sennin_orb_action = self.actions_by_id.get(f"{sim_input.unit.unit_id}-5") if sim_input.unit.unit_id in SENNIN_KUN_UNIT_IDS else None
        self.sennin_ult_bonus_action = self.actions_by_id.get(f"{sim_input.unit.unit_id}-6") if sim_input.unit.unit_id in SENNIN_KUN_UNIT_IDS else None
        self.basic_actions = [a for a in sim_input.actions if a.action_kind == "basic"]
        self.probability_actions = [a for a in sim_input.actions if a.action_kind == "probability_skill"]
        self.rei_pierce_action = self.actions_by_id.get("15026-2") if sim_input.unit.unit_id == "15026" else None
        self.topvein_extract_action = self.actions_by_id.get("15011-1") if sim_input.unit.unit_id == "15011" else None
        self.topvein_burst_extra_action = self.actions_by_id.get("15011-3追加") if sim_input.unit.unit_id == "15011" else None
        self.maou_fire_mark_action = self.actions_by_id.get("15006-0") if sim_input.unit.unit_id == "15006" else None
        self.dragon_skill_mark_action = self.actions_by_id.get(f"{sim_input.unit.unit_id}-4") if sim_input.unit.unit_id in DRAGON_LEVEL_UNIT_IDS else None
        self.count_actions = [
            a for a in sim_input.actions
            if a.action_kind == "count_skill"
            and not (sim_input.unit.unit_id == "15026" and a.action_id == "15026-2")
            and not (sim_input.unit.unit_id == "15006" and a.action_id == "15006-0")
            and not (sim_input.unit.unit_id == "5115" and a.action_id == "5115-2" and not setting_bool(sim_input.special_settings, "超爆破ロケット", True))
            and not (sim_input.unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS and a.action_id.endswith("-5"))
        ]
        self.ultimate_actions = [a for a in sim_input.actions if a.action_kind == "ultimate"]
        if len(self.basic_actions) != 1:
            raise ValueError("基本攻撃は1つだけ必要です。")
        if len(self.ultimate_actions) > 1:
            raise ValueError("究極は最大1つまで対応です。")

    def _round(self, value: float) -> float:
        return r6(value, self.digits)

    def accumulate_vulnerability_intervals(
        self,
        result: TrialResult,
        intervals: Dict[str, List[Tuple[float, float, float]]],
        max_frames: float,
    ) -> None:
        """Convert vulnerability intervals into per-second percentage-seconds, clipped to the trial horizon."""
        if self.input.unit.unit_id not in DAMAGE_EFFECT_TRACKING_UNIT_IDS:
            return
        seconds: Dict[str, Dict[int, float]] = {source: {} for source in intervals}
        for source, source_intervals in intervals.items():
            for start, end, percent in source_intervals:
                start = max(0.0, start)
                end = min(max_frames, end)
                if end <= start:
                    continue
                first_second = int(start // FRAMES_PER_SECOND)
                final_second = int((end - 1e-9) // FRAMES_PER_SECOND)
                for second in range(first_second, final_second + 1):
                    bucket_start = second * FRAMES_PER_SECOND
                    bucket_end = min(max_frames, bucket_start + FRAMES_PER_SECOND)
                    overlap = max(0.0, min(end, bucket_end) - max(start, bucket_start))
                    if overlap:
                        seconds[source][second] = seconds[source].get(second, 0.0) + (percent / 100.0) * (overlap / FRAMES_PER_SECOND)
        result.damage_taken_increase_pct_seconds = seconds

    def accumulate_cat_magic_bonus_intervals(
        self,
        result: TrialResult,
        intervals: List[Tuple[float, float, float]],
        max_frames: float,
    ) -> None:
        """Convert Cat Mage's magic-damage buff intervals into per-second percentage-seconds."""
        if self.input.unit.unit_id != "4006":
            return
        seconds: Dict[int, float] = {}
        for start, end, percent in intervals:
            start = max(0.0, start)
            end = min(max_frames, end)
            if end <= start:
                continue
            first_second = int(start // FRAMES_PER_SECOND)
            final_second = int((end - 1e-9) // FRAMES_PER_SECOND)
            for second in range(first_second, final_second + 1):
                bucket_start = second * FRAMES_PER_SECOND
                bucket_end = min(max_frames, bucket_start + FRAMES_PER_SECOND)
                overlap = max(0.0, min(end, bucket_end) - max(start, bucket_start))
                if overlap:
                    seconds[second] = seconds.get(second, 0.0) + (percent / 100.0) * (overlap / FRAMES_PER_SECOND)
        result.cat_magic_damage_bonus_pct_seconds = seconds

    def effect_targets_action(self, eff: ActiveEffect, action: ActionConfig, attrs: Optional[Tuple[bool, bool, bool]] = None) -> bool:
        if eff.target_action_ids and action.action_id not in eff.target_action_ids:
            return False
        if eff.target_damage_type and action.damage_type != eff.target_damage_type:
            return False
        if eff.target_action_attrs:
            has_basic, has_skill, has_ultimate = attrs if attrs else (action.has_basic_attr, action.has_skill_attr, action.has_ultimate_attr)
            attr_map = {"basic_attr": has_basic, "skill_attr": has_skill, "ultimate_attr": has_ultimate}
            if not any(attr_map.get(attr, False) for attr in eff.target_action_attrs):
                return False
        return True

    def effect_is_active_for_action(self, eff: ActiveEffect, action: ActionConfig, now: float, serial: int) -> bool:
        if eff.end_frame is not None and not (eff.start_frame <= now < eff.end_frame):
            return False
        if eff.remaining_count is not None and eff.remaining_count <= 0:
            return False
        if eff.created_serial == serial and not eff.applies_to_self_action:
            return False
        return self.effect_targets_action(eff, action)

    def expire_effects(self, active_effects: List[ActiveEffect], now: float) -> List[ActiveEffect]:
        kept = []
        for eff in active_effects:
            if eff.end_frame is not None and now >= eff.end_frame:
                continue
            if eff.remaining_count is not None and eff.remaining_count <= 0:
                continue
            kept.append(eff)
        return kept

    def topvein_ultimate_effect_active(self, active_effects: List[ActiveEffect], now: float) -> bool:
        return any(e.effect_name == "終末の時_15秒効果" and e.start_frame <= now < (e.end_frame or now) for e in active_effects)

    def topvein_speed_ramp_multiplier(self, active_effects: List[ActiveEffect], now: float) -> float:
        """トップヴェイン究極中の最終速度倍率。1Fごとに+0.417%、最大3.502倍。"""
        for eff in active_effects:
            if eff.effect_name != "終末の時_15秒効果":
                continue
            if not (eff.start_frame <= now < (eff.end_frame or now)):
                continue
            elapsed = min(max(now - eff.start_frame, 0.0), 600.0)
            return min(1.751, 1.0 + 0.002085 * elapsed)
        return 1.0

    def activate_topvein_ultimate_effect(self, active_effects: List[ActiveEffect], start_frame: float, serial: int) -> List[ActiveEffect]:
        active_effects = [e for e in active_effects if e.effect_name != "終末の時_15秒効果"]
        active_effects.append(ActiveEffect(
            effect_name="終末の時_15秒効果",
            effect_stat="topvein_ultimate",
            operation="set",
            value=1.0,
            start_frame=start_frame,
            end_frame=self._round(start_frame + 15.0 * FRAMES_PER_SECOND),
            created_serial=serial,
        ))
        return active_effects

    def pulse_overheat_effect_active(self, active_effects: List[ActiveEffect], now: float) -> bool:
        return any(e.effect_name == "過熱_400F効果" and e.start_frame <= now < (e.end_frame or now) for e in active_effects)

    def pulse_overheat_speed_multiplier(self, active_effects: List[ActiveEffect], now: float) -> float:
        """ドクターパルス究極「過熱」中の最終速度倍率。1Fごとに+0.6%、250Fで2.5倍、400Fまで保持。"""
        for eff in active_effects:
            if eff.effect_name != "過熱_400F効果":
                continue
            if not (eff.start_frame <= now < (eff.end_frame or now)):
                continue
            elapsed = max(now - eff.start_frame, 0.0)
            return min(2.5, 1.0 + 0.006 * elapsed)
        return 1.0

    def timed_ultimate_window_active(self, active_effects: List[ActiveEffect], now: float) -> bool:
        """「何秒間」系の究極効果中かどうか。

        ここで拾うのは、効果時間中に通常行動や追加ダメージが発生した場合、
        その実ダメージがDPS全体の何割を占めるかを確認するための集計用フラグ。
        現在の対象は原始バンバの力の解放、トップヴェインの終末の時、
        ドクターパルスの過熱。
        """
        names = {"終末の時_15秒効果", "過熱_400F効果", "妖精王エミリー_10秒強化"}
        for eff in active_effects:
            if eff.effect_name in names or eff.effect_name.startswith("力の解放_"):
                if eff.start_frame <= now < (eff.end_frame or now):
                    return True
        return False

    def record_timed_ultimate_window_damage(self, result: TrialResult, damage: float, active_effects: List[ActiveEffect], frame: float) -> None:
        if damage > 0 and self.timed_ultimate_window_active(active_effects, frame):
            result.timed_ultimate_window_damage = self._round(result.timed_ultimate_window_damage + damage)
            result.timed_ultimate_window_action_count += 1

    def activate_pulse_overheat_effect(self, active_effects: List[ActiveEffect], start_frame: float, serial: int) -> List[ActiveEffect]:
        # 上書き型。新しい過熱が発動した場合は、速度/最終ダメージ効果を更新する。
        active_effects = [e for e in active_effects if e.effect_name != "過熱_400F効果"]
        active_effects.append(ActiveEffect(
            effect_name="過熱_400F効果",
            effect_stat="pulse_overheat",
            operation="set",
            value=1.0,
            start_frame=start_frame,
            end_frame=self._round(start_frame + 400.0),
            created_serial=serial,
        ))
        return active_effects

    def activate_emily_ultimate_effect(self, active_effects: List[ActiveEffect], start_frame: float, serial: int, result: TrialResult) -> List[ActiveEffect]:
        """妖精王エミリー：究極48Fモーション終了後から10秒間、各種能力を強化する。"""
        active_effects = [e for e in active_effects if e.effect_name != "妖精王エミリー_10秒強化"]
        end_frame = self._round(start_frame + 10.0 * FRAMES_PER_SECOND)
        critical_rate_bonus = setting_float(self.input.special_settings, "究極_クリティカル率上昇幅%", 15.0) / 100.0
        physical_crit_bonus = setting_float(self.input.special_settings, "究極_物理クリティカル倍率上昇幅%", 30.0) / 100.0
        fairy_bow_bonus = setting_float(self.input.special_settings, "究極_妖精の弓倍率加算", 0.30)
        for stat, value, operation, target_damage_type in [
            ("critical_rate", critical_rate_bonus, "add", ""),
            ("physical_crit_multiplier", physical_crit_bonus, "add", "physical"),
            ("speed_bonus", fairy_bow_bonus, "add", ""),
        ]:
            active_effects.append(ActiveEffect(
                effect_name="妖精王エミリー_10秒強化",
                effect_stat=stat,
                operation=operation,
                value=value,
                target_damage_type=target_damage_type,
                start_frame=start_frame,
                end_frame=end_frame,
                applies_to_self_action=True,
                created_serial=serial,
            ))
        result.emily_buff_count += 1
        return active_effects

    def add_start_effects(self, action: ActionConfig, active_effects: List[ActiveEffect], now: float, serial: int) -> List[ActiveEffect]:
        uid = self.input.unit.unit_id
        if uid in MAGIC_SCHOLAR_UNIT_IDS and action.action_kind == "ultimate":
            active_effects = [e for e in active_effects if e.effect_name != "魔導学者ビリ_最終実験強化"]
            multiplier = setting_float(self.input.special_settings, "最終実験_ダメージ倍率", 1.25 if uid.endswith("L6") else 1.5)
            duration = setting_float(self.input.special_settings, "最終実験_持続秒", 10.0) * FRAMES_PER_SECOND
            active_effects.append(ActiveEffect(
                effect_name="魔導学者ビリ_最終実験強化",
                effect_stat="final_damage_multiplier",
                operation="multiply",
                value=multiplier,
                start_frame=now,
                end_frame=self._round(now + duration),
                applies_to_self_action=True,
                created_serial=serial,
            ))
        if uid in SENNIN_KUN_UNIT_IDS and action.action_kind == "ultimate":
            active_effects = [e for e in active_effects if e.effect_name != "仙人クン_究極全ダメージ1.5倍"]
            duration = setting_float(self.input.special_settings, "究極_効果持続秒", 10.0) * FRAMES_PER_SECOND
            active_effects.append(ActiveEffect(
                effect_name="仙人クン_究極全ダメージ1.5倍",
                effect_stat="final_damage_multiplier", operation="multiply", value=1.5,
                start_frame=now, end_frame=self._round(now + duration),
                applies_to_self_action=True, created_serial=serial,
            ))
        if uid == "15001" and action.action_id == "15001-2":
            # アッパーカット後：基本攻撃属性行動5回の基本攻撃属性倍率を2倍。
            active_effects = [e for e in active_effects if e.effect_name != "アッパーカット後_基本攻撃強化"]
            active_effects.append(ActiveEffect(
                effect_name="アッパーカット後_基本攻撃強化",
                effect_stat="basic_attr_multiplier",
                operation="multiply",
                value=2.0,
                target_action_attrs=["basic_attr"],
                remaining_count=5,
                start_frame=now,
                applies_to_self_action=False,
                created_serial=serial,
            ))
        if uid == "15001" and action.action_id == "15001-3":
            # 力の解放：10秒、全ダメージ2倍、基本攻撃へ究極属性付与、攻撃速度+0.30。
            active_effects = [e for e in active_effects if not e.effect_name.startswith("力の解放_")]
            end_frame = self._round(now + 10.0 * FRAMES_PER_SECOND)
            for name, stat, value, attrs in [
                ("力の解放_全ダメージ2倍", "final_damage_multiplier", 2.0, []),
                ("力の解放_基本攻撃へ究極属性付与", "grant_ultimate_attr", 1.0, ["basic_attr"]),
                ("力の解放_攻撃速度上昇", "speed_bonus", 0.30, ["basic_attr"]),
            ]:
                active_effects.append(ActiveEffect(
                    effect_name=name,
                    effect_stat=stat,
                    operation="multiply" if stat == "final_damage_multiplier" else "add",
                    value=value,
                    target_action_attrs=attrs,
                    start_frame=now,
                    end_frame=end_frame,
                    applies_to_self_action=True,
                    created_serial=serial,
                ))

        if uid in LANCELOT_UNIT_IDS and action.action_id == f"{uid}-2":
            # スキルB：次のスキルA/B/究極の直接魔法ダメージだけを1.25倍。割合ダメージやパッシブAは対象外。
            active_effects.append(ActiveEffect(
                effect_name=f"{uid}_スキルB次回魔法ダメージ1.25倍",
                effect_stat="final_damage_multiplier",
                operation="multiply",
                value=setting_float(self.input.special_settings, "スキルB_次回魔法ダメージ倍率", 1.25),
                target_action_ids=[f"{uid}-1", f"{uid}-2", f"{uid}-4"],
                remaining_count=1,
                start_frame=now,
                applies_to_self_action=False,
                created_serial=serial,
            ))

        if uid == "15023" and action.action_id == "15023-2":
            # キャプテンロカ：チャージショット後、次におこなう対象攻撃10回まで攻撃速度+15%。
            # +15%は乗算ではなく、妖精の弓倍率グループへ +0.15 加算する。
            active_effects = [e for e in active_effects if e.effect_name != "チャージショット_攻撃速度上昇"]
            active_effects.append(ActiveEffect(
                effect_name="チャージショット_攻撃速度上昇",
                effect_stat="speed_bonus",
                operation="add",
                value=0.15,
                target_action_ids=["15023-0", "15023-1", "15023-3", "15023-4"],
                remaining_count=10,
                start_frame=now,
                applies_to_self_action=False,
                created_serial=serial,
            ))
        return active_effects

    def final_speed(self, active_effects: List[ActiveEffect], action: ActionConfig, now: float, serial: int) -> float:
        # 魔導学者ビリは妖精の弓・共有速度・速度効果を無視し、4.0固定。
        if self.input.unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS:
            return 4.0
        speed_bonus = 0.0
        for eff in active_effects:
            if not self.effect_is_active_for_action(eff, action, now, serial):
                continue
            if eff.effect_stat == "speed_bonus":
                if eff.operation == "add":
                    speed_bonus += eff.value
                elif eff.operation == "multiply":
                    speed_bonus = (1.0 + speed_bonus) * eff.value - 1.0
        u = self.input.unit
        final_speed = u.base_speed * (u.fairy_bow_multiplier + speed_bonus) * u.shared_speed_multiplier
        if u.unit_id == "15011":
            final_speed *= self.topvein_speed_ramp_multiplier(active_effects, now)
        if u.unit_id == "14002":
            final_speed *= self.pulse_overheat_speed_multiplier(active_effects, now)
        # 妖精王エミリー：究極モーション終了後の10秒間、攻撃速度を1.3倍。
        for eff in active_effects:
            if self.effect_is_active_for_action(eff, action, now, serial) and eff.effect_stat == "speed_multiplier":
                if eff.operation == "multiply":
                    final_speed *= eff.value
                elif eff.operation == "set":
                    final_speed = u.base_speed * (u.fairy_bow_multiplier + speed_bonus) * u.shared_speed_multiplier * eff.value
        return self._round(final_speed)

    def action_frames(self, action: ActionConfig, active_effects: List[ActiveEffect], now: float, serial: int) -> float:
        # トップヴェインの「黄金の矢」は基本攻撃を置き換える行動のため、
        # 固有フレームを持たず、基本攻撃(15011-2)のフレームを採用する。
        if self.input.unit.unit_id == "15011" and action.action_id == "15011-0":
            basic = self.actions_by_id.get("15011-2")
            if basic is not None and basic.fixed_frames is not None:
                base_frames = basic.fixed_frames
                ramp = self.topvein_speed_ramp_multiplier(active_effects, now)
                if ramp > 1.0:
                    return self._round(base_frames / ramp)
                return self._round(base_frames)
            speed = self.final_speed(active_effects, action, now, serial)
            return self._round(FRAMES_PER_SECOND / speed)

        if action.fixed_frames is not None:
            # トップヴェインの終末の時は「最終速度」にかかる特殊速度効果なので、
            # 固定フレーム入力の通常/スキル行動にも究極中の速度倍率だけ反映する。
            if self.input.unit.unit_id == "15011" and action.action_kind != "ultimate":
                ramp = self.topvein_speed_ramp_multiplier(active_effects, now)
                if ramp > 1.0:
                    return self._round(action.fixed_frames / ramp)
            if self.input.unit.unit_id == "14002" and action.action_kind != "ultimate":
                ramp = self.pulse_overheat_speed_multiplier(active_effects, now)
                if ramp > 1.0:
                    return self._round(action.fixed_frames / ramp)
            return self._round(action.fixed_frames)
        speed = self.final_speed(active_effects, action, now, serial)
        return self._round(FRAMES_PER_SECOND / speed)

    def build_damage_snapshot(self, action: ActionConfig, active_effects: List[ActiveEffect], now: float, serial: int, rng: random.Random) -> DamageSnapshot:
        has_basic = action.has_basic_attr
        has_skill = action.has_skill_attr
        has_ultimate = action.has_ultimate_attr
        for eff in active_effects:
            if not self.effect_is_active_for_action(eff, action, now, serial):
                continue
            if eff.effect_stat == "grant_ultimate_attr":
                has_ultimate = True
            elif eff.effect_stat == "grant_basic_attr":
                has_basic = True
            elif eff.effect_stat == "grant_skill_attr":
                has_skill = True
        attrs = (has_basic, has_skill, has_ultimate)
        final_extra = 1.0
        basic_extra = 1.0
        for eff in active_effects:
            if not self.effect_is_active_for_action(eff, action, now, serial):
                continue
            if not self.effect_targets_action(eff, action, attrs=attrs):
                continue
            if eff.effect_stat == "final_damage_multiplier":
                if eff.operation == "multiply":
                    final_extra *= eff.value
                elif eff.operation == "add":
                    final_extra += eff.value
                elif eff.operation == "set":
                    final_extra = eff.value
            elif eff.effect_stat == "basic_attr_multiplier":
                if eff.operation == "multiply":
                    basic_extra *= eff.value
                elif eff.operation == "add":
                    basic_extra += eff.value
                elif eff.operation == "set":
                    basic_extra = eff.value

        if self.input.unit.unit_id == "14002" and self.pulse_overheat_effect_active(active_effects, now):
            final_extra *= 2.0

        # 鬼神忍者の究極は、ここで分岐後の対象・倍率を決める。
        target_type = action.target_type
        damage_multiplier_percent = action.damage_multiplier_percent
        uid = self.input.unit.unit_id
        # 群体タールの究極追加分は、発動時に有効な汚染物質の数で決まる。
        if uid in GROUP_TAR_UNIT_IDS and action.action_kind == "ultimate":
            active_contaminants = sum(1 for expiry in self.tar_contaminant_expiries if expiry > now)
            per_stack = setting_float(self.input.special_settings, "汚染物質1つあたり究極追加倍率%", 6500.0)
            damage_multiplier_percent = (damage_multiplier_percent or 0.0) + active_contaminants * per_stack
        if uid == "13007" and action.action_id == "13007-3":
            # 呼び出し側で分岐を事前決定するため、ここでは action の一時属性を参照する。
            target_type = getattr(action, "_runtime_target_type", "single")
            damage_multiplier_percent = getattr(action, "_runtime_damage_multiplier_percent", 50000.0)
        if uid in BOSS_BIRD_TELLER_UNIT_IDS and action.action_id == f"{uid}-3":
            damage_multiplier_percent = getattr(action, "_runtime_damage_multiplier_percent", action.damage_multiplier_percent)
        if uid in SENNIN_KUN_UNIT_IDS and action.action_id == f"{uid}-5":
            damage_multiplier_percent = getattr(action, "_runtime_damage_multiplier_percent", action.damage_multiplier_percent)

        is_critical = False
        crit_multiplier = 1.0
        if action.has_damage:
            crit = self.input.critical
            effective_crit_rate = crit.critical_rate
            effective_physical_crit_multiplier = crit.physical_crit_multiplier
            effective_magic_crit_multiplier = crit.magic_crit_multiplier
            for eff in active_effects:
                if not self.effect_is_active_for_action(eff, action, now, serial):
                    continue
                if eff.effect_stat == "critical_rate":
                    if eff.operation == "set":
                        effective_crit_rate = eff.value
                    elif eff.operation == "add":
                        effective_crit_rate += eff.value
                    elif eff.operation == "multiply":
                        effective_crit_rate *= eff.value
                elif eff.effect_stat == "physical_crit_multiplier" and action.damage_type == "physical":
                    if eff.operation == "set":
                        effective_physical_crit_multiplier = eff.value
                    elif eff.operation == "add":
                        effective_physical_crit_multiplier += eff.value
                    elif eff.operation == "multiply":
                        effective_physical_crit_multiplier *= eff.value
            effective_crit_rate = max(0.0, min(1.0, effective_crit_rate))
            if rng.random() < effective_crit_rate:
                is_critical = True
                crit_multiplier = effective_physical_crit_multiplier if action.damage_type == "physical" else effective_magic_crit_multiplier
                if uid == "13007" and action.action_id == "13007-3" and target_type == "area":
                    # 範囲版斬首だけ、クリティカル時に究極固有効果2.0を追加。
                    crit_multiplier *= 2.0

        return DamageSnapshot(
            has_basic_attr=has_basic,
            has_skill_attr=has_skill,
            has_ultimate_attr=has_ultimate,
            final_damage_multiplier_extra=self._round(final_extra),
            basic_attr_multiplier_extra=self._round(basic_extra),
            crit_multiplier=self._round(crit_multiplier),
            is_critical=is_critical,
            target_type=target_type,
            damage_multiplier_percent=damage_multiplier_percent,
        )

    def consume_count_effects(self, active_effects: List[ActiveEffect], action: ActionConfig, now: float, serial: int, snapshot: DamageSnapshot) -> List[ActiveEffect]:
        kept = []
        attrs = (snapshot.has_basic_attr, snapshot.has_skill_attr, snapshot.has_ultimate_attr)
        for eff in active_effects:
            if eff.remaining_count is None:
                kept.append(eff)
                continue
            if self.effect_is_active_for_action(eff, action, now, serial) and self.effect_targets_action(eff, action, attrs=attrs):
                eff.remaining_count -= 1
            if eff.remaining_count is None or eff.remaining_count > 0:
                kept.append(eff)
        return kept

    def calculate_split_damage_components(self, action: ActionConfig, snapshot: DamageSnapshot) -> Dict[str, float]:
        """1行動内に複数のダメージ属性がある場合、属性ごとの実ダメージを算出する。"""
        if not action.has_damage or snapshot.damage_multiplier_percent is None:
            return {"basic_attr": 0.0, "skill_attr": 0.0}

        basic_percent = action.basic_attr_component_percent or 0.0
        skill_percent = action.skill_attr_component_percent or 0.0
        m = self.input.multipliers

        target_multiplier = m.single_multiplier if snapshot.target_type == "single" else m.area_multiplier
        attr_multiplier = m.physical_multiplier if action.damage_type == "physical" else m.magic_multiplier
        ultimate_factor = m.ultimate_attr_multiplier if snapshot.has_ultimate_attr else 1.0
        defense_factor = m.defense_reduction_multiplier if action.damage_type == "physical" else 1.0
        common_factor = (
            self.input.unit.base_attack
            * target_multiplier
            * ultimate_factor
            * defense_factor
            * snapshot.crit_multiplier
            * m.final_damage_multiplier
            * snapshot.final_damage_multiplier_extra
        )

        basic_damage = 0.0
        if basic_percent:
            basic_factor = m.basic_attr_multiplier if snapshot.has_basic_attr else 1.0
            basic_damage = (
                common_factor
                * (basic_percent / 100.0)
                * attr_multiplier
                * basic_factor
                * snapshot.basic_attr_multiplier_extra
            )

        skill_damage = 0.0
        if skill_percent:
            # スキル属性補正は物理/魔法倍率に乗算し、秘伝書ボーナスは別加算する。
            skill_type_factor = attr_multiplier * m.skill_attr_damage_multiplier + m.secret_book_bonus
            skill_damage = (
                common_factor
                * (skill_percent / 100.0)
                * skill_type_factor
            )
            if self.input.unit.unit_id == EMILY_KING_UNIT_ID and action.action_id == "EMILY_KING-0":
                # Lv12特性は基本攻撃のうちスキル属性1400%部分だけに適用する。
                skill_damage *= setting_float(self.input.special_settings, "Lv12特性_スキルダメージ倍率", 1.0)

        return {"basic_attr": basic_damage, "skill_attr": skill_damage}

    def calculate_damage(self, action: ActionConfig, snapshot: DamageSnapshot) -> float:
        if not action.has_damage or snapshot.damage_multiplier_percent is None:
            return 0.0

        # 属性別に倍率が分かれる行動（例：エミリー基本攻撃1500%）は、
        # 各部分を別々に計算してから合算する。クリティカル判定は行動単位で共通。
        if action.basic_attr_component_percent is not None or action.skill_attr_component_percent is not None:
            components = self.calculate_split_damage_components(action, snapshot)
            return self._round(sum(components.values()))

        m = self.input.multipliers
        damage_multiplier = snapshot.damage_multiplier_percent / 100.0
        target_multiplier = m.single_multiplier if snapshot.target_type == "single" else m.area_multiplier
        attr_multiplier = m.physical_multiplier if action.damage_type == "physical" else m.magic_multiplier
        if snapshot.has_skill_attr:
            type_factor = attr_multiplier * m.skill_attr_damage_multiplier + m.secret_book_bonus
        else:
            type_factor = attr_multiplier
        basic_factor = m.basic_attr_multiplier if snapshot.has_basic_attr else 1.0
        ultimate_factor = m.ultimate_attr_multiplier if snapshot.has_ultimate_attr else 1.0
        defense_factor = m.defense_reduction_multiplier if action.damage_type == "physical" else 1.0
        damage = (
            self.input.unit.base_attack
            * damage_multiplier
            * target_multiplier
            * type_factor
            * basic_factor
            * snapshot.basic_attr_multiplier_extra
            * ultimate_factor
            * defense_factor
            * snapshot.crit_multiplier
            * m.final_damage_multiplier
            * snapshot.final_damage_multiplier_extra
        )
        if self.input.unit.unit_id == EMILY_KING_UNIT_ID and action.action_id in {"EMILY_KING-1", "EMILY_KING-2"}:
            # Lv12特性は基本攻撃以外のスキルA/Bダメージに適用する。
            damage *= setting_float(self.input.special_settings, "Lv12特性_スキルダメージ倍率", 1.0)
        return self._round(damage)

    def select_action(self, gauge: float, counters: Dict[str, int], rng: random.Random, probability_multiplier: float = 1.0, probability_addition: float = 0.0) -> Tuple[ActionConfig, bool, bool]:
        # 群体タール/ロケッチュー/ボス選鳥師/ランスロットの規定回数パッシブは、究極より先に解決。
        if self.input.unit.unit_id in GROUP_TAR_UNIT_IDS | ROCKETCHU_LEVEL_UNIT_IDS | BOSS_BIRD_TELLER_UNIT_IDS | LANCELOT_UNIT_IDS:
            ready_count_skill = next((a for a in self.count_actions if counters.get(a.action_id, 0) >= a.required_count), None)
            if ready_count_skill is not None:
                return ready_count_skill, False, False
        # 妖精王エミリーの究極はマナ/CTではなく、スキルA+B合計15回ごとの条件型。
        if self.input.unit.unit_id == EMILY_KING_UNIT_ID:
            required_uses = max(1, int(self.input.unit.ultimate_max_gauge))
            if ultimate_enabled(self.input.special_settings) and self.ultimate_actions and counters.get("__emily_skill_uses__", 0) >= required_uses:
                return self.ultimate_actions[0], False, False
        elif ultimate_enabled(self.input.special_settings) and self.ultimate_actions and gauge >= self.input.unit.ultimate_max_gauge:
            return self.ultimate_actions[0], False, False
        for action in self.count_actions:
            if counters.get(action.action_id, 0) >= action.required_count:
                return action, False, False
        if self.probability_actions:
            roll = rng.random()
            cumulative = 0.0
            for action in self.probability_actions:
                cumulative += action.probability * probability_multiplier + probability_addition
                if roll < cumulative:
                    return action, True, True
            return self.basic_actions[0], True, False
        return self.basic_actions[0], False, False

    def update_counters(self, completed_action: ActionConfig, counters: Dict[str, int]) -> Dict[str, int]:
        for count_action in self.count_actions:
            if completed_action.action_id == count_action.action_id:
                counters[count_action.action_id] = 0
            elif completed_action.action_id in count_action.count_targets:
                counters[count_action.action_id] = counters.get(count_action.action_id, 0) + 1
        if self.input.unit.unit_id == EMILY_KING_UNIT_ID:
            if completed_action.action_id in {"EMILY_KING-1", "EMILY_KING-2"}:
                counters["__emily_skill_uses__"] = counters.get("__emily_skill_uses__", 0) + 1
            elif completed_action.action_id == "EMILY_KING-3":
                counters["__emily_skill_uses__"] = 0
        return counters

    def add_damage_to_breakdowns(self, result: TrialResult, action: ActionConfig, snapshot: DamageSnapshot, damage: float) -> None:
        if damage <= 0:
            return
        result.action_damage[action.action_id] = self._round(result.action_damage.get(action.action_id, 0.0) + damage)
        result.target_damage[snapshot.target_type] = self._round(result.target_damage.get(snapshot.target_type, 0.0) + damage)
        result.damage_type_damage[action.damage_type] = self._round(result.damage_type_damage.get(action.damage_type, 0.0) + damage)
        if action.basic_attr_component_percent is not None or action.skill_attr_component_percent is not None:
            components = self.calculate_split_damage_components(action, snapshot)
            # 合計ダメージ側の丸め値と属性別内訳の合計が一致するよう、
            # 基本攻撃属性部分を先に丸め、残りをスキル属性部分へ割り当てる。
            basic_part = self._round(components["basic_attr"])
            skill_part = self._round(damage - basic_part)
            if basic_part:
                result.attr_damage["basic_attr"] = self._round(result.attr_damage.get("basic_attr", 0.0) + basic_part)
            if skill_part:
                result.attr_damage["skill_attr"] = self._round(result.attr_damage.get("skill_attr", 0.0) + skill_part)
        else:
            if snapshot.has_basic_attr:
                result.attr_damage["basic_attr"] = self._round(result.attr_damage.get("basic_attr", 0.0) + damage)
            if snapshot.has_skill_attr:
                result.attr_damage["skill_attr"] = self._round(result.attr_damage.get("skill_attr", 0.0) + damage)
        if snapshot.has_ultimate_attr:
            result.attr_damage["ultimate_attr"] = self._round(result.attr_damage.get("ultimate_attr", 0.0) + damage)

    def process_rei_pierce_effect(
        self,
        completed_action: ActionConfig,
        pierce_counter: int,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> int:
        """勇者レイ専用。15026-2「貫通」は行動フレームを持たない瞬間効果として処理する。

        15026-0/15026-1の終了時にカウントし、2回到達時に50%抽選。
        成功時だけ2500%範囲物理ダメージを発生させ、失敗時はカウントを0に戻して何も起こさない。
        15026-2自体は通常の行動選択には入れない。
        """
        pierce = self.rei_pierce_action
        if self.input.unit.unit_id != "15026" or pierce is None:
            return pierce_counter
        if completed_action.action_id not in pierce.count_targets:
            return pierce_counter

        pierce_counter += 1
        if pierce_counter < pierce.required_count:
            return pierce_counter

        pierce_counter = 0
        result.probability_roll_count += 1
        result.rei_pierce_roll_count += 1
        probability = pierce.probability if pierce.probability > 0 else 0.5
        if rng.random() >= probability:
            return pierce_counter

        result.probability_hit_count += 1
        result.rei_pierce_hit_count += 1
        snapshot = self.build_damage_snapshot(pierce, active_effects, now, serial, rng)
        damage = self.calculate_damage(pierce, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, pierce, snapshot, damage)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[pierce.action_id] = result.action_counts.get(pierce.action_id, 0) + 1
        return pierce_counter

    def process_maou_fire_mark_effect(
        self,
        completed_action: ActionConfig,
        fire_mark_counter: int,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> int:
        """魔王ドラゴン専用。15006-0「火炎の印」は行動フレームを持たない瞬間effect。

        15006-2/15006-3/15006-4など、設定のカウント対象行動が合計5回発動するたび、
        2500%の魔法ダメージを与える。haveスキル属性倍率は適用される。
        """
        fire_mark = self.maou_fire_mark_action
        if self.input.unit.unit_id != "15006" or fire_mark is None:
            return fire_mark_counter
        if completed_action.action_id not in fire_mark.count_targets:
            return fire_mark_counter

        fire_mark_counter += 1
        required = fire_mark.required_count if fire_mark.required_count > 0 else 5
        if fire_mark_counter < required:
            return fire_mark_counter

        fire_mark_counter = 0
        snapshot = self.build_damage_snapshot(fire_mark, active_effects, now, serial, rng)
        damage = self.calculate_damage(fire_mark, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, fire_mark, snapshot, damage)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[fire_mark.action_id] = result.action_counts.get(fire_mark.action_id, 0) + 1
        result.maou_fire_mark_count += 1
        return fire_mark_counter

    def process_bird_mark_bonus(
        self,
        completed_action: ActionConfig,
        mark_end_frame: float,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> None:
        """ボス選鳥師: トリックトークン時、印が残っていれば独立した追加ダメージを与える。"""
        if self.input.unit.unit_id not in BOSS_BIRD_TELLER_UNIT_IDS:
            return
        if completed_action.action_id != f"{self.input.unit.unit_id}-3" or now >= mark_end_frame:
            return
        bonus = self.bird_mark_bonus_action
        if bonus is None:
            return
        original_multiplier = bonus.damage_multiplier_percent
        bonus.damage_multiplier_percent = setting_float(self.input.special_settings, "印追加倍率%", 2600.0)
        snapshot = self.build_damage_snapshot(bonus, active_effects, now, serial, rng)
        damage = self.calculate_damage(bonus, snapshot)
        bonus.damage_multiplier_percent = original_multiplier
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, bonus, snapshot, damage)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[bonus.action_id] = result.action_counts.get(bonus.action_id, 0) + 1

    def process_dragon_spell_burst(
        self,
        completed_action: ActionConfig,
        counter: int,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> int:
        """Dragon Lv.6/Lv.12: instant 2500% magic damage every five successful A/B casts."""
        bonus = self.dragon_skill_mark_action
        if self.input.unit.unit_id not in DRAGON_LEVEL_UNIT_IDS or bonus is None:
            return counter
        if completed_action.action_id not in bonus.count_targets:
            return counter
        counter += 1
        if counter < bonus.required_count:
            return counter
        counter = 0
        snapshot = self.build_damage_snapshot(bonus, active_effects, now, serial, rng)
        damage = self.calculate_damage(bonus, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, bonus, snapshot, damage)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[bonus.action_id] = result.action_counts.get(bonus.action_id, 0) + 1
        return counter

    def add_topvein_arrow_extraction(
        self,
        completed_action: ActionConfig,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> None:
        """トップヴェイン専用。黄金の矢/基本攻撃時に矢の抽出の瞬間追加ダメージを発生させる。"""
        extract = self.topvein_extract_action
        if self.input.unit.unit_id != "15011" or extract is None:
            return
        if completed_action.action_id not in {"15011-0", "15011-2"}:
            return
        original = extract.damage_multiplier_percent
        extract.damage_multiplier_percent = 4000.0 if self.topvein_ultimate_effect_active(active_effects, now) else 2000.0
        snapshot = self.build_damage_snapshot(extract, active_effects, now, serial, rng)
        damage = self.calculate_damage(extract, snapshot)
        extract.damage_multiplier_percent = original
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, extract, snapshot, damage)
            self.record_timed_ultimate_window_damage(result, damage, active_effects, now)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[extract.action_id] = result.action_counts.get(extract.action_id, 0) + 1
        result.topvein_arrow_extract_count += 1

    def add_topvein_burst_extra_damage(
        self,
        completed_action: ActionConfig,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        now: float,
        rng: random.Random,
        serial: int,
    ) -> None:
        """トップヴェイン専用。破裂の矢の敵Wave防御値参照追加ダメージ。"""
        extra = self.topvein_burst_extra_action
        if self.input.unit.unit_id != "15011" or extra is None or completed_action.action_id != "15011-3":
            return
        snapshot = self.build_damage_snapshot(extra, active_effects, now, serial, rng)
        damage = self.calculate_damage(extra, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, extra, snapshot, damage)
            self.record_timed_ultimate_window_damage(result, damage, active_effects, now)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[extra.action_id] = result.action_counts.get(extra.action_id, 0) + 1
        result.topvein_burst_extra_count += 1

    def add_pulse_overheat_delayed_damage(
        self,
        result: TrialResult,
        active_effects: List[ActiveEffect],
        due_frame: float,
        rng: random.Random,
        serial: int,
    ) -> None:
        """ドクターパルス専用。過熱発動400F後の40Fモーションによる32000%魔法ダメージを発生させる。"""
        action = self.actions_by_id.get("14002-2")
        if self.input.unit.unit_id != "14002" or action is None:
            return
        original_has_damage = action.has_damage
        action.has_damage = True
        snapshot = self.build_damage_snapshot(action, active_effects, due_frame, serial, rng)
        damage = self.calculate_damage(action, snapshot)
        action.has_damage = original_has_damage
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, action, snapshot, damage)
            self.record_timed_ultimate_window_damage(result, damage, active_effects, due_frame)
            result.pulse_overheat_delayed_damage_total = self._round(result.pulse_overheat_delayed_damage_total + damage)
        if snapshot.is_critical:
            result.critical_count += 1
        result.action_counts[action.action_id] = result.action_counts.get(action.action_id, 0) + 1
        result.pulse_overheat_delayed_damage_count += 1

    def add_chona_damage(self, result: TrialResult, action: ActionConfig, rng: random.Random, final_extra: float = 1.0) -> bool:
        """万年チョナ専用。召喚物を含め、チョナ基準で1行動分のダメージを加算する。"""
        if not action.has_damage or action.damage_multiplier_percent is None:
            return False
        is_critical = False
        crit_multiplier = 1.0
        if rng.random() < self.input.critical.critical_rate:
            is_critical = True
            crit_multiplier = self.input.critical.physical_crit_multiplier if action.damage_type == "physical" else self.input.critical.magic_crit_multiplier
        snapshot = DamageSnapshot(
            has_basic_attr=action.has_basic_attr,
            has_skill_attr=action.has_skill_attr,
            has_ultimate_attr=action.has_ultimate_attr,
            final_damage_multiplier_extra=self._round(final_extra),
            basic_attr_multiplier_extra=1.0,
            crit_multiplier=self._round(crit_multiplier),
            is_critical=is_critical,
            target_type=action.target_type,
            damage_multiplier_percent=action.damage_multiplier_percent,
        )
        damage = self.calculate_damage(action, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, action, snapshot, damage)
        if is_critical:
            result.critical_count += 1
        return is_critical

    def update_chona_counters(self, completed_action_id: str, counters: Dict[str, int]) -> None:
        """万年チョナ本体の規定回数カウンターを更新する。樹木行動は対象外。"""
        for count_action in self.count_actions:
            if completed_action_id == count_action.action_id:
                counters[count_action.action_id] = 0
            elif completed_action_id in count_action.count_targets:
                counters[count_action.action_id] = counters.get(count_action.action_id, 0) + 1

    def run_trial_chona(self, trial_index: int) -> TrialResult:
        """万年チョナ専用のイベント駆動シミュレーション。"""
        rng = random.Random(self.seed + trial_index)
        unit = self.input.unit
        max_frames = self._round(unit.trial_seconds * FRAMES_PER_SECOND)
        result = TrialResult(trial_index=trial_index)
        counters = {a.action_id: 0 for a in self.count_actions}
        actions = self.actions_by_id
        basic = actions["15019-0"]
        thorn = actions["15019-1"]
        giant_root = actions["15019-2"]
        fire = actions["15019-3"]
        mini_action = actions["15019-4"]
        king_action = actions["15019-5"]
        tree_damage_multiplier = setting_float(self.input.special_settings, "樹木ダメージ倍率", 1.0)

        # 召喚物は辞書で保持。next_regular_duration はキング用。
        summons: List[Dict[str, Any]] = []
        next_chona_frame: float = 0.0
        chona_disabled = False
        now = 0.0
        last_event_frame = 0.0

        def expire_summons(frame: float) -> None:
            nonlocal summons
            kept = []
            for s in summons:
                if frame >= s["expire_frame"]:
                    if s["type"] == "mini":
                        result.mini_time_expire_count += 1
                    else:
                        result.king_time_expire_count += 1
                else:
                    kept.append(s)
            summons = kept

        def update_max_alive() -> None:
            mini_count = sum(1 for s in summons if s["type"] == "mini")
            king_count = sum(1 for s in summons if s["type"] == "king")
            result.mini_max_alive_count = max(result.mini_max_alive_count, mini_count)
            result.king_max_alive_count = max(result.king_max_alive_count, king_count)

        def summon_mini(frame: float, count: int) -> None:
            for _ in range(count):
                summons.append({
                    "type": "mini",
                    "summon_frame": frame,
                    "expire_frame": self._round(frame + 1200.0),
                    "next_action_frame": self._round(frame + 40.0),
                })
                result.mini_summon_count += 1
            update_max_alive()

        def summon_king(frame: float) -> None:
            summons.append({
                "type": "king",
                "summon_frame": frame,
                "expire_frame": self._round(frame + 1200.0),
                "next_action_frame": self._round(frame + 40.0),
                "next_regular_duration": 52.0,
            })
            result.king_summon_count += 1
            update_max_alive()

        def active_mini_count() -> int:
            return sum(1 for s in summons if s["type"] == "mini")

        while True:
            # 次イベント時刻を決定。
            event_times: List[float] = []
            if not chona_disabled:
                event_times.append(next_chona_frame)
            for s in summons:
                event_times.append(s["expire_frame"])
                event_times.append(s["next_action_frame"])
            if not event_times:
                break
            next_event = min(t for t in event_times if t >= now - 1e-9)
            if next_event > max_frames:
                break
            now = self._round(next_event)
            expire_summons(now)

            # 万年チョナ本体行動。召喚/消失は行動開始時に処理する。
            if (not chona_disabled) and abs(now - next_chona_frame) < 1e-6:
                if ultimate_enabled(self.input.special_settings) and active_mini_count() >= 5:
                    action = king_action
                    frames = action.fixed_frames or 48.0
                    if now + frames <= max_frames:
                        # 残り時間が短いミニ5体を素材消失させ、キングを即召喚。
                        minis = sorted([s for s in summons if s["type"] == "mini"], key=lambda s: s["expire_frame"])
                        consume_ids = set(id(s) for s in minis[:5])
                        summons = [s for s in summons if id(s) not in consume_ids]
                        result.mini_ultimate_consume_count += 5
                        result.ultimate_cast_count += 1
                        summon_king(now)
                        self.update_chona_counters(action.action_id, counters)
                        # 15019-5の行動別ダメージはキング怪物樹木の通常攻撃用に使うため、
                        # 万年チョナ本体の究極モーション回数は「平均究極発動回数」へ集計する。
                        next_chona_frame = self._round(now + frames)
                        last_event_frame = max(last_event_frame, next_chona_frame)
                    else:
                        chona_disabled = True
                        next_chona_frame = float("inf")
                elif counters.get(fire.action_id, 0) >= fire.required_count:
                    action = fire
                    frames = action.fixed_frames or 40.0
                    if now + frames <= max_frames:
                        self.add_chona_damage(result, action, rng, final_extra=1.0)
                        result.count_skill_cast_count += 1
                        self.update_chona_counters(action.action_id, counters)
                        result.action_counts[action.action_id] = result.action_counts.get(action.action_id, 0) + 1
                        next_chona_frame = self._round(now + frames)
                        last_event_frame = max(last_event_frame, next_chona_frame)
                    else:
                        chona_disabled = True
                        next_chona_frame = float("inf")
                elif counters.get(mini_action.action_id, 0) >= mini_action.required_count:
                    action = mini_action
                    frames = action.fixed_frames or 50.0
                    if now + frames <= max_frames:
                        result.count_skill_cast_count += 1
                        result.mini_summon_skill_cast_count += 1
                        summon_count = 1
                        if rng.random() < 0.5:
                            summon_count = 2
                            result.mini_bonus_summon_count += 1
                        summon_mini(now, summon_count)
                        self.update_chona_counters(action.action_id, counters)
                        # 15019-4の行動別ダメージは樹木通常攻撃用に使うため、召喚モーション回数は専用項目へ集計。
                        next_chona_frame = self._round(now + frames)
                        last_event_frame = max(last_event_frame, next_chona_frame)
                    else:
                        chona_disabled = True
                        next_chona_frame = float("inf")
                else:
                    action = basic
                    frames = self.action_frames(action, [], now, 0)
                    if now + frames <= max_frames:
                        self.add_chona_damage(result, action, rng, final_extra=1.0)
                        self.update_chona_counters(action.action_id, counters)
                        result.action_counts[action.action_id] = result.action_counts.get(action.action_id, 0) + 1
                        next_chona_frame = self._round(now + frames)
                        last_event_frame = max(last_event_frame, next_chona_frame)
                    else:
                        chona_disabled = True
                        next_chona_frame = float("inf")

            # 同時刻に行動可能な樹木を処理。キング化で消えたミニは対象から外れている。
            for s in list(summons):
                if s not in summons:
                    continue
                if now >= s["expire_frame"]:
                    continue
                if abs(s["next_action_frame"] - now) >= 1e-6:
                    continue

                result.probability_roll_count += 1
                if s["type"] == "mini":
                    if rng.random() < thorn.probability:
                        result.probability_hit_count += 1
                        self.add_chona_damage(result, thorn, rng, final_extra=tree_damage_multiplier)
                        result.action_counts[thorn.action_id] = result.action_counts.get(thorn.action_id, 0) + 1
                        s["next_action_frame"] = self._round(now + 64.0)
                    else:
                        self.add_chona_damage(result, mini_action, rng, final_extra=tree_damage_multiplier)
                        result.action_counts[mini_action.action_id] = result.action_counts.get(mini_action.action_id, 0) + 1
                        s["next_action_frame"] = self._round(now + 62.0)
                else:
                    if rng.random() < giant_root.probability:
                        result.probability_hit_count += 1
                        self.add_chona_damage(result, giant_root, rng, final_extra=tree_damage_multiplier)
                        result.action_counts[giant_root.action_id] = result.action_counts.get(giant_root.action_id, 0) + 1
                        # 確率型スキルは通常42/52Fリズムを進めない。
                        s["next_action_frame"] = self._round(now + 62.0)
                    else:
                        duration = float(s.get("next_regular_duration", 52.0))
                        self.add_chona_damage(result, king_action, rng, final_extra=tree_damage_multiplier)
                        result.action_counts[king_action.action_id] = result.action_counts.get(king_action.action_id, 0) + 1
                        s["next_regular_duration"] = 42.0 if duration == 52.0 else 52.0
                        s["next_action_frame"] = self._round(now + duration)
                last_event_frame = max(last_event_frame, now)

        # 末尾時点の時間切れ消失はDPS自体には不要だが、集計上はmax_framesまでに消える分を反映。
        now = min(max_frames, max(now, last_event_frame))
        expire_summons(now)
        if unit.unit_id == "14002" and pulse_pending_damages:
            for due in sorted(d for d in pulse_pending_damages if d + 40.0 <= max_frames + 1e-9):
                damage_frame = self._round(due + 40.0)
                self.add_pulse_overheat_delayed_damage(result, active_effects, damage_frame, rng, serial)
            pulse_pending_damages = []

        result.elapsed_frames = self._round(now)
        result.elapsed_seconds = self._round(now / FRAMES_PER_SECOND) if now > 0 else 0.0
        result.dps = self._round(result.total_damage / result.elapsed_seconds) if result.elapsed_seconds > 0 else 0.0
        return result

    def add_sennin_damage_event(self, result: TrialResult, action: ActionConfig, active_effects: List[ActiveEffect], frame: float, rng: random.Random, serial: int) -> float:
        snapshot = self.build_damage_snapshot(action, active_effects, frame, serial, rng)
        damage = self.calculate_damage(action, snapshot)
        if damage > 0:
            result.total_damage = self._round(result.total_damage + damage)
            self.add_damage_to_breakdowns(result, action, snapshot, damage)
            result.action_counts[action.action_id] = result.action_counts.get(action.action_id, 0) + 1
        if snapshot.is_critical:
            result.critical_count += 1
        return damage

    def process_sennin_orbs(self, result: TrialResult, start: float, end: float, phase: float, buff_end: float, active_effects: List[ActiveEffect], rng: random.Random, serial: int) -> float:
        """Advance the rotating fireballs continuously across an action interval."""
        action = self.sennin_orb_action
        if action is None or end <= start:
            return phase
        base_rate = setting_float(self.input.special_settings, "火炎球命中数_秒", 1.7) / FRAMES_PER_SECOND
        damage_pct = setting_float(self.input.special_settings, "火炎球ダメージ倍率%", 1000.0)
        skill_a_damage = setting_float(self.input.special_settings, "スキルA中火炎球ダメージ倍率", 1.3)
        skill_a_speed = setting_float(self.input.special_settings, "スキルA中火炎球回転速度倍率", 1.5)
        cursor = start
        epsilon = 1e-9
        while cursor < end - epsilon:
            boosted = cursor < buff_end - epsilon
            rate = base_rate * (skill_a_speed if boosted else 1.0)
            boundary = min(end, buff_end) if boosted and buff_end > cursor else end
            if boundary <= cursor + epsilon:
                boundary = end
            available = (boundary - cursor) * rate
            if phase + available < 1.0 - epsilon:
                phase += available
                cursor = boundary
                continue
            wait = max(0.0, (1.0 - phase) / rate)
            hit_frame = min(boundary, cursor + wait)
            setattr(action, "_runtime_damage_multiplier_percent", damage_pct * (skill_a_damage if hit_frame < buff_end - epsilon else 1.0))
            self.add_sennin_damage_event(result, action, active_effects, hit_frame, rng, serial)
            if hasattr(action, "_runtime_damage_multiplier_percent"):
                delattr(action, "_runtime_damage_multiplier_percent")
            cursor = hit_frame
            phase = 0.0
            if cursor >= boundary - epsilon and boundary < end:
                cursor = boundary
        return phase

    def run_trial(self, trial_index: int) -> TrialResult:
        if self.input.unit.unit_id == "15019":
            return self.run_trial_chona(trial_index)
        rng = random.Random(self.seed + trial_index)
        unit = self.input.unit
        pulse_drone_count = max(1, int(setting_float(self.input.special_settings, "ドローン数", 4.0))) if unit.unit_id == "14002" else 1
        self.tar_contaminant_expiries = []
        max_frames = self._round(unit.trial_seconds * FRAMES_PER_SECOND)
        now = 0.0
        gauge = 0.0
        counters = {a.action_id: 0 for a in self.count_actions}
        rei_pierce_counter = 0
        maou_fire_mark_counter = 0
        dragon_spell_counter = 0
        pulse_pending_damages: List[float] = []
        active_effects: List[ActiveEffect] = []
        serial = 0
        result = TrialResult(trial_index=trial_index)
        vulnerability_intervals: Dict[str, List[Tuple[float, float, float]]] = {
            "烙印": [], "スキルC": [], "究極": [],
            "スキルA_魔法": [], "スキルB_魔法": [], "究極_クリティカル率": []
        }
        shaman_skill_a_interval = setting_float(self.input.special_settings, "スキルA_発動間隔秒", 3.0) * FRAMES_PER_SECOND
        next_shaman_skill_a_frame = shaman_skill_a_interval
        pending_shaman_basic_brands = 0
        cat_magic_buff_intervals: List[Tuple[float, float, float]] = []
        bird_mark_end_frame = 0.0
        bird_token_bonus_end_frame = 0.0
        bird_ultimate_buff_end_frame = 0.0
        sennin_orb_phase = 0.0
        sennin_orb_buff_end_frame = 0.0
        scholar_overdrive_lock_end = 0.0
        scholar_ultimate_end = 0.0
        scholar_accumulated_damage = 0.0

        def refresh_vulnerability(source: str, start_frame: float, duration_frames: float, percent: float) -> None:
            source_intervals = vulnerability_intervals[source]
            new_end = self._round(start_frame + duration_frames)
            if source_intervals and source_intervals[-1][1] >= start_frame:
                old_start, _, old_percent = source_intervals[-1]
                source_intervals[-1] = (old_start, new_end, old_percent)
            else:
                source_intervals.append((start_frame, new_end, percent))

        def record_effect_overlap(
            name: str, stat: str, operation: str, value: float,
            effect_start: float, effect_end: float, segment_start: float, segment_end: float,
        ) -> None:
            overlap = max(0.0, min(segment_end, effect_end) - max(segment_start, effect_start))
            if overlap <= 0:
                return
            result.effect_active_frames_by_name[name] = result.effect_active_frames_by_name.get(name, 0.0) + overlap
            descriptor_key = f"{name}::{stat}"
            result.effect_descriptors.setdefault(descriptor_key, {
                "name": name, "stat": stat, "operation": operation, "value": value,
            })

        def refresh_cat_magic_buff(start_frame: float) -> None:
            duration = setting_float(self.input.special_settings, "ニャー_魔法ダメージ上昇持続秒", 3.0) * FRAMES_PER_SECOND
            percent = setting_float(self.input.special_settings, "ニャー_魔法ダメージ上昇率%", 15.0)
            new_end = self._round(start_frame + duration)
            if cat_magic_buff_intervals and cat_magic_buff_intervals[-1][1] >= start_frame:
                old_start, _, old_percent = cat_magic_buff_intervals[-1]
                cat_magic_buff_intervals[-1] = (old_start, new_end, old_percent)
            else:
                cat_magic_buff_intervals.append((start_frame, new_end, percent))

        while True:
            if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS and scholar_ultimate_end > 0 and now >= scholar_ultimate_end - 1e-9:
                # 10秒間の実ダメージ累積値の半分を、強化終了時にそのまま追加する。
                burst_ratio = setting_float(self.input.special_settings, "最終実験_累積ダメージ反射割合", 0.5)
                burst = self._round(scholar_accumulated_damage * burst_ratio)
                result.magic_scholar_accumulated_damage_total = self._round(result.magic_scholar_accumulated_damage_total + scholar_accumulated_damage)
                if burst > 0:
                    result.total_damage = self._round(result.total_damage + burst)
                    ult_action_id = f"{unit.unit_id}-3"
                    result.action_damage[ult_action_id] = self._round(result.action_damage.get(ult_action_id, 0.0) + burst)
                    result.target_damage["single"] = self._round(result.target_damage.get("single", 0.0) + burst)
                    result.damage_type_damage["magic"] = self._round(result.damage_type_damage.get("magic", 0.0) + burst)
                    result.attr_damage["ultimate_attr"] = self._round(result.attr_damage.get("ultimate_attr", 0.0) + burst)
                    result.magic_scholar_echo_damage_total = self._round(result.magic_scholar_echo_damage_total + burst)
                    result.magic_scholar_echo_count += 1
                scholar_ultimate_end = 0.0
                scholar_accumulated_damage = 0.0
                active_effects = [e for e in active_effects if e.effect_name != "魔導学者ビリ_最終実験強化"]
            if unit.unit_id == "14002" and pulse_pending_damages:
                due_now = [d for d in pulse_pending_damages if d <= now + 1e-9]
                pulse_pending_damages = [d for d in pulse_pending_damages if d > now + 1e-9]
                for due in due_now:
                    # ドクターパルス：過熱開始400F後、40Fのダメージモーションへ入る。
                    # その間も本体は通常行動/スキル行動を継続する。
                    motion_frames = 40.0
                    if now + motion_frames > max_frames + 1e-9:
                        now = max_frames
                        break
                    damage_frame = self._round(due + motion_frames)
                    self.add_pulse_overheat_delayed_damage(result, active_effects, damage_frame, rng, serial)
                    # モーション時間経過によるゲージ増加は通常どおり処理する。
                    if unit.ultimate_type in {"マナ", "mana"}:
                        gauge_gain = (motion_frames / FRAMES_PER_SECOND) * mana_auto_gain_per_second(self.input.special_settings)
                    else:
                        gauge_gain = motion_frames / FRAMES_PER_SECOND
                    gauge = min(unit.ultimate_max_gauge, gauge + gauge_gain)
                    gauge = self._round(gauge)
                    now = self._round(now + motion_frames)
            if unit.unit_id == LEADER_ORC_SHAMAN_L6_ID:
                while next_shaman_skill_a_frame <= now + 1e-9:
                    pending_shaman_basic_brands += 1
                    next_shaman_skill_a_frame = self._round(next_shaman_skill_a_frame + shaman_skill_a_interval)
            active_effects = self.expire_effects(active_effects, now)
            bird_probability_multiplier = 1.0
            bird_probability_addition = 0.0
            if unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS and now < bird_ultimate_buff_end_frame:
                bird_probability_addition = setting_float(self.input.special_settings, "究極中スキル発動確率加算", 0.05)
            action, did_prob_roll, did_prob_hit = self.select_action(
                gauge, counters, rng, bird_probability_multiplier, bird_probability_addition
            )
            if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS and action.action_id == f"{unit.unit_id}-1":
                if now < scholar_overdrive_lock_end - 1e-9:
                    # 強化中に再度当選したオーバードライブは、10Fの基本攻撃に置換する。
                    action = self.basic_actions[0]
                else:
                    scholar_overdrive_lock_end = self._round(now + setting_float(self.input.special_settings, "オーバードライブ_置換時間秒", 3.0) * FRAMES_PER_SECOND)

            before_active_effects = [ActiveEffect(**e.__dict__) for e in active_effects]
            before_gauge = gauge
            before_counters = dict(counters)
            before_now = now

            serial += 1
            # 鬼神忍者の究極分岐は、行動開始時に確定。
            if unit.unit_id == "13007" and action.action_id == "13007-3":
                if rng.random() < 0.5:
                    setattr(action, "_runtime_target_type", "area")
                    setattr(action, "_runtime_damage_multiplier_percent", 35000.0)
                    result.ultimate_area_count += 1
                else:
                    setattr(action, "_runtime_target_type", "single")
                    setattr(action, "_runtime_damage_multiplier_percent", 50000.0)
                    result.ultimate_single_count += 1

            if action.action_kind == "ultimate":
                gauge = 0.0
                if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS:
                    scholar_ultimate_end = self._round(now + setting_float(self.input.special_settings, "最終実験_持続秒", 10.0) * FRAMES_PER_SECOND)
                    scholar_accumulated_damage = 0.0
            gauge = self._round(gauge)

            active_effects = self.add_start_effects(action, active_effects, now, serial)
            frames = self.action_frames(action, active_effects, now, serial)
            if now + frames > max_frames:
                active_effects = before_active_effects
                gauge = before_gauge
                counters = before_counters
                now = before_now
                break

            effect_overlap_by_name: Dict[str, float] = {}
            for eff in active_effects:
                if eff.end_frame is None:
                    continue
                overlap = max(0.0, min(now + frames, eff.end_frame) - max(now, eff.start_frame))
                if overlap <= 0:
                    continue
                effect_overlap_by_name[eff.effect_name] = max(effect_overlap_by_name.get(eff.effect_name, 0.0), overlap)
                descriptor_key = f"{eff.effect_name}::{eff.effect_stat}"
                result.effect_descriptors.setdefault(descriptor_key, {
                    "name": eff.effect_name, "stat": eff.effect_stat,
                    "operation": eff.operation, "value": eff.value,
                })
            for effect_name, overlap in effect_overlap_by_name.items():
                result.effect_active_frames_by_name[effect_name] = result.effect_active_frames_by_name.get(effect_name, 0.0) + overlap
            if unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS and now < bird_ultimate_buff_end_frame:
                record_effect_overlap(
                    "ボス選鳥師_究極中スキル発動確率加算", "probability_addition", "add",
                    setting_float(self.input.special_settings, "究極中スキル発動確率加算", 0.05),
                    now, bird_ultimate_buff_end_frame, now, now + frames,
                )
            if unit.unit_id in SENNIN_KUN_UNIT_IDS and now < sennin_orb_buff_end_frame:
                record_effect_overlap(
                    "仙人クン_スキルA火炎球ダメージ強化", "final_damage_multiplier", "multiply", 1.3,
                    now, sennin_orb_buff_end_frame, now, now + frames,
                )
                record_effect_overlap(
                    "仙人クン_スキルA火炎球回転速度強化", "speed_multiplier", "multiply", 1.5,
                    now, sennin_orb_buff_end_frame, now, now + frames,
                )

            if unit.unit_id in SENNIN_KUN_UNIT_IDS and action.action_id == f"{unit.unit_id}-1" and did_prob_hit:
                sennin_orb_buff_end_frame = self._round(now + setting_float(self.input.special_settings, "スキルA_効果持続秒", 5.0) * FRAMES_PER_SECOND)
            if unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS:
                # いずれも発動時から持続。A/究極は再発動で更新し、B追加分は基本トークン部分だけに適用。
                effect_duration = setting_float(self.input.special_settings, "各効果持続秒", 5.0) * FRAMES_PER_SECOND
                if action.action_id == f"{unit.unit_id}-1" and did_prob_hit:
                    # Aの印は40Fの攻撃が命中した時点で付与。スキルBの強化は明記どおり発動時開始。
                    bird_mark_end_frame = self._round(now + frames + effect_duration)
                elif action.action_id == f"{unit.unit_id}-2" and did_prob_hit:
                    bird_token_bonus_end_frame = self._round(now + effect_duration)
                elif action.action_kind == "ultimate":
                    ultimate_duration = setting_float(self.input.special_settings, "究極効果持続秒", 12.0) * FRAMES_PER_SECOND
                    bird_ultimate_buff_end_frame = self._round(now + ultimate_duration)
                elif action.action_id == f"{unit.unit_id}-3":
                    # バフが有効な間にトークンが発動するたび0.8秒延長。
                    if now < bird_ultimate_buff_end_frame:
                        extension = setting_float(self.input.special_settings, "トリックトークン延長秒", 0.8) * FRAMES_PER_SECOND
                        bird_ultimate_buff_end_frame = self._round(bird_ultimate_buff_end_frame + extension)
                if action.action_id == f"{unit.unit_id}-3":
                    base_token_percent = action.damage_multiplier_percent or 0.0
                    b_bonus = setting_float(self.input.special_settings, "スキルB中トークン追加倍率%", 110.0) if now < bird_token_bonus_end_frame else 0.0
                    setattr(action, "_runtime_damage_multiplier_percent", base_token_percent + b_bonus)

            if did_prob_roll:
                result.probability_roll_count += 1
            if did_prob_hit:
                result.probability_hit_count += 1
            if action.action_kind == "count_skill":
                result.count_skill_cast_count += 1
            if action.action_kind == "ultimate":
                result.ultimate_cast_count += 1
                if unit.unit_id == "5007":
                    # モノポリーマン：究極発動時に幸運石を1個生成。
                    # 追加20%抽選は 特殊設定!追加幸運石抽選 でON/OFF可能。未指定時は有効。
                    result.lucky_stone_count += 1
                    if setting_bool(self.input.special_settings, "追加幸運石抽選", True):
                        if rng.random() < 0.20:
                            result.lucky_stone_count += 1
                            result.lucky_stone_bonus_count += 1
                if unit.unit_id == "14002" and action.action_id == "14002-2":
                    active_effects = self.activate_pulse_overheat_effect(active_effects, now, serial)
                    result.pulse_overheat_buff_count += 1
                    due = self._round(now + 400.0)
                    if due <= max_frames:
                        pulse_pending_damages.append(due)
                if unit.unit_id == "4006" and action.action_id == "4006-2":
                    # 猫の魔法使い：究極「ニャー」。特殊設定の2択抽選値を使用。
                    p1 = setting_percent_bonus(self.input.special_settings, "ニャー_SP抽選1確率", 0.75)
                    p2 = setting_percent_bonus(self.input.special_settings, "ニャー_SP抽選2確率", 0.25)
                    v1 = setting_float(self.input.special_settings, "ニャー_SP抽選1獲得量", 10.0)
                    v2 = setting_float(self.input.special_settings, "ニャー_SP抽選2獲得量", 12.5)
                    if abs((p1 + p2) - 1.0) > 1e-9:
                        raise ValueError("猫の魔法使い：ニャーのSP抽選1確率と2確率の合計は100%にしてください。")
                    sp_gain = v1 if rng.random() < p1 else v2
                    result.cat_sp_gain = self._round(result.cat_sp_gain + sp_gain)
                    second = int(now // FRAMES_PER_SECOND)
                    result.cat_sp_gain_by_second[second] = self._round(result.cat_sp_gain_by_second.get(second, 0.0) + sp_gain)
                    refresh_cat_magic_buff(now)

            if unit.unit_id in LANCELOT_UNIT_IDS:
                percent_damage = None
                source = None
                if action.action_id in {f"{unit.unit_id}-1", f"{unit.unit_id}-2"} and did_prob_hit:
                    source = "スキルA/B"
                    percent_damage = setting_float(self.input.special_settings, "割合ダメージ_スキルA_B%", 2.0)
                elif action.action_id == f"{unit.unit_id}-4" and action.action_kind == "ultimate":
                    source = "究極"
                    percent_damage = setting_float(self.input.special_settings, "割合ダメージ_究極%", 6.0)
                if source is not None and percent_damage is not None:
                    second = int(now // FRAMES_PER_SECOND)
                    by_source = result.lancelot_percentage_damage_by_source_by_second.setdefault(source, {})
                    by_source[second] = self._round(by_source.get(second, 0.0) + percent_damage)

            snapshot = self.build_damage_snapshot(action, active_effects, now, serial, rng)
            if unit.unit_id == "13007" and action.action_id == "13007-3" and snapshot.target_type == "area" and snapshot.is_critical:
                result.ultimate_area_critical_count += 1
            active_effects = self.consume_count_effects(active_effects, action, now, serial, snapshot)

            if unit.unit_id in GREAT_CAT_UNIT_IDS:
                # 大猫の強化は行動の発動時に開始。A/Bは独立して更新し、究極も再発動で更新する。
                duration = setting_float(self.input.special_settings, "効果持続秒", 5.0) * FRAMES_PER_SECOND
                if action.action_name == "スキルA" and did_prob_hit:
                    refresh_vulnerability("スキルA_魔法", now, duration, setting_float(self.input.special_settings, "スキルA_魔法被ダメージ上昇率%", 15.0))
                elif action.action_name == "スキルB" and did_prob_hit:
                    refresh_vulnerability("スキルB_魔法", now, duration, setting_float(self.input.special_settings, "スキルB_魔法被ダメージ上昇率%", 10.0))
                elif action.action_kind == "ultimate":
                    refresh_vulnerability("究極_クリティカル率", now, duration, setting_float(self.input.special_settings, "究極_クリティカル率上昇幅%", 10.0))
            action_end_frame = self._round(now + frames)
            if unit.unit_id in SENNIN_KUN_UNIT_IDS:
                sennin_orb_phase = self.process_sennin_orbs(result, before_now, action_end_frame, sennin_orb_phase, sennin_orb_buff_end_frame, active_effects, rng, serial)
            now = action_end_frame
            if unit.unit_id == LEADER_ORC_SHAMAN_L6_ID:
                brand_duration = setting_float(self.input.special_settings, "烙印_持続秒", 5.0) * FRAMES_PER_SECOND
                brand_percent = setting_float(self.input.special_settings, "烙印_被ダメージ上昇率%", 4.0)
                if action.action_kind == "basic" and pending_shaman_basic_brands:
                    for _ in range(pending_shaman_basic_brands):
                        vulnerability_intervals["烙印"].append((now, self._round(now + brand_duration), brand_percent))
                    pending_shaman_basic_brands = 0
                if action.action_name == "スキルB" and did_prob_hit:
                    vulnerability_intervals["烙印"].append((now, self._round(now + brand_duration), brand_percent))
                if action.action_name == "スキルC" and did_prob_hit:
                    refresh_vulnerability(
                        "スキルC", now,
                        setting_float(self.input.special_settings, "スキルC_持続秒", 5.0) * FRAMES_PER_SECOND,
                        setting_float(self.input.special_settings, "スキルC_被ダメージ上昇率%", 15.0),
                    )
                if action.action_kind == "ultimate":
                    refresh_vulnerability(
                        "究極", now,
                        setting_float(self.input.special_settings, "究極_持続秒", 10.0) * FRAMES_PER_SECOND,
                        setting_float(self.input.special_settings, "究極_被ダメージ上昇率%", 12.5),
                    )
            if unit.unit_id in GROUP_TAR_UNIT_IDS and action.action_id.endswith("-1") and action.action_kind == "probability_skill" and did_prob_hit:
                stack_count = max(0, as_int(setting_float(self.input.special_settings, "汚染物質_スキルA付与数", 1.0)))
                duration_frames = max(0.0, setting_float(self.input.special_settings, "汚染物質_持続秒", 7.0) * FRAMES_PER_SECOND)
                self.tar_contaminant_expiries = [expiry for expiry in self.tar_contaminant_expiries if expiry > now]
                self.tar_contaminant_expiries.extend([self._round(now + duration_frames)] * stack_count)
            if unit.unit_id == "15011" and action.action_id == "15011-4":
                active_effects = self.activate_topvein_ultimate_effect(active_effects, now, serial)
                result.topvein_ultimate_buff_count += 1
            if unit.unit_id == EMILY_KING_UNIT_ID and action.action_id == "EMILY_KING-3":
                # 究極の48Fモーションが終わった時点から10秒間、強化効果を開始。
                active_effects = self.activate_emily_ultimate_effect(active_effects, now, serial, result)
            # クールタイム型では「経過秒数」、マナ型では「時間経過によるマナ回復」として扱う。
            # マナ型のみ 特殊設定!マナ回復速度 を反映する。
            # 例：150%なら基礎1マナ/秒 +150% = 2.5マナ/秒。
            if unit.ultimate_type in {"マナ", "mana"}:
                gauge_gain = (frames / FRAMES_PER_SECOND) * mana_auto_gain_per_second(self.input.special_settings)
            elif unit.ultimate_type in {"条件型", "規定回数", "特殊", "条件", "count"}:
                gauge_gain = 0.0
            else:
                gauge_gain = frames / FRAMES_PER_SECOND
            gauge = min(unit.ultimate_max_gauge, gauge + gauge_gain)
            gauge = self._round(gauge)

            drone_damage_events = [(self.calculate_damage(action, snapshot), snapshot)]
            if unit.unit_id == "14002" and action.action_kind in {"basic", "probability_skill"}:
                # ドローンは同じ選択行動を同時に実行する。各ドローンごとにクリティカル判定を行い、
                # 行動時間・発動抽選は共有し、究極の追加32000%は別処理で1回だけ発生させる。
                for _ in range(1, pulse_drone_count):
                    drone_snapshot = self.build_damage_snapshot(action, active_effects, now, serial, rng)
                    drone_damage_events.append((self.calculate_damage(action, drone_snapshot), drone_snapshot))
            damage = self._round(sum(value for value, _ in drone_damage_events))
            action_critical_count = sum(1 for _, event_snapshot in drone_damage_events if event_snapshot.is_critical)
            if damage > 0:
                result.total_damage = self._round(result.total_damage + damage)
                for event_damage, event_snapshot in drone_damage_events:
                    if event_damage > 0:
                        self.add_damage_to_breakdowns(result, action, event_snapshot, event_damage)
                self.record_timed_ultimate_window_damage(result, damage, active_effects, before_now)
                if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS and scholar_ultimate_end > before_now + 1e-9:
                    scholar_accumulated_damage = self._round(scholar_accumulated_damage + damage)
            if unit.unit_id in SENNIN_KUN_UNIT_IDS and self.sennin_ult_bonus_action is not None and action.action_kind in {"basic", "probability_skill"} and (action.action_kind == "basic" or action.action_id == f"{unit.unit_id}-2"):
                ult_active = any(e.effect_name == "仙人クン_究極全ダメージ1.5倍" and e.start_frame <= before_now < (e.end_frame or before_now) for e in active_effects)
                if ult_active:
                    bonus_action = self.sennin_ult_bonus_action
                    setattr(bonus_action, "_runtime_damage_multiplier_percent", setting_float(self.input.special_settings, "究極中追加ダメージ倍率%", 2200.0))
                    self.add_sennin_damage_event(result, bonus_action, active_effects, before_now, rng, serial)
                    if hasattr(bonus_action, "_runtime_damage_multiplier_percent"):
                        delattr(bonus_action, "_runtime_damage_multiplier_percent")
            if unit.unit_id == "14002" and self.pulse_overheat_effect_active(active_effects, before_now) and action.action_kind != "ultimate":
                result.pulse_overheat_window_actual_damage = self._round(result.pulse_overheat_window_actual_damage + damage)
                result.pulse_overheat_boost_gain_damage = self._round(result.pulse_overheat_boost_gain_damage + damage / 2.0)
            if action_critical_count:
                result.critical_count += action_critical_count
                # 鬼神忍者：クリティカル時CT2秒短縮。ただし排除は例外。
                if unit.unit_id == "13007" and action.action_id != "13007-2":
                    before = gauge
                    gauge = min(unit.ultimate_max_gauge, gauge + 2.0)
                    gauge = self._round(gauge)
                    reduced = max(0.0, gauge - before)
                    if reduced > 0:
                        result.ct_reduction_count += 1
                        result.ct_reduction_seconds = self._round(result.ct_reduction_seconds + reduced)

            if unit.unit_id == "15011":
                self.add_topvein_arrow_extraction(action, result, active_effects, now, rng, serial)
                self.add_topvein_burst_extra_damage(action, result, active_effects, now, rng, serial)

            if unit.ultimate_type in {"マナ", "mana"} and action.action_kind == "basic":
                basic_mana_gain = pulse_drone_count if unit.unit_id == "14002" else 1
                gauge = min(unit.ultimate_max_gauge, gauge + basic_mana_gain)
                gauge = self._round(gauge)

            if unit.unit_id == "4006" and action.action_id == "4006-1" and did_prob_hit:
                # 猫パンチ：特殊設定の2択抽選値を使用。
                p1 = setting_percent_bonus(self.input.special_settings, "猫パンチ_マナ抽選1確率", 0.75)
                p2 = setting_percent_bonus(self.input.special_settings, "猫パンチ_マナ抽選2確率", 0.25)
                v1 = setting_float(self.input.special_settings, "猫パンチ_マナ抽選1回復量", 12.0)
                v2 = setting_float(self.input.special_settings, "猫パンチ_マナ抽選2回復量", 15.0)
                if abs((p1 + p2) - 1.0) > 1e-9:
                    raise ValueError("猫の魔法使い：猫パンチのマナ抽選1確率と2確率の合計は100%にしてください。")
                gain = v1 if rng.random() < p1 else v2
                gauge = min(unit.ultimate_max_gauge, gauge + gain)
                gauge = self._round(gauge)
                result.cat_mana_gain = self._round(result.cat_mana_gain + gain)

            counters = self.update_counters(action, counters)
            action_use_count = pulse_drone_count if unit.unit_id == "14002" and action.action_kind in {"basic", "probability_skill"} else 1
            result.action_counts[action.action_id] = result.action_counts.get(action.action_id, 0) + action_use_count
            rei_pierce_counter = self.process_rei_pierce_effect(action, rei_pierce_counter, result, active_effects, now, rng, serial)
            maou_fire_mark_counter = self.process_maou_fire_mark_effect(action, maou_fire_mark_counter, result, active_effects, now, rng, serial)
            dragon_spell_counter = self.process_dragon_spell_burst(action, dragon_spell_counter, result, active_effects, now, rng, serial)
            self.process_bird_mark_bonus(action, bird_mark_end_frame, result, active_effects, now, rng, serial)

            if hasattr(action, "_runtime_target_type"):
                delattr(action, "_runtime_target_type")
            if hasattr(action, "_runtime_damage_multiplier_percent"):
                delattr(action, "_runtime_damage_multiplier_percent")

        if unit.unit_id == "14002" and pulse_pending_damages:
            for due in sorted(d for d in pulse_pending_damages if d + 40.0 <= max_frames + 1e-9):
                damage_frame = self._round(due + 40.0)
                self.add_pulse_overheat_delayed_damage(result, active_effects, damage_frame, rng, serial)
            pulse_pending_damages = []

        if unit.unit_id == EMILY_KING_UNIT_ID:
            # エミリーは全ダメージが基本攻撃属性またはスキル属性のどちらかに属するため、
            # 試行内の累積丸め誤差を最後に調整し、属性別内訳の合計を総ダメージに一致させる。
            result.attr_damage["skill_attr"] = self._round(
                result.total_damage - result.attr_damage.get("basic_attr", 0.0)
            )

        self.accumulate_vulnerability_intervals(result, vulnerability_intervals, max_frames)
        self.accumulate_cat_magic_bonus_intervals(result, cat_magic_buff_intervals, max_frames)

        result.elapsed_frames = self._round(now)
        result.elapsed_seconds = self._round(now / FRAMES_PER_SECOND) if now > 0 else 0.0
        result.dps = self._round(result.total_damage / result.elapsed_seconds) if result.elapsed_seconds > 0 else 0.0
        return result

    def run(self) -> List[TrialResult]:
        return [self.run_trial(i) for i in range(1, self.input.unit.trial_count + 1)]


def mean_dict(results: List[TrialResult], attr: str, keys: List[str]) -> Dict[str, float]:
    return {k: sum(getattr(r, attr).get(k, 0.0) for r in results) / len(results) for k in keys}


def summarize_results(results: List[TrialResult], sim: DPSSimulator) -> Dict[str, Any]:
    dps_values = [r.dps for r in results]
    dmg_values = [r.total_damage for r in results]
    action_ids = [a.action_id for a in sim.input.actions]
    summary = {
        "ユニットID": sim.input.unit.unit_id,
        "ユニット名": sim.input.unit.unit_name,
        "試行回数": len(results),
        "平均DPS": statistics.mean(dps_values),
        "中央値DPS": statistics.median(dps_values),
        "最小DPS": min(dps_values),
        "最大DPS": max(dps_values),
        "DPS標準偏差": statistics.stdev(dps_values) if len(dps_values) >= 2 else 0.0,
        "平均総ダメージ": statistics.mean(dmg_values),
        "平均経過秒数": statistics.mean([r.elapsed_seconds for r in results]),
        "平均クリティカル回数": statistics.mean([r.critical_count for r in results]),
        "平均確率抽選回数": statistics.mean([r.probability_roll_count for r in results]),
        "平均確率スキル発動回数": statistics.mean([r.probability_hit_count for r in results]),
        "平均規定回数スキル発動回数": statistics.mean([r.count_skill_cast_count for r in results]),
        "平均究極発動回数": statistics.mean([r.ultimate_cast_count for r in results]),
        "平均究極周期秒": statistics.mean([(r.elapsed_seconds / r.ultimate_cast_count) if r.ultimate_cast_count > 0 else 0.0 for r in results]),
        "平均究極使用回数_秒間": statistics.mean([(r.ultimate_cast_count / r.elapsed_seconds) if r.elapsed_seconds > 0 else 0.0 for r in results]),
        "究極使用": "ON" if ultimate_enabled(sim.input.special_settings) else "OFF",
        "マナ回復速度": f"{setting_percent_bonus(sim.input.special_settings, 'マナ回復速度', 0.0) * 100:.3f}%" if sim.input.unit.ultimate_type in {"マナ", "mana"} else "対象外",
        "マナ自動回復量_秒間": mana_auto_gain_per_second(sim.input.special_settings) if sim.input.unit.ultimate_type in {"マナ", "mana"} else 0.0,
        "平均幸運石生成数": statistics.mean([r.lucky_stone_count for r in results]),
        "平均幸運石追加生成成功回数": statistics.mean([r.lucky_stone_bonus_count for r in results]),
        "平均幸運石生成数_秒間": statistics.mean([(r.lucky_stone_count / r.elapsed_seconds) if r.elapsed_seconds > 0 else 0.0 for r in results]),
        "追加幸運石抽選": "有効" if setting_bool(sim.input.special_settings, "追加幸運石抽選", True) else "無効",
        "敵Wave防御値": setting_float(sim.input.special_settings, "敵Wave防御値", 105.0),
        "平均矢の抽出発動回数": statistics.mean([r.topvein_arrow_extract_count for r in results]),
        "平均破裂の矢_防御値追加回数": statistics.mean([r.topvein_burst_extra_count for r in results]),
        "平均終末の時_15秒効果回数": statistics.mean([r.topvein_ultimate_buff_count for r in results]),
        "平均火炎の印発動回数": statistics.mean([r.maou_fire_mark_count for r in results]),
        "平均過熱効果回数": statistics.mean([r.pulse_overheat_buff_count for r in results]),
        "平均過熱遅延ダメージ回数": statistics.mean([r.pulse_overheat_delayed_damage_count for r in results]),
        "平均過熱中実ダメージ": statistics.mean([r.pulse_overheat_window_actual_damage for r in results]),
        "平均過熱中ダメージ2倍差分": statistics.mean([r.pulse_overheat_boost_gain_damage for r in results]),
        "平均過熱遅延32000%ダメージ": statistics.mean([r.pulse_overheat_delayed_damage_total for r in results]),
        "平均過熱関連合計ダメージ": statistics.mean([r.pulse_overheat_boost_gain_damage + r.pulse_overheat_delayed_damage_total for r in results]),
        "平均過熱関連DPS": statistics.mean([(r.pulse_overheat_boost_gain_damage + r.pulse_overheat_delayed_damage_total) / r.elapsed_seconds if r.elapsed_seconds > 0 else 0.0 for r in results]),
        "平均過熱関連DPS割合": statistics.mean([((r.pulse_overheat_boost_gain_damage + r.pulse_overheat_delayed_damage_total) / r.elapsed_seconds) / r.dps if r.elapsed_seconds > 0 and r.dps > 0 else 0.0 for r in results]),
        "平均時間制究極効果中ダメージ": statistics.mean([r.timed_ultimate_window_damage for r in results]),
        "平均時間制究極効果中DPS": statistics.mean([(r.timed_ultimate_window_damage / r.elapsed_seconds) if r.elapsed_seconds > 0 else 0.0 for r in results]),
        "平均時間制究極効果中DPS割合": statistics.mean([(r.timed_ultimate_window_damage / r.elapsed_seconds) / r.dps if r.elapsed_seconds > 0 and r.dps > 0 else 0.0 for r in results]),
        "平均時間制究極効果中ダメージ発生回数": statistics.mean([r.timed_ultimate_window_action_count for r in results]),
        "平均最終実験中累積ダメージ": statistics.mean([r.magic_scholar_accumulated_damage_total for r in results]),
        "平均最終実験反射ダメージ": statistics.mean([r.magic_scholar_echo_damage_total for r in results]),
        "平均最終実験反射回数": statistics.mean([r.magic_scholar_echo_count for r in results]),
        "平均猫パンチマナ回復量": statistics.mean([r.cat_mana_gain for r in results]),
        "平均SP獲得量": statistics.mean([r.cat_sp_gain for r in results]),
        "平均SP/秒": statistics.mean([(r.cat_sp_gain / r.elapsed_seconds) if r.elapsed_seconds > 0 else 0.0 for r in results]),
        "平均妖精王エミリー強化発動回数": statistics.mean([r.emily_buff_count for r in results]),
        "平均CT短縮発生回数": statistics.mean([r.ct_reduction_count for r in results]),
        "平均CT短縮秒数": statistics.mean([r.ct_reduction_seconds for r in results]),
        "平均斬首_単体回数": statistics.mean([r.ultimate_single_count for r in results]),
        "平均斬首_範囲回数": statistics.mean([r.ultimate_area_count for r in results]),
        "平均斬首_範囲クリティカル回数": statistics.mean([r.ultimate_area_critical_count for r in results]),
        "平均ミニ召喚スキル回数": statistics.mean([r.mini_summon_skill_cast_count for r in results]),
        "平均ミニ召喚数": statistics.mean([r.mini_summon_count for r in results]),
        "平均ミニ追加召喚成功回数": statistics.mean([r.mini_bonus_summon_count for r in results]),
        "平均ミニ時間切れ消失数": statistics.mean([r.mini_time_expire_count for r in results]),
        "平均ミニ究極素材消失数": statistics.mean([r.mini_ultimate_consume_count for r in results]),
        "平均ミニ最大同時存在数": statistics.mean([r.mini_max_alive_count for r in results]),
        "平均キング召喚数": statistics.mean([r.king_summon_count for r in results]),
        "平均キング時間切れ消失数": statistics.mean([r.king_time_expire_count for r in results]),
        "平均キング最大同時存在数": statistics.mean([r.king_max_alive_count for r in results]),
        "平均貫通抽選回数": statistics.mean([r.rei_pierce_roll_count for r in results]),
        "平均貫通発動回数": statistics.mean([r.rei_pierce_hit_count for r in results]),
        "行動別平均回数": mean_dict(results, "action_counts", action_ids),
        "行動別平均ダメージ": mean_dict(results, "action_damage", action_ids),
        "対象別平均ダメージ": mean_dict(results, "target_damage", ["single", "area"]),
        "種別別平均ダメージ": mean_dict(results, "damage_type_damage", ["physical", "magic"]),
        "属性別平均ダメージ": mean_dict(results, "attr_damage", ["basic_attr", "skill_attr", "ultimate_attr"]),
    }
    if sim.input.unit.unit_id == "4006":
        duration = sim.input.unit.trial_seconds
        denominator = max(duration * len(results), 1e-12)
        buff_percent = setting_float(sim.input.special_settings, "ニャー_魔法ダメージ上昇率%", 15.0)
        buff_fraction = buff_percent / 100.0
        total_buff_pct_seconds = sum(sum(r.cat_magic_damage_bonus_pct_seconds.values()) for r in results)
        average_magic_increase = total_buff_pct_seconds / denominator
        summary["平均ニャー魔法ダメージ上昇率"] = average_magic_increase
        summary["平均ニャー効果有効時間率"] = average_magic_increase / buff_fraction if buff_fraction > 0 else 0.0
        per_second = {"SP獲得量/秒": [], "魔法ダメージ上昇率": [], "ニャー効果有効時間率": []}
        for second in range(int(math.ceil(duration))):
            bucket_duration = min(1.0, max(0.0, duration - second))
            sp_total = sum(r.cat_sp_gain_by_second.get(second, 0.0) for r in results)
            buff_total = sum(r.cat_magic_damage_bonus_pct_seconds.get(second, 0.0) for r in results)
            sp_rate = sp_total / max(bucket_duration * len(results), 1e-12)
            magic_rate = buff_total / max(bucket_duration * len(results), 1e-12)
            per_second["SP獲得量/秒"].append(sp_rate)
            per_second["魔法ダメージ上昇率"].append(magic_rate)
            per_second["ニャー効果有効時間率"].append(magic_rate / buff_fraction if buff_fraction > 0 else 0.0)
        summary["毎秒SP・魔法強化_表"] = per_second

    if sim.input.unit.unit_id in LANCELOT_UNIT_IDS:
        duration = sim.input.unit.trial_seconds
        denominator = max(duration * len(results), 1e-12)
        source_names = ["スキルA/B", "究極"]
        source_totals = {
            source: sum(sum(r.lancelot_percentage_damage_by_source_by_second.get(source, {}).values()) for r in results)
            for source in source_names
        }
        for source, total in source_totals.items():
            summary[f"平均割合ダメージ/秒_{source}"] = (total / 100.0) / denominator
        summary["平均割合ダメージ/秒"] = sum(source_totals.values()) / (100.0 * denominator)
        per_second = {source: [] for source in source_names}
        per_second["合計割合ダメージ/秒"] = []
        for second in range(int(math.ceil(duration))):
            bucket_duration = min(1.0, max(0.0, duration - second))
            for source in source_names:
                points = sum(r.lancelot_percentage_damage_by_source_by_second.get(source, {}).get(second, 0.0) for r in results)
                per_second[source].append((points / 100.0) / max(bucket_duration * len(results), 1e-12))
            per_second["合計割合ダメージ/秒"].append(sum(per_second[source][-1] for source in source_names))
        summary["毎秒割合ダメージ_表"] = per_second

    if sim.input.unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS:
        token_id = f"{sim.input.unit.unit_id}-3"
        mark_id = f"{sim.input.unit.unit_id}-5"
        summary["平均トリックトークン発動回数"] = statistics.mean([r.action_counts.get(token_id, 0) for r in results])
        summary["平均印追加ダメージ発動回数"] = statistics.mean([r.action_counts.get(mark_id, 0) for r in results])
        summary["究極中スキル発動確率加算"] = setting_float(sim.input.special_settings, "究極中スキル発動確率加算", 0.05)
        summary["トリックトークンによる究極効果延長秒"] = setting_float(sim.input.special_settings, "トリックトークン延長秒", 0.8)

    if sim.input.unit.unit_id == "5115":
        summary["超爆破ロケット"] = "有効" if setting_bool(sim.input.special_settings, "超爆破ロケット", True) else "無効"
        summary["超爆破ロケット_発動回数"] = statistics.mean([r.action_counts.get("5115-2", 0) for r in results])

    if sim.input.unit.unit_id == LEADER_ORC_SHAMAN_L6_ID:
        duration = sim.input.unit.trial_seconds
        source_names = ["烙印", "スキルC", "究極"]
        source_totals = {
            source: sum(sum(r.damage_taken_increase_pct_seconds.get(source, {}).values()) for r in results)
            for source in source_names
        }
        denominator = max(duration * len(results), 1e-12)
        for source, total in source_totals.items():
            summary[f"平均被ダメージ上昇率_{source}"] = total / denominator
        summary["平均被ダメージ上昇率"] = sum(source_totals.values()) / denominator
        second_count = int(math.ceil(duration))
        per_second = {source: [] for source in source_names}
        per_second["合計"] = []
        for second in range(second_count):
            bucket_duration = min(1.0, max(0.0, duration - second))
            for source in source_names:
                total = sum(r.damage_taken_increase_pct_seconds.get(source, {}).get(second, 0.0) for r in results)
                per_second[source].append(total / max(bucket_duration * len(results), 1e-12))
            per_second["合計"].append(sum(per_second[source][-1] for source in source_names))
        summary["毎秒被ダメージ上昇率_表"] = per_second

    if sim.input.unit.unit_id in GREAT_CAT_UNIT_IDS:
        duration = sim.input.unit.trial_seconds
        denominator = max(duration * len(results), 1e-12)
        source_names = ["スキルA_魔法", "スキルB_魔法", "究極_クリティカル率"]
        source_totals = {
            source: sum(sum(r.damage_taken_increase_pct_seconds.get(source, {}).values()) for r in results)
            for source in source_names
        }
        average_a = source_totals["スキルA_魔法"] / denominator
        average_b = source_totals["スキルB_魔法"] / denominator
        average_crit_pp = source_totals["究極_クリティカル率"] / denominator
        crit_bonus = setting_float(sim.input.special_settings, "究極_クリティカル率上昇幅%", 10.0) / 100.0
        summary["平均魔法被ダメージ上昇率_スキルA"] = average_a
        summary["平均魔法被ダメージ上昇率_スキルB"] = average_b
        summary["平均魔法被ダメージ上昇率"] = average_a + average_b
        summary["平均究極クリティカル率上昇有効率"] = (average_crit_pp / crit_bonus) if crit_bonus > 0 else 0.0
        summary["平均究極クリティカル率上昇幅"] = average_crit_pp
        second_count = int(math.ceil(duration))
        per_second = {source: [] for source in source_names}
        per_second["魔法被ダメージ上昇率合計"] = []
        per_second["究極クリ率上昇有効率"] = []
        per_second["平均クリティカル率上昇幅"] = []
        for second in range(second_count):
            bucket_duration = min(1.0, max(0.0, duration - second))
            values = {}
            for source in source_names:
                total = sum(r.damage_taken_increase_pct_seconds.get(source, {}).get(second, 0.0) for r in results)
                values[source] = total / max(bucket_duration * len(results), 1e-12)
                per_second[source].append(values[source])
            per_second["魔法被ダメージ上昇率合計"].append(values["スキルA_魔法"] + values["スキルB_魔法"])
            per_second["究極クリ率上昇有効率"].append(values["究極_クリティカル率"] / crit_bonus if crit_bonus > 0 else 0.0)
            per_second["平均クリティカル率上昇幅"].append(values["究極_クリティカル率"])
        summary["毎秒効果率_表"] = per_second

    if sim.input.unit.unit_id == "152102":
        bat_level = int(setting_float(sim.input.special_settings, "バット強化", 15.0))
        bat_level = max(10, min(20, bat_level))
        tornado = next((a for a in sim.input.actions if a.action_id == "152102-1"), None)
        ultimate = next((a for a in sim.input.actions if a.action_id == "152102-2"), None)
        summary["バット強化"] = bat_level
        summary["竜巻スマッシュ_適用ダメージ倍率%"] = tornado.damage_multiplier_percent if tornado else 0.0
        summary["ホームラン乱打_適用モーションF"] = ultimate.fixed_frames if ultimate else 0.0
        summary["ホームラン乱打_適用ダメージ倍率%"] = ultimate.damage_multiplier_percent if ultimate else 0.0

    if sim.input.unit.unit_id == EMILY_KING_UNIT_ID:
        skill_uses = statistics.mean([
            r.action_counts.get("EMILY_KING-1", 0) + r.action_counts.get("EMILY_KING-2", 0)
            for r in results
        ])
        elapsed = statistics.mean([r.elapsed_seconds for r in results])
        summary["平均スキルA+B合計使用回数"] = skill_uses
        summary["平均スキルA+B合計使用回数_秒間"] = (skill_uses / elapsed) if elapsed > 0 else 0.0
        summary["究極発動条件"] = f"スキルA+B合計{int(sim.input.unit.ultimate_max_gauge)}回ごと"
        summary["強化効果時間"] = "究極モーション終了後10秒"
        crit_rate_bonus = setting_float(sim.input.special_settings, "究極_クリティカル率上昇幅%", 15.0) / 100.0
        physical_crit_bonus = setting_float(sim.input.special_settings, "究極_物理クリティカル倍率上昇幅%", 30.0) / 100.0
        fairy_bow_bonus = setting_float(sim.input.special_settings, "究極_妖精の弓倍率加算", 0.30)
        emily_skill_multiplier = setting_float(sim.input.special_settings, "Lv12特性_スキルダメージ倍率", 1.0)
        summary["究極中クリティカル率"] = min(1.0, sim.input.critical.critical_rate + crit_rate_bonus)
        summary["究極中物理クリティカル倍率"] = sim.input.critical.physical_crit_multiplier + physical_crit_bonus
        summary["究極中妖精の弓倍率"] = sim.input.unit.fairy_bow_multiplier + fairy_bow_bonus
        summary["究極中攻撃速度"] = sim.input.unit.base_speed * (sim.input.unit.fairy_bow_multiplier + fairy_bow_bonus)
        summary["究極中最終攻撃速度"] = (
            sim.input.unit.base_speed * (sim.input.unit.fairy_bow_multiplier + fairy_bow_bonus)
            * sim.input.unit.shared_speed_multiplier
        )
        summary["Lv.12特性_スキルダメージ倍率"] = emily_skill_multiplier
        basic_action = next((a for a in sim.input.actions if a.action_id == "EMILY_KING-0"), None)
        summary["基本攻撃_基本攻撃属性部分倍率%"] = basic_action.basic_attr_component_percent if basic_action else 0.0
        summary["基本攻撃_スキル属性部分倍率%"] = basic_action.skill_attr_component_percent if basic_action else 0.0

    effect_metrics: List[Dict[str, Any]] = []
    uid = sim.input.unit.unit_id
    if uid == LEADER_ORC_SHAMAN_L6_ID:
        for source, setting, label in [
            ("烙印", "烙印_被ダメージ上昇率%", "烙印による敵被ダメージ上昇"),
            ("スキルC", "スキルC_被ダメージ上昇率%", "スキルCによる敵被ダメージ上昇"),
            ("究極", "究極_被ダメージ上昇率%", "究極による敵被ダメージ上昇"),
        ]:
            impact = float(summary.get(f"平均被ダメージ上昇率_{source}", 0.0))
            item = {"name": label, "target": "敵被ダメージ", "description": "被ダメージ上昇率", "averageImpact": impact, "impactUnit": "percent"}
            if source != "烙印":
                base = setting_float(sim.input.special_settings, setting, 0.0) / 100.0
                item["uptime"] = min(1.0, impact / base) if base > 0 else 0.0
            effect_metrics.append(item)
    if uid in GREAT_CAT_UNIT_IDS:
        for source, setting, label in [
            ("スキルA_魔法", "スキルA_魔法被ダメージ上昇率%", "スキルAによる敵魔法被ダメージ上昇"),
            ("スキルB_魔法", "スキルB_魔法被ダメージ上昇率%", "スキルBによる敵魔法被ダメージ上昇"),
        ]:
            impact = float(summary.get("平均魔法被ダメージ上昇率_" + source.split("_")[0], 0.0))
            base = setting_float(sim.input.special_settings, setting, 0.0) / 100.0
            effect_metrics.append({"name": label, "target": "敵魔法被ダメージ", "description": "被ダメージ上昇率", "averageImpact": impact, "impactUnit": "percent", "uptime": min(1.0, impact / base) if base > 0 else 0.0})
        effect_metrics.append({"name": "究極によるクリティカル率上昇", "target": "自己/味方", "description": "クリティカル率上昇幅", "averageImpact": float(summary.get("平均究極クリティカル率上昇幅", 0.0)), "impactUnit": "percentage_point", "uptime": float(summary.get("平均究極クリティカル率上昇有効率", 0.0))})
    if uid == "4006":
        effect_metrics.append({"name": "ニャーによる味方魔法ダメージ上昇", "target": "味方魔法ダメージ", "description": "魔法ダメージ上昇率", "averageImpact": float(summary.get("平均ニャー魔法ダメージ上昇率", 0.0)), "impactUnit": "percent", "uptime": float(summary.get("平均ニャー効果有効時間率", 0.0))})

    descriptor_keys = sorted({key for r in results for key in r.effect_descriptors})
    for key in descriptor_keys:
        descriptor = next(r.effect_descriptors[key] for r in results if key in r.effect_descriptors)
        name, stat, operation = descriptor["name"], descriptor["stat"], descriptor["operation"]
        value = float(descriptor["value"])
        uptime = statistics.mean([(r.effect_active_frames_by_name.get(name, 0.0) / r.elapsed_frames) if r.elapsed_frames > 0 else 0.0 for r in results])
        active_seconds = statistics.mean([r.effect_active_frames_by_name.get(name, 0.0) / FRAMES_PER_SECOND for r in results])
        impact = None; impact_unit = "value"
        if stat in {"final_damage_multiplier", "basic_attr_multiplier"}:
            delta = (value - 1.0) if operation == "multiply" else value if operation == "add" else value - 1.0
            impact = delta * uptime; impact_unit = "percent"
        elif stat in {"critical_rate", "probability_addition"}:
            impact = value * uptime; impact_unit = "percentage_point"
        elif stat == "physical_crit_multiplier":
            impact = value * uptime; impact_unit = "multiplier"
        elif stat == "speed_bonus":
            impact = value * uptime; impact_unit = "speed_bonus"
        elif stat == "speed_multiplier":
            impact = ((value - 1.0) if operation == "multiply" else value) * uptime; impact_unit = "percent"
        effect_metrics.append({"name": name, "target": "自己/味方", "stat": stat, "operation": operation, "value": value, "uptime": uptime, "activeSeconds": active_seconds, "averageImpact": impact, "impactUnit": impact_unit})
    summary["効果影響一覧"] = effect_metrics

    return summary


def autosize(ws, max_width: int = 42) -> None:
    for col in ws.columns:
        letter = get_column_letter(col[0].column)
        max_len = 0
        for cell in col:
            if cell.value is not None:
                max_len = max(max_len, len(str(cell.value)))
        ws.column_dimensions[letter].width = min(max(max_len + 2, 10), max_width)


def apply_header_style(ws) -> None:
    fill = PatternFill("solid", fgColor="1F4E79")
    font = Font(bold=True, color="FFFFFF")
    border = Border(bottom=Side(style="thin", color="A6A6A6"))
    for cell in ws[1]:
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border


def write_result_xlsx(results: List[TrialResult], summary: Dict[str, Any], sim: DPSSimulator, output_xlsx: Path) -> Path:
    output_xlsx.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    ws = wb.active
    ws.title = "概要"
    ws.append(["項目", "値"])
    for k, v in summary.items():
        if not isinstance(v, dict):
            ws.append([k, v])
    apply_header_style(ws)
    for row in ws.iter_rows(min_row=2, max_col=2):
        key = str(row[0].value)
        if "割合" in key or "上昇率" in key or "有効率" in key or "上昇幅" in key or "確率加算" in key:
            row[1].number_format = '0.00%'
        elif "ダメージ" in key:
            row[1].number_format = '#,##0'
        elif "DPS" in key:
            row[1].number_format = '#,##0.000000'
        elif "秒数" in key or "周期" in key or "秒間" in key:
            row[1].number_format = '#,##0.000000'
        else:
            row[1].number_format = '#,##0.000'
    autosize(ws)

    per_second = summary.get("毎秒被ダメージ上昇率_表")
    if per_second:
        ws = wb.create_sheet("毎秒被ダメージ上昇率")
        ws.append(["経過秒（区間終端）", "烙印由来", "スキルC由来", "究極由来", "合計上昇率"])
        for second in range(len(per_second["合計"])):
            ws.append([
                second + 1,
                per_second["烙印"][second],
                per_second["スキルC"][second],
                per_second["究極"][second],
                per_second["合計"][second],
            ])
        apply_header_style(ws)
        for row in ws.iter_rows(min_row=2, min_col=2, max_col=5):
            for cell in row:
                cell.number_format = '0.00%'
        autosize(ws)

    per_effect = summary.get("毎秒効果率_表")
    if per_effect:
        ws = wb.create_sheet("毎秒効果率")
        ws.append(["経過秒（区間終端）", "スキルA_魔法被ダメージ上昇率", "スキルB_魔法被ダメージ上昇率", "魔法被ダメージ上昇率合計", "究極クリ率上昇の有効時間率", "平均クリティカル率上昇幅"])
        for second in range(len(per_effect["魔法被ダメージ上昇率合計"])):
            ws.append([second + 1, per_effect["スキルA_魔法"][second], per_effect["スキルB_魔法"][second], per_effect["魔法被ダメージ上昇率合計"][second], per_effect["究極クリ率上昇有効率"][second], per_effect["平均クリティカル率上昇幅"][second]])
        apply_header_style(ws)
        for row in ws.iter_rows(min_row=2, min_col=2, max_col=6):
            for cell in row:
                cell.number_format = '0.00%'
        autosize(ws)

    cat_per_second = summary.get("毎秒SP・魔法強化_表")
    if cat_per_second:
        ws = wb.create_sheet("毎秒SP・魔法強化")
        ws.append(["経過秒（区間終端）", "SP獲得量/秒", "魔法ダメージ上昇率", "ニャー効果有効時間率"])
        for second in range(len(cat_per_second["SP獲得量/秒"])):
            ws.append([second + 1, cat_per_second["SP獲得量/秒"][second], cat_per_second["魔法ダメージ上昇率"][second], cat_per_second["ニャー効果有効時間率"][second]])
        apply_header_style(ws)
        for row in ws.iter_rows(min_row=2, min_col=2, max_col=2):
            row[0].number_format = '#,##0.000'
        for row in ws.iter_rows(min_row=2, min_col=3, max_col=4):
            for cell in row:
                cell.number_format = '0.00%'
        autosize(ws)

    lancelot_per_second = summary.get("毎秒割合ダメージ_表")
    if lancelot_per_second:
        ws = wb.create_sheet("毎秒割合ダメージ")
        ws.append(["経過秒（区間終端）", "スキルA/B由来割合ダメージ/秒", "究極由来割合ダメージ/秒", "合計割合ダメージ/秒"])
        for second in range(len(lancelot_per_second["合計割合ダメージ/秒"])):
            ws.append([second + 1, lancelot_per_second["スキルA/B"][second], lancelot_per_second["究極"][second], lancelot_per_second["合計割合ダメージ/秒"][second]])
        apply_header_style(ws)
        for row in ws.iter_rows(min_row=2, min_col=2, max_col=4):
            for cell in row:
                cell.number_format = '0.00%'
        autosize(ws)

    action_map = {a.action_id: a for a in sim.input.actions}
    action_ids = [a.action_id for a in sim.input.actions]
    ws = wb.create_sheet("行動別")
    ws.append(["行動ID", "行動名", "行動種類", "平均回数", "平均ダメージ", "DPS", "DPS割合"])
    avg_elapsed_seconds = summary.get("平均経過秒数", 0.0) or 0.0
    avg_total_dps = summary.get("平均DPS", 0.0) or 0.0
    for aid in action_ids:
        a = action_map[aid]
        avg_damage = summary["行動別平均ダメージ"].get(aid, 0.0)
        action_dps = (avg_damage / avg_elapsed_seconds) if avg_elapsed_seconds > 0 else 0.0
        dps_ratio = (action_dps / avg_total_dps) if avg_total_dps > 0 else 0.0
        ws.append([aid, a.action_name, japanese_action_kind(a.action_kind), summary["行動別平均回数"].get(aid, 0.0), avg_damage, action_dps, dps_ratio])
    apply_header_style(ws)
    for row in ws.iter_rows(min_row=2):
        row[3].number_format = '#,##0.000'
        row[4].number_format = '#,##0'
        row[5].number_format = '#,##0.000000'
        row[6].number_format = '0.00%'
    autosize(ws)

    ws = wb.create_sheet("試行結果")
    base_fields = [
        "試行", "総ダメージ", "経過秒数", "DPS", "クリティカル回数", "確率抽選回数", "確率スキル発動回数", "規定回数スキル発動回数", "究極発動回数", "CT短縮発生回数", "CT短縮秒数", "斬首_単体回数", "斬首_範囲回数", "斬首_範囲クリティカル回数",
        "ミニ召喚スキル回数", "ミニ召喚数", "ミニ追加召喚成功回数", "ミニ時間切れ消失数", "ミニ究極素材消失数", "ミニ最大同時存在数", "キング召喚数", "キング時間切れ消失数", "キング最大同時存在数",
        "貫通抽選回数", "貫通発動回数", "幸運石生成数", "幸運石追加生成成功回数", "矢の抽出発動回数", "破裂の矢_防御値追加回数", "終末の時_15秒効果回数", "火炎の印発動回数", "過熱効果回数", "過熱遅延ダメージ回数", "過熱中実ダメージ", "過熱中ダメージ2倍差分", "過熱遅延32000%ダメージ", "時間制究極効果中ダメージ", "時間制究極効果中ダメージ発生回数",
        "猫パンチマナ回復量", "SP獲得量", "妖精王エミリー強化発動回数", "最終実験中累積ダメージ", "最終実験反射ダメージ", "最終実験反射回数"
    ]
    fields = base_fields + [f"回数_{action_map[aid].action_name}" for aid in action_ids] + [f"ダメージ_{action_map[aid].action_name}" for aid in action_ids]
    ws.append(fields)
    for r in results:
        row = [
            r.trial_index, r.total_damage, r.elapsed_seconds, r.dps, r.critical_count, r.probability_roll_count, r.probability_hit_count, r.count_skill_cast_count, r.ultimate_cast_count, r.ct_reduction_count, r.ct_reduction_seconds, r.ultimate_single_count, r.ultimate_area_count, r.ultimate_area_critical_count,
            r.mini_summon_skill_cast_count, r.mini_summon_count, r.mini_bonus_summon_count, r.mini_time_expire_count, r.mini_ultimate_consume_count, r.mini_max_alive_count, r.king_summon_count, r.king_time_expire_count, r.king_max_alive_count,
            r.rei_pierce_roll_count, r.rei_pierce_hit_count, r.lucky_stone_count, r.lucky_stone_bonus_count, r.topvein_arrow_extract_count, r.topvein_burst_extra_count, r.topvein_ultimate_buff_count, r.maou_fire_mark_count, r.pulse_overheat_buff_count, r.pulse_overheat_delayed_damage_count, r.pulse_overheat_window_actual_damage, r.pulse_overheat_boost_gain_damage, r.pulse_overheat_delayed_damage_total, r.timed_ultimate_window_damage, r.timed_ultimate_window_action_count, r.cat_mana_gain, r.cat_sp_gain, r.emily_buff_count, r.magic_scholar_accumulated_damage_total, r.magic_scholar_echo_damage_total, r.magic_scholar_echo_count
        ]
        row.extend([r.action_counts.get(aid, 0) for aid in action_ids])
        row.extend([r.action_damage.get(aid, 0.0) for aid in action_ids])
        ws.append(row)
    apply_header_style(ws)
    for col_idx, header in enumerate(fields, start=1):
        for cell in ws.iter_cols(min_col=col_idx, max_col=col_idx, min_row=2, max_row=ws.max_row):
            for c in cell:
                if "ダメージ" in header:
                    c.number_format = '#,##0'
                elif header == "DPS":
                    c.number_format = '#,##0.000000'
                elif "秒" in header:
                    c.number_format = '#,##0.000000'
                else:
                    c.number_format = '#,##0'
    autosize(ws, max_width=30)

    ws = wb.create_sheet("内訳")
    ws.append(["区分", "項目", "値"])
    for section, label_map in [
        ("対象別平均ダメージ", {"single": "単体", "area": "範囲"}),
        ("種別別平均ダメージ", {"physical": "物理", "magic": "魔法"}),
        ("属性別平均ダメージ", {"basic_attr": "基本攻撃属性", "skill_attr": "スキル属性", "ultimate_attr": "究極属性"}),
        ("行動別平均回数", {aid: action_map[aid].action_name for aid in action_ids}),
        ("行動別平均ダメージ", {aid: action_map[aid].action_name for aid in action_ids}),
    ]:
        for k, v in summary.get(section, {}).items():
            ws.append([section, label_map.get(k, k), v])
    apply_header_style(ws)
    for row in ws.iter_rows(min_row=2):
        if "ダメージ" in str(row[0].value):
            row[2].number_format = '#,##0'
        else:
            row[2].number_format = '#,##0.000'
    autosize(ws)

    ws = wb.create_sheet("設定確認")
    ws.append(["項目", "値"])
    unit = sim.input.unit
    for k, v in [
        ("ユニットID", unit.unit_id), ("ユニット名", unit.unit_name), ("基礎攻撃力", unit.base_attack),
        ("基礎攻撃速度", unit.base_speed), ("妖精の弓倍率", unit.fairy_bow_multiplier), ("最終攻撃速度", 4.0 if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS else unit.base_speed * unit.fairy_bow_multiplier * unit.shared_speed_multiplier),
        ("究極タイプ", unit.ultimate_type), ("究極必要値", unit.ultimate_max_gauge), ("究極使用", "ON" if ultimate_enabled(sim.input.special_settings) else "OFF"), ("試行秒数", unit.trial_seconds), ("試行回数", unit.trial_count),
    ]:
        ws.append([k, v])
    if unit.unit_id == EMILY_KING_UNIT_ID:
        ws.append(["Lv.12特性_スキルダメージ倍率", setting_float(sim.input.special_settings, "Lv12特性_スキルダメージ倍率", 1.0)])
    ws.append([])
    ws.append(["行動ID", "行動名", "種類", "ダメージ倍率%", "固定フレーム", "発動確率", "必要回数", "対象", "ダメージ種別", "備考", "基本攻撃属性部分倍率%", "スキル属性部分倍率%"])
    for a in sim.input.actions:
        ws.append([a.action_id, a.action_name, japanese_action_kind(a.action_kind), a.damage_multiplier_percent, a.fixed_frames, a.probability, a.required_count, japanese_target(a.target_type), japanese_damage_type(a.damage_type), a.notes, a.basic_attr_component_percent, a.skill_attr_component_percent])
    if unit.unit_id in GROUP_TAR_UNIT_IDS:
        ws.append([])
        ws.append(["群体タール特殊仕様", "内容"])
        ws.append(["汚染物質", f"スキルA成功時に{as_int(setting_float(sim.input.special_settings, '汚染物質_スキルA付与数', 1.0))}個付与。付与ごとに{setting_float(sim.input.special_settings, '汚染物質_持続秒', 7.0):g}秒後に個別消滅。"])
        ws.append(["究極追加ダメージ", f"究極発動時に有効な汚染物質1個につき{setting_float(sim.input.special_settings, '汚染物質1つあたり究極追加倍率%', 6500.0):g}%物理ダメージを追加。"])
    if unit.unit_id in GREAT_CAT_UNIT_IDS:
        ws.append([])
        ws.append(["効果率計測", "毎秒シートは各秒間の時間平均。全期間平均は概要に表示。ダメージ量による重み付けなし。究極のクリティカル率上昇幅は、10%の強化中有効時間率と時間平均上昇幅を併記。"])
        ws.append(["合成方式", "スキルA/Bの魔法被ダメージ上昇率は加算。各効果と究極は再発動時に個別更新し、発動時から5秒間有効。"])
    if unit.unit_id == LEADER_ORC_SHAMAN_L6_ID:
        ws.append([])
        ws.append(["被ダメージ上昇率計測", "毎秒シートは各秒間の時間平均。全期間平均は概要に表示。味方のダメージ量による重み付けなし。"])
        ws.append(["合成方式", "烙印・スキルC・究極の有効な上昇率を加算。スキルCと究極はそれぞれ非重複で再発動時に持続時間を更新。"])
    if unit.unit_id in BOSS_BIRD_TELLER_UNIT_IDS:
        ws.append([])
        ws.append(["ボス選鳥師特殊仕様", "内容"])
        ws.append(["トリックトークン", "スキルA/B成功合計3回ごとに1000%魔法ダメージ。印が有効なら別判定の2600%魔法ダメージを追加。いずれもフレームなし。"])
        ws.append(["スキルB強化", "B効果中に発動するトリックトークンは基本1000%部分に110%を加算。印による追加2600%には加算しない。"])
        probability_addition = setting_float(sim.input.special_settings, "究極中スキル発動確率加算", 0.05)
        ws.append(["究極効果", f"マナ{unit.ultimate_max_gauge:g}で30000%魔法ダメージ。発動時から12秒間、スキルA/Bの発動確率にそれぞれ{probability_addition*100:g}ポイント加算。効果中にトリックトークンが発動するたび残り時間を0.8秒延長。"])
    if unit.unit_id in MAGIC_SCHOLAR_UNIT_IDS:
        ws.append([])
        ws.append(["魔導学者ビリ特殊仕様", "内容"])
        ws.append(["攻撃速度", "妖精の弓倍率・共有速度倍率・その他速度効果を無視し、常に4.0固定。"])
        ws.append(["基本攻撃", "2000%。基本攻撃属性とスキル属性を持つ魔法ダメージ。"])
        ws.append(["オーバードライブ", "16000%魔法ダメージ、10F。発動から3秒以内に再当選した場合は10Fの基本攻撃へ置換。"])
        ws.append(["最終実験", f"マナ{unit.ultimate_max_gauge:g}で発動。{setting_float(sim.input.special_settings, '最終実験_持続秒', 10.0):g}秒間、全ダメージを{setting_float(sim.input.special_settings, '最終実験_ダメージ倍率', 1.25 if unit.unit_id.endswith('L6') else 1.5):g}倍。その間に与えたダメージ合計の{setting_float(sim.input.special_settings, '最終実験_累積ダメージ反射割合', 0.5):.0%}を、効果終了時に追加ダメージとして発生。"])
    if unit.unit_id in LANCELOT_UNIT_IDS:
        ws.append([])
        ws.append(["騎士ランスロット特殊仕様", "内容"])
        ws.append(["パッシブA", f"基本攻撃/スキルA/スキルB/究極の合計{as_int(setting_float(sim.input.special_settings, 'パッシブA_必要回数', 5.0))}回ごとに、フレームなし{setting_float(sim.input.special_settings, 'パッシブA_魔法ダメージ倍率%', 4400.0):g}%魔法ダメージ。パッシブ自身は回数に含まない。"])
        ws.append(["割合ダメージ", "スキルA/B成功時と究極発動時に記録。毎秒シートの値は数値ダメージではなく、敵HPに対する割合の時間平均。"])
        ws.append(["スキルB強化", f"B発動後、次に使うA/B/究極の直接魔法ダメージを{setting_float(sim.input.special_settings, 'スキルB_次回魔法ダメージ倍率', 1.25):g}倍。割合ダメージとパッシブAには適用しない。"])
    if unit.unit_id in DRAGON_LEVEL_UNIT_IDS:
        ws.append([])
        ws.append(["スキル合計ボーナス", "スキルA/Bの成功回数を合算し、5回ごとに2500%魔法ダメージをフレーム消費なしで発生。発動後カウントをリセット。"])
    if unit.unit_id == "15023":
        ws.append([])
        ws.append(["特殊効果", "内容"])
        ws.append(["チャージショット", "次におこなう10回の攻撃終了時まで攻撃速度+15%。妖精の弓倍率へ+0.15加算。対象行動ID：15023-0,15023-1,15023-3,15023-4。再発動時は残り回数を10回に更新。"] )
    if unit.unit_id == "15019":
        ws.append([])
        ws.append(["特殊効果", "内容"])
        ws.append(["怪物樹木ダメージ補正", "ミニ怪物樹木とキング怪物樹木が与えるダメージに1.35倍補正。チョナ本体の攻撃力・クリティカル・単体/範囲/物理/魔法/属性補正を基準に計算。"] )
        ws.append(["ミニ怪物樹木", "召喚後1200F存在。登場40F後から行動開始。通常2000%単体物理、62Fごと。12%で尖った棘4500%範囲物理、64F。"] )
        ws.append(["キング怪物樹木", "召喚後1200F存在。登場40F後から行動開始。通常7000%範囲物理、初回52F、以後42F/52F交互。15%で巨大な根22000%範囲物理、62F。確率スキルは通常リズムを進めない。"] )
        ws.append(["条件型究極", "ミニが5体以上いる場合、次のチョナ本体行動として48Fの究極を最優先発動。開始時に残り時間が短いミニ5体を消失させ、キング1体を召喚。"] )
    if unit.unit_id in {"15109", "DIANE_DEATH_L6", "DIANE_DEATH_L12"}:
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        mana_bonus = setting_percent_bonus(sim.input.special_settings, "マナ回復速度", 0.0)
        mana_rate = mana_auto_gain_per_second(sim.input.special_settings)
        ws.append(["マナ型究極", f"基本攻撃終了時にマナ+1。さらに時間経過で1秒ごとに{mana_rate:g}マナ回復。マナ回復速度={mana_bonus*100:g}%（基礎1マナ/秒に加算）。必要マナに到達すると次の行動として究極を発動。"] )
        ws.append(["防御減少倍率", "防御減少倍率は物理属性にのみ適用。ダイアン死神の攻撃は魔法属性のため、防御減少倍率は適用されない。"] )
    if unit.unit_id == "15026":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        ws.append(["貫通", "15026-2はフレームを持たない瞬間効果。15026-0/15026-1の終了時にカウントし、2回到達時に50%抽選。成功時のみ2500%範囲物理ダメージ。失敗時もカウントを0に戻し、何も起こらない。"] )
        ws.append(["行動選択", "15026-2は通常の行動選択には入らない。剣気・究極・基本攻撃のフレーム進行とは別に処理する。"] )
    if unit.unit_id == "5007":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        onoff = "有効" if setting_bool(sim.input.special_settings, "追加幸運石抽選", True) else "無効"
        ws.append(["幸運石生成", f"究極発動時に幸運石を1個生成する。追加幸運石抽選={onoff}。有効時のみ20%の確率で追加でもう1個生成する。追加抽選は1回のみ。"] )
        ws.append(["究極周期", "結果の概要シートに、平均究極周期秒と平均究極使用回数_秒間を出力する。"] )
    if unit.unit_id == "15011":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        enemy_def = setting_float(sim.input.special_settings, "敵Wave防御値", 105.0)
        ws.append(["矢の抽出", "黄金の矢/基本攻撃時にフレームなし追加ダメージ。通常2000%、終末の時15秒中は4000%。"] )
        ws.append(["破裂の矢", f"33000%とは別に、敵Wave防御値{enemy_def}×100%={enemy_def*100.0}%の属性なし追加ダメージを発生させる。"] )
        ws.append(["終末の時", "2Fモーション後の15秒間、矢の抽出を4000%化。最終速度に1Fごと+0.417%、最大3.502倍の速度倍率を適用。"] )
    if unit.unit_id == "15006":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        ws.append(["火炎の印", "行動フレームを持たない瞬間effect。15006-2/15006-3/15006-4など、設定されたカウント対象スキルが合計5回発動するたび、2500%魔法ダメージ。スキル属性あり。"] )
        mana_bonus = setting_percent_bonus(sim.input.special_settings, "マナ回復速度", 0.0)
        mana_rate = mana_auto_gain_per_second(sim.input.special_settings)
        ws.append(["マナ型究極", f"基本攻撃終了時にマナ+1。さらに時間経過で1秒ごとに{mana_rate:g}マナ回復。マナ回復速度={mana_bonus*100:g}%（基礎1マナ/秒に加算）。必要マナに到達すると次の行動として究極を発動。"] )
    if unit.unit_id == "14002":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        mana_bonus = setting_percent_bonus(sim.input.special_settings, "マナ回復速度", 0.0)
        mana_rate = mana_auto_gain_per_second(sim.input.special_settings)
        ws.append(["マナ型究極", f"基本攻撃終了時にマナ+1。さらに時間経過で1秒ごとに{mana_rate:g}マナ回復。マナ回復速度={mana_bonus*100:g}%（基礎1マナ/秒に加算）。必要マナに到達すると次の行動として究極を発動。"] )
        ws.append(["ドローン攻撃", "基本攻撃/スキルは1行動の発動抽選・行動時間を共有した4機同時攻撃として扱い、ドローンごとにクリティカル判定。基本攻撃のマナ+1も4機分。究極の全体バフは4機すべてへ適用。"] )
        ws.append(["過熱", "発動時モーションなし。究極開始から400Fまでは通常どおり攻撃を繰り返しつつ全体最終ダメージ2倍。速度は開始後1Fごとに+0.6%、250Fで2.5倍に到達し、400Fまで保持。このユニットのみ速度上限8.0は無視する。"] )
        ws.append(["過熱ダメージモーション", "究極開始400F後、40Fのモーションによって32000%範囲魔法ダメージを1回発生させる。4機のドローン攻撃にはせず、この32000%には過熱中の最終ダメージ2倍は適用しない。"] )
    if unit.unit_id == "4006":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        cp1 = setting_percent_bonus(sim.input.special_settings, "猫パンチ_マナ抽選1確率", 0.75) * 100.0
        cp2 = setting_percent_bonus(sim.input.special_settings, "猫パンチ_マナ抽選2確率", 0.25) * 100.0
        cv1 = setting_float(sim.input.special_settings, "猫パンチ_マナ抽選1回復量", 12.0)
        cv2 = setting_float(sim.input.special_settings, "猫パンチ_マナ抽選2回復量", 15.0)
        sp1 = setting_percent_bonus(sim.input.special_settings, "ニャー_SP抽選1確率", 0.75) * 100.0
        sp2 = setting_percent_bonus(sim.input.special_settings, "ニャー_SP抽選2確率", 0.25) * 100.0
        sv1 = setting_float(sim.input.special_settings, "ニャー_SP抽選1獲得量", 10.0)
        sv2 = setting_float(sim.input.special_settings, "ニャー_SP抽選2獲得量", 12.5)
        ws.append(["猫パンチのマナ回復", f"特殊設定で2択の確率・回復量を変更可能。現在：{cp1:g}%でマナ+{cv1:g}、{cp2:g}%でマナ+{cv2:g}。マナ回復は究極必要マナへの到達を早めるため、究極周期が変動する。"] )
        ws.append(["ニャーのSP", f"特殊設定で2択の確率・獲得量を変更可能。現在：{sp1:g}%でSP+{sv1:g}、{sp2:g}%でSP+{sv2:g}。概要に平均SP獲得量と平均SP/秒を出力。"] )
        magic_buff_percent = setting_float(sim.input.special_settings, "ニャー_魔法ダメージ上昇率%", 15.0)
        magic_buff_duration = setting_float(sim.input.special_settings, "ニャー_魔法ダメージ上昇持続秒", 3.0)
        ws.append(["ニャーの魔法ダメージ強化", f"発動時から{magic_buff_duration:g}秒間、味方の魔法ダメージを{magic_buff_percent:g}%上昇。再発動時は効果時間を更新。概要に全期間の時間平均と有効率、毎秒SP・魔法強化シートに毎秒値を出力。味方の実ダメージ量による重み付けなし。"] )
        mana_bonus = setting_percent_bonus(sim.input.special_settings, "マナ回復速度", 0.0)
        mana_rate = mana_auto_gain_per_second(sim.input.special_settings)
        ws.append(["マナ型究極", f"時間経過で1秒ごとに{mana_rate:g}マナ回復。マナ回復速度={mana_bonus*100:g}%（基礎1マナ/秒に加算）。基本攻撃終了時マナ+1。"] )
    if unit.unit_id == "5115":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        onoff = "有効" if setting_bool(sim.input.special_settings, "超爆破ロケット", True) else "無効"
        ws.append(["超爆破ロケット", f"設定={onoff}。有効時、基本攻撃またはチューチュービームが合計15回発動するたびに16000%範囲物理ダメージ、44F。無効時は発動しない。"] )
        ws.append(["ミニチュー", "究極。クールタイム80秒。70000%範囲物理ダメージ、60F。クールタイム値は基礎テーブルのロケッチュー(変身後)を採用。"] )

    if unit.unit_id == "152102":
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        bat_level = int(setting_float(sim.input.special_settings, "バット強化", 15.0))
        ws.append(["バット強化", f"特殊設定シートのバット強化を使用。範囲は10～20、デフォルト15。現在値={bat_level}。"] )
        ws.append(["竜巻スマッシュ", f"25000% + 80×バット強化。現在値では {25000 + 80 * bat_level}% として計算。"] )
        ws.append(["ホームラン乱打", "バット強化値によりモーション値とダメージ倍率を専用表で上書き。"] )
        ws.append(["バット強化", "モーションF", "ホームラン乱打ダメージ%"])
        for lv, frames, dmg in [
            (10,90,65000),(11,90,65500),(12,105,79200),(13,105,79800),(14,120,93800),(15,120,94500),
            (16,150,108800),(17,150,109600),(18,170,124200),(19,170,125100),(20,200,140000),
        ]:
            ws.append([lv, frames, dmg])
    if unit.unit_id == EMILY_KING_UNIT_ID:
        ws.append([])
        ws.append(["特殊仕様", "内容"])
        ws.append(["究極発動条件", f"スキルAとスキルBの合計使用回数が{int(unit.ultimate_max_gauge)}回に達するたびに発動。"])
        ws.append(["究極モーション", "48F。ダメージなし。"])
        ws.append(["基本攻撃属性内訳", "基本攻撃1500%のうち、100%は基本攻撃属性、1400%はスキル属性として別々に倍率計算する。クリティカル判定は1回の基本攻撃につき共通。"])
        ws.append(["Lv.12特性", f"基本攻撃のスキル属性1400%部分とスキルA/Bダメージに{setting_float(sim.input.special_settings, 'Lv12特性_スキルダメージ倍率', 1.0):g}倍補正。基本攻撃属性100%部分とLv6には適用しない。"])
        ws.append(["強化効果", f"究極モーション終了後から10秒間。基礎クリティカル率{sim.input.critical.critical_rate*100:g}%に{setting_float(sim.input.special_settings, '究極_クリティカル率上昇幅%', 15.0):g}ポイント加算、物理クリティカル倍率{sim.input.critical.physical_crit_multiplier:g}に{setting_float(sim.input.special_settings, '究極_物理クリティカル倍率上昇幅%', 30.0)/100:g}加算、妖精の弓倍率{sim.input.unit.fairy_bow_multiplier:g}に{setting_float(sim.input.special_settings, '究極_妖精の弓倍率加算', 0.30):g}加算。"])
        ws.append(["攻撃速度計算", "究極中は妖精の弓倍率に0.30を加算。その後に共有攻撃速度倍率を乗算。スキルA/Bの固定32Fは変更しない。"])
    apply_header_style(ws)
    for cell in ws[13] if ws.max_row >= 13 else []:
        cell.fill = PatternFill("solid", fgColor="5B9BD5")
        cell.font = Font(bold=True, color="FFFFFF")
    for row in ws.iter_rows():
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    for col_letter in ["B", "J"]:
        ws.column_dimensions[col_letter].width = 40
    autosize(ws)

    wb.save(output_xlsx)
    return output_xlsx


def print_summary(summary: Dict[str, Any], sim: DPSSimulator) -> None:
    print("=== ラッキー傭兵団 DPS シミュレーター ===")
    print(f"Version: {SCRIPT_VERSION}")
    print(f"ユニット: {summary['ユニット名']} ({summary['ユニットID']})")
    print(f"試行回数: {summary['試行回数']}")
    print(f"平均DPS: {summary['平均DPS']:.6f}")
    print(f"中央値DPS: {summary['中央値DPS']:.6f}")
    print(f"最小DPS: {summary['最小DPS']:.6f}")
    print(f"最大DPS: {summary['最大DPS']:.6f}")
    print(f"平均究極周期秒: {summary['平均究極周期秒']:.6f}")
    print(f"平均究極使用回数_秒間: {summary['平均究極使用回数_秒間']:.6f}")
    print(f"究極使用: {summary['究極使用']}")
    if sim.input.unit.unit_id == "5007":
        print(f"追加幸運石抽選: {summary['追加幸運石抽選']}")
        print(f"平均幸運石生成数: {summary['平均幸運石生成数']:.3f}")
        print(f"平均幸運石生成数_秒間: {summary['平均幸運石生成数_秒間']:.6f}")
    if sim.input.unit.unit_id == "15011":
        print(f"敵Wave防御値: {summary['敵Wave防御値']:.3f}")
        print(f"平均矢の抽出発動回数: {summary['平均矢の抽出発動回数']:.3f}")
    if sim.input.unit.unit_id == "5115":
        print(f"超爆破ロケット: {summary['超爆破ロケット']}")
        print(f"超爆破ロケット_発動回数: {summary['超爆破ロケット_発動回数']:.3f}")
    if sim.input.unit.unit_id == "152102":
        print(f"バット強化: {summary['バット強化']:.0f}")
        print(f"竜巻スマッシュ_適用ダメージ倍率%: {summary['竜巻スマッシュ_適用ダメージ倍率%']:.0f}")
        print(f"ホームラン乱打_適用モーションF: {summary['ホームラン乱打_適用モーションF']:.0f}")
        print(f"ホームラン乱打_適用ダメージ倍率%: {summary['ホームラン乱打_適用ダメージ倍率%']:.0f}")
    if sim.input.unit.unit_id == EMILY_KING_UNIT_ID:
        print(f"平均スキルA+B合計使用回数: {summary['平均スキルA+B合計使用回数']:.3f}")
        print(f"平均妖精王エミリー強化発動回数: {summary['平均妖精王エミリー強化発動回数']:.3f}")
        print(f"Lv.12特性スキルダメージ倍率: {summary['Lv.12特性_スキルダメージ倍率']:.3f}倍")
        print(f"基本攻撃属性内訳: {summary['基本攻撃_基本攻撃属性部分倍率%']:.0f}% + スキル属性{summary['基本攻撃_スキル属性部分倍率%']:.0f}%")
        print(f"平均時間制究極効果中DPS: {summary['平均時間制究極効果中DPS']:.3f}")
        print(f"平均時間制究極効果中DPS割合: {summary['平均時間制究極効果中DPS割合']:.3%}")
    print("\n-- 行動別平均 --")
    action_map = {a.action_id: a for a in sim.input.actions}
    for aid, count in summary["行動別平均回数"].items():
        print(f"{action_map[aid].action_name}: 回数={count:.3f}, ダメージ={summary['行動別平均ダメージ'].get(aid, 0.0):.0f}")


def _show_error_message(title: str, message: str) -> None:
    try:
        import tkinter as tk
        from tkinter import messagebox
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        messagebox.showerror(title, message)
        root.destroy()
    except Exception:
        pass


def ask_open_xlsx() -> Optional[Path]:
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        path = filedialog.askopenfilename(
            title="入力Excelファイルを選択してください",
            filetypes=[("Excel files", "*.xlsx"), ("All files", "*.*")],
        )
        root.destroy()
        return Path(path) if path else None
    except Exception as exc:
        _show_error_message("Dialog error", f"入力ファイル選択ダイアログを表示できませんでした。\n{exc}")
        return None


def ask_save_xlsx(default_name: str) -> Optional[Path]:
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        path = filedialog.asksaveasfilename(
            title="結果Excelの保存先を指定してください",
            defaultextension=".xlsx",
            initialfile=default_name,
            filetypes=[("Excel files", "*.xlsx"), ("All files", "*.*")],
        )
        root.destroy()
        return Path(path) if path else None
    except Exception as exc:
        _show_error_message("Dialog error", f"保存先指定ダイアログを表示できませんでした。\n{exc}")
        return None



SPEED_SWEEP_FAIRY_VALUES = [1.32, 1.52, 1.72]
SPEED_SWEEP_SHARED_BONUSES = [0.0, 0.35, 0.70, 1.05]
MANA_SWEEP_MANA_BONUSES = [0.0, 0.80, 1.60, 2.40, 3.20, 4.00, 4.80]


def is_cooldown_unit(unit: UnitConfig) -> bool:
    return unit.ultimate_type in {"クールタイム", "cooldown", "Cooldown", "COOLDOWN"}


def is_mana_unit(unit: UnitConfig) -> bool:
    return unit.ultimate_type in {"マナ", "mana", "Mana", "MANA"}


def speed_sweep_pattern_label(fairy: float, shared_bonus: float) -> str:
    return f"妖精{fairy:g}_共有+{shared_bonus * 100:g}%"


def write_speed_sweep_xlsx(
    sweep_summaries: List[Dict[str, Any]],
    action_rows: List[Dict[str, Any]],
    trial_rows: List[Dict[str, Any]],
    base_input: SimulationInput,
    output_xlsx: Path,
) -> Path:
    output_xlsx.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()

    ws = wb.active
    ws.title = "12パターン概要"
    summary_headers = [
        "パターン", "妖精の弓倍率", "共有速度", "共有攻撃速度倍率", "最終攻撃速度",
        "平均DPS", "中央値DPS", "最小DPS", "最大DPS", "DPS標準偏差",
        "平均総ダメージ", "平均クリティカル回数", "平均究極発動回数", "平均究極周期秒", "平均究極使用回数_秒間",
    ]
    ws.append(summary_headers)
    for row in sweep_summaries:
        ws.append([row.get(h, "") for h in summary_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        # speed and DPS formats
        for idx in [2, 4, 5, 12, 13, 14, 15]:
            if idx <= len(r):
                r[idx-1].number_format = '#,##0.000000'
        for idx in [6, 7, 8, 9, 10, 11]:
            if idx <= len(r):
                r[idx-1].number_format = '#,##0'
    ws.freeze_panes = "A2"
    autosize(ws, 24)

    ws = wb.create_sheet("行動別")
    action_headers = ["パターン", "妖精の弓倍率", "共有速度", "行動ID", "行動名", "種類", "平均回数", "平均ダメージ", "DPS", "DPS割合"]
    ws.append(action_headers)
    for row in action_rows:
        ws.append([row.get(h, "") for h in action_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        r[6].number_format = '#,##0.000'
        r[7].number_format = '#,##0'
        if len(r) >= 10:
            r[8].number_format = '#,##0.000000'
            r[9].number_format = '0.00%'
    ws.freeze_panes = "A2"
    autosize(ws, 32)

    ws = wb.create_sheet("試行結果")
    trial_headers = ["パターン", "妖精の弓倍率", "共有速度", "試行", "総ダメージ", "経過秒数", "DPS", "クリティカル回数", "究極発動回数"]
    ws.append(trial_headers)
    for row in trial_rows:
        ws.append([row.get(h, "") for h in trial_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        r[4].number_format = '#,##0'
        r[5].number_format = '#,##0.000000'
        r[6].number_format = '#,##0'
        r[7].number_format = '#,##0'
        r[8].number_format = '#,##0'
    ws.freeze_panes = "A2"
    autosize(ws, 22)

    ws = wb.create_sheet("設定確認")
    ws.append(["項目", "値"])
    unit = base_input.unit
    ws.append(["測定方式", "クールタイム型速度12パターン測定"])
    ws.append(["ユニットID", unit.unit_id])
    ws.append(["ユニット名", unit.unit_name])
    ws.append(["基礎攻撃力", unit.base_attack])
    ws.append(["基礎攻撃速度", unit.base_speed])
    ws.append(["究極タイプ", unit.ultimate_type])
    ws.append(["究極必要値", unit.ultimate_max_gauge])
    ws.append(["試行秒数", unit.trial_seconds])
    ws.append(["試行回数", unit.trial_count])
    ws.append([])
    ws.append(["速度パターン", "内容"])
    ws.append(["妖精の弓倍率", "1.32 / 1.52 / 1.72"])
    ws.append(["共有速度", "+0% / +35% / +70% / +105%"])
    ws.append(["共有攻撃速度倍率", "共有速度+0%なら1.00倍、+35%なら1.35倍、+70%なら1.70倍、+105%なら2.05倍として扱う"])
    ws.append(["最終攻撃速度", "基礎攻撃速度 × 妖精の弓倍率 × 共有攻撃速度倍率"])
    ws.append(["注意", "この一括測定はクールタイム型ユニット向け。通常測定とは別に、設定Excel本体は書き換えない。"])
    apply_header_style(ws)
    for row in ws.iter_rows():
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    ws.column_dimensions["A"].width = 22
    ws.column_dimensions["B"].width = 80

    wb.save(output_xlsx)
    return output_xlsx


def run_speed_sweep(xlsx_path: Path, unit_id: Optional[str], seed: int, output_xlsx: Path, level: Optional[int] = None) -> Dict[str, Any]:
    base_input = load_simulation_input(xlsx_path, unit_id, level)
    if not is_cooldown_unit(base_input.unit):
        raise ValueError(f"速度12パターン測定はクールタイム型ユニット専用です。対象ユニットの究極タイプ: {base_input.unit.ultimate_type}")

    import copy
    sweep_summaries: List[Dict[str, Any]] = []
    action_rows: List[Dict[str, Any]] = []
    trial_rows: List[Dict[str, Any]] = []

    for fairy in SPEED_SWEEP_FAIRY_VALUES:
        for shared_bonus in SPEED_SWEEP_SHARED_BONUSES:
            sim_input = copy.deepcopy(base_input)
            sim_input.unit.fairy_bow_multiplier = fairy
            sim_input.unit.shared_speed_multiplier = 1.0 + shared_bonus
            simulator = DPSSimulator(sim_input, seed=seed)
            results = simulator.run()
            summary = summarize_results(results, simulator)
            pattern = speed_sweep_pattern_label(fairy, shared_bonus)
            final_speed = sim_input.unit.base_speed * sim_input.unit.fairy_bow_multiplier * sim_input.unit.shared_speed_multiplier

            sweep_summaries.append({
                "パターン": pattern,
                "妖精の弓倍率": fairy,
                "共有速度": f"+{shared_bonus * 100:g}%",
                "共有攻撃速度倍率": 1.0 + shared_bonus,
                "最終攻撃速度": final_speed,
                "平均DPS": summary.get("平均DPS", 0.0),
                "中央値DPS": summary.get("中央値DPS", 0.0),
                "最小DPS": summary.get("最小DPS", 0.0),
                "最大DPS": summary.get("最大DPS", 0.0),
                "DPS標準偏差": summary.get("DPS標準偏差", 0.0),
                "平均総ダメージ": summary.get("平均総ダメージ", 0.0),
                "平均クリティカル回数": summary.get("平均クリティカル回数", 0.0),
                "平均究極発動回数": summary.get("平均究極発動回数", 0.0),
                "平均究極周期秒": summary.get("平均究極周期秒", 0.0),
                "平均究極使用回数_秒間": summary.get("平均究極使用回数_秒間", 0.0),
            })

            action_map = {a.action_id: a for a in sim_input.actions}
            avg_elapsed_seconds = summary.get("平均経過秒数", 0.0) or 0.0
            avg_total_dps = summary.get("平均DPS", 0.0) or 0.0
            for aid, avg_count in summary.get("行動別平均回数", {}).items():
                action = action_map.get(aid)
                avg_damage = summary.get("行動別平均ダメージ", {}).get(aid, 0.0)
                action_dps = (avg_damage / avg_elapsed_seconds) if avg_elapsed_seconds > 0 else 0.0
                dps_ratio = (action_dps / avg_total_dps) if avg_total_dps > 0 else 0.0
                action_rows.append({
                    "パターン": pattern,
                    "妖精の弓倍率": fairy,
                    "共有速度": f"+{shared_bonus * 100:g}%",
                    "行動ID": aid,
                    "行動名": action.action_name if action else aid,
                    "種類": japanese_action_kind(action.action_kind) if action else "",
                    "平均回数": avg_count,
                    "平均ダメージ": avg_damage,
                    "DPS": action_dps,
                    "DPS割合": dps_ratio,
                })

            for r in results:
                trial_rows.append({
                    "パターン": pattern,
                    "妖精の弓倍率": fairy,
                    "共有速度": f"+{shared_bonus * 100:g}%",
                    "試行": r.trial_index,
                    "総ダメージ": r.total_damage,
                    "経過秒数": r.elapsed_seconds,
                    "DPS": r.dps,
                    "クリティカル回数": r.critical_count,
                    "究極発動回数": r.ultimate_cast_count,
                })

            print(f"{pattern}: 平均DPS={summary.get('平均DPS', 0.0):.6f}, 平均究極回数={summary.get('平均究極発動回数', 0.0):.3f}")

    write_speed_sweep_xlsx(sweep_summaries, action_rows, trial_rows, base_input, output_xlsx)
    print(f"\n速度12パターン測定 出力: {output_xlsx}")
    return {"速度12パターン概要": sweep_summaries}



def mana_sweep_pattern_label(fairy: float, shared_bonus: float, mana_bonus: float) -> str:
    return f"妖精{fairy:g}_共有+{shared_bonus * 100:g}%_マナ+{mana_bonus * 100:g}%"


def write_mana_sweep_xlsx(
    sweep_summaries: List[Dict[str, Any]],
    action_rows: List[Dict[str, Any]],
    trial_rows: List[Dict[str, Any]],
    base_input: SimulationInput,
    output_xlsx: Path,
) -> Path:
    output_xlsx.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()

    ws = wb.active
    ws.title = "84パターン概要"
    summary_headers = [
        "パターン", "妖精の弓倍率", "共有速度", "共有攻撃速度倍率", "マナ回復速度", "マナ自動回復量_秒間", "最終攻撃速度",
        "平均DPS", "中央値DPS", "最小DPS", "最大DPS", "DPS標準偏差",
        "平均総ダメージ", "平均クリティカル回数", "平均究極発動回数", "平均究極周期秒", "平均究極使用回数_秒間",
    ]
    ws.append(summary_headers)
    for row in sweep_summaries:
        ws.append([row.get(h, "") for h in summary_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        for idx in [2, 4, 6, 7, 14, 15, 16, 17]:
            if idx <= len(r):
                r[idx-1].number_format = '#,##0.000000'
        for idx in [8, 9, 10, 11, 12, 13]:
            if idx <= len(r):
                r[idx-1].number_format = '#,##0'
    ws.freeze_panes = "A2"
    autosize(ws, 24)

    ws = wb.create_sheet("84パターン比較")
    compare_headers = ["順位", "パターン", "妖精の弓倍率", "共有速度", "マナ回復速度", "マナ自動回復量_秒間", "平均DPS", "平均究極発動回数", "平均究極周期秒"]
    ws.append(compare_headers)
    for rank, row in enumerate(sorted(sweep_summaries, key=lambda x: x.get("平均DPS", 0.0), reverse=True), start=1):
        ws.append([rank, row.get("パターン"), row.get("妖精の弓倍率"), row.get("共有速度"), row.get("マナ回復速度"), row.get("マナ自動回復量_秒間"), row.get("平均DPS"), row.get("平均究極発動回数"), row.get("平均究極周期秒")])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        r[0].number_format = '#,##0'
        r[5].number_format = '#,##0.000000'
        r[6].number_format = '#,##0'
        r[7].number_format = '#,##0.000'
        r[8].number_format = '#,##0.000000'
    ws.freeze_panes = "A2"
    autosize(ws, 28)

    ws = wb.create_sheet("行動別")
    action_headers = ["パターン", "妖精の弓倍率", "共有速度", "マナ回復速度", "行動ID", "行動名", "種類", "平均回数", "平均ダメージ", "DPS", "DPS割合"]
    ws.append(action_headers)
    for row in action_rows:
        ws.append([row.get(h, "") for h in action_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        r[7].number_format = '#,##0.000'
        r[8].number_format = '#,##0'
        r[9].number_format = '#,##0.000000'
        r[10].number_format = '0.00%'
    ws.freeze_panes = "A2"
    autosize(ws, 32)

    ws = wb.create_sheet("試行結果")
    trial_headers = ["パターン", "妖精の弓倍率", "共有速度", "マナ回復速度", "試行", "総ダメージ", "経過秒数", "DPS", "クリティカル回数", "究極発動回数"]
    ws.append(trial_headers)
    for row in trial_rows:
        ws.append([row.get(h, "") for h in trial_headers])
    apply_header_style(ws)
    for r in ws.iter_rows(min_row=2):
        r[5].number_format = '#,##0'
        r[6].number_format = '#,##0.000000'
        r[7].number_format = '#,##0'
        r[8].number_format = '#,##0'
        r[9].number_format = '#,##0'
    ws.freeze_panes = "A2"
    autosize(ws, 22)

    ws = wb.create_sheet("設定確認")
    ws.append(["項目", "値"])
    unit = base_input.unit
    ws.append(["測定方式", "マナ型速度84パターン測定"])
    ws.append(["ユニットID", unit.unit_id])
    ws.append(["ユニット名", unit.unit_name])
    ws.append(["基礎攻撃力", unit.base_attack])
    ws.append(["基礎攻撃速度", unit.base_speed])
    ws.append(["究極タイプ", unit.ultimate_type])
    ws.append(["究極必要値", unit.ultimate_max_gauge])
    ws.append(["究極使用", "ON" if ultimate_enabled(base_input.special_settings) else "OFF"])
    ws.append(["試行秒数", unit.trial_seconds])
    ws.append(["試行回数", unit.trial_count])
    ws.append([])
    ws.append(["速度パターン", "内容"])
    ws.append(["妖精の弓倍率", "1.32 / 1.52 / 1.72"])
    ws.append(["共有速度", "+0% / +35% / +70% / +105%"])
    ws.append(["マナ回復速度", "+0% / +80% / +160% / +240% / +320% / +400% / +480%"])
    ws.append(["マナ自動回復量_秒間", "1 + マナ回復速度。例：+80%なら1.8マナ/秒、+480%なら5.8マナ/秒"])
    ws.append(["最終攻撃速度", "基礎攻撃速度 × 妖精の弓倍率 × 共有攻撃速度倍率"])
    ws.append(["注意", "この一括測定はマナ型ユニット向け。通常測定とは別に、設定Excel本体は書き換えない。基本攻撃終了時のマナ+1は従来通り加算する。"])
    apply_header_style(ws)
    for row in ws.iter_rows():
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 90

    wb.save(output_xlsx)
    return output_xlsx


def run_mana_sweep(xlsx_path: Path, unit_id: Optional[str], seed: int, output_xlsx: Path, level: Optional[int] = None) -> Dict[str, Any]:
    base_input = load_simulation_input(xlsx_path, unit_id, level)
    if not is_mana_unit(base_input.unit):
        raise ValueError(f"マナ速度84パターン測定はマナ型ユニット専用です。対象ユニットの究極タイプ: {base_input.unit.ultimate_type}")
    if not ultimate_enabled(base_input.special_settings):
        raise ValueError("特殊設定の『究極使用』がOFFです。マナ速度84パターン測定では究極使用をONにしてください。")

    import copy
    sweep_summaries: List[Dict[str, Any]] = []
    action_rows: List[Dict[str, Any]] = []
    trial_rows: List[Dict[str, Any]] = []

    for fairy in SPEED_SWEEP_FAIRY_VALUES:
        for shared_bonus in SPEED_SWEEP_SHARED_BONUSES:
            for mana_bonus in MANA_SWEEP_MANA_BONUSES:
                sim_input = copy.deepcopy(base_input)
                sim_input.unit.fairy_bow_multiplier = fairy
                sim_input.unit.shared_speed_multiplier = 1.0 + shared_bonus
                sim_input.special_settings["マナ回復速度"] = mana_bonus
                simulator = DPSSimulator(sim_input, seed=seed)
                results = simulator.run()
                summary = summarize_results(results, simulator)
                pattern = mana_sweep_pattern_label(fairy, shared_bonus, mana_bonus)
                final_speed = sim_input.unit.base_speed * sim_input.unit.fairy_bow_multiplier * sim_input.unit.shared_speed_multiplier
                mana_rate = mana_auto_gain_per_second(sim_input.special_settings)

                sweep_summaries.append({
                    "パターン": pattern,
                    "妖精の弓倍率": fairy,
                    "共有速度": f"+{shared_bonus * 100:g}%",
                    "共有攻撃速度倍率": 1.0 + shared_bonus,
                    "マナ回復速度": f"+{mana_bonus * 100:g}%",
                    "マナ自動回復量_秒間": mana_rate,
                    "最終攻撃速度": final_speed,
                    "平均DPS": summary.get("平均DPS", 0.0),
                    "中央値DPS": summary.get("中央値DPS", 0.0),
                    "最小DPS": summary.get("最小DPS", 0.0),
                    "最大DPS": summary.get("最大DPS", 0.0),
                    "DPS標準偏差": summary.get("DPS標準偏差", 0.0),
                    "平均総ダメージ": summary.get("平均総ダメージ", 0.0),
                    "平均クリティカル回数": summary.get("平均クリティカル回数", 0.0),
                    "平均究極発動回数": summary.get("平均究極発動回数", 0.0),
                    "平均究極周期秒": summary.get("平均究極周期秒", 0.0),
                    "平均究極使用回数_秒間": summary.get("平均究極使用回数_秒間", 0.0),
                })

                action_map = {a.action_id: a for a in sim_input.actions}
                avg_elapsed_seconds = summary.get("平均経過秒数", 0.0) or 0.0
                avg_total_dps = summary.get("平均DPS", 0.0) or 0.0
                for aid, avg_count in summary.get("行動別平均回数", {}).items():
                    action = action_map.get(aid)
                    avg_damage = summary.get("行動別平均ダメージ", {}).get(aid, 0.0)
                    action_dps = (avg_damage / avg_elapsed_seconds) if avg_elapsed_seconds > 0 else 0.0
                    dps_ratio = (action_dps / avg_total_dps) if avg_total_dps > 0 else 0.0
                    action_rows.append({
                        "パターン": pattern,
                        "妖精の弓倍率": fairy,
                        "共有速度": f"+{shared_bonus * 100:g}%",
                        "マナ回復速度": f"+{mana_bonus * 100:g}%",
                        "行動ID": aid,
                        "行動名": action.action_name if action else aid,
                        "種類": japanese_action_kind(action.action_kind) if action else "",
                        "平均回数": avg_count,
                        "平均ダメージ": avg_damage,
                        "DPS": action_dps,
                        "DPS割合": dps_ratio,
                    })

                for r in results:
                    trial_rows.append({
                        "パターン": pattern,
                        "妖精の弓倍率": fairy,
                        "共有速度": f"+{shared_bonus * 100:g}%",
                        "マナ回復速度": f"+{mana_bonus * 100:g}%",
                        "試行": r.trial_index,
                        "総ダメージ": r.total_damage,
                        "経過秒数": r.elapsed_seconds,
                        "DPS": r.dps,
                        "クリティカル回数": r.critical_count,
                        "究極発動回数": r.ultimate_cast_count,
                    })

                print(f"{pattern}: 平均DPS={summary.get('平均DPS', 0.0):.6f}, 平均究極回数={summary.get('平均究極発動回数', 0.0):.3f}")

    write_mana_sweep_xlsx(sweep_summaries, action_rows, trial_rows, base_input, output_xlsx)
    print(f"\nマナ速度84パターン測定 出力: {output_xlsx}")
    return {"マナ速度84パターン概要": sweep_summaries}

def run_simulation(xlsx_path: Path, unit_id: Optional[str], seed: int, output_xlsx: Path, level: Optional[int] = None) -> Dict[str, Any]:
    sim_input = load_simulation_input(xlsx_path, unit_id, level)
    simulator = DPSSimulator(sim_input, seed=seed)
    results = simulator.run()
    summary = summarize_results(results, simulator)
    write_result_xlsx(results, summary, simulator, output_xlsx)
    print_summary(summary, simulator)
    print(f"\n出力: {output_xlsx}")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="ラッキー傭兵団 DPS シミュレーター 日本語版")
    parser.add_argument("xlsx", nargs="?", type=Path, help="入力Excelファイル。未指定ならダイアログで選択")
    parser.add_argument("--unit-id", default=None, help="対象ユニットID。未指定ならユニットシートの先頭行")
    parser.add_argument("--level", type=int, choices=(6, 12), default=None, help="統合ブックの測定レベル（Lv6/Lv12）")
    parser.add_argument("--seed", type=int, default=12345, help="乱数シード")
    parser.add_argument("--output-xlsx", type=Path, default=None, help="結果Excel出力先。未指定なら保存ダイアログ")
    parser.add_argument("--speed-sweep", action="store_true", help="クールタイム型向け。妖精の弓倍率×共有速度の12パターンを一括測定する")
    parser.add_argument("--mana-sweep", action="store_true", help="マナ型向け。妖精の弓倍率×共有速度×マナ回復速度の84パターンを一括測定する")
    parser.add_argument("--no-dialog", action="store_true", help="ファイル選択/保存ダイアログを使わない")
    args = parser.parse_args()

    xlsx_path = args.xlsx
    if xlsx_path is None and not args.no_dialog:
        xlsx_path = ask_open_xlsx()
    if xlsx_path is None:
        raise SystemExit("入力Excelファイルが指定されていません。")

    output_xlsx = args.output_xlsx
    if output_xlsx is None:
        default_name = "DPS結果.xlsx"
        try:
            tmp = load_simulation_input(xlsx_path, args.unit_id, args.level)
            if args.mana_sweep:
                default_name = f"{tmp.unit.unit_name}_マナ速度84パターン結果.xlsx"
            elif args.speed_sweep:
                default_name = f"{tmp.unit.unit_name}_速度12パターン結果.xlsx"
            else:
                default_name = f"{tmp.unit.unit_name}_DPS結果.xlsx"
        except Exception:
            pass
        if args.no_dialog:
            output_xlsx = Path(default_name)
        else:
            output_xlsx = ask_save_xlsx(default_name)
            if output_xlsx is None:
                raise SystemExit("保存がキャンセルされました。")

    if args.mana_sweep:
        run_mana_sweep(xlsx_path, args.unit_id, args.seed, output_xlsx, args.level)
    elif args.speed_sweep:
        run_speed_sweep(xlsx_path, args.unit_id, args.seed, output_xlsx, args.level)
    else:
        run_simulation(xlsx_path, args.unit_id, args.seed, output_xlsx, args.level)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:
        message = f"エラーが発生しました。\n\n{type(exc).__name__}: {exc}"
        print(message)
        _show_error_message("ラッキー傭兵団 DPS シミュレーター", message)
        raise

