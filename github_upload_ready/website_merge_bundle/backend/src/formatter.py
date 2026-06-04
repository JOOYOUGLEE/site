from __future__ import annotations

import json
import math
from typing import Any


POLICY_TYPE_LABELS = {
    "청년안심주택형 유력": "청년안심주택형 유리",
    "조건부 역세권 개발형": "조건부 개발 가능",
    "조건부 개발 가능": "조건부 개발 가능",
    "리모델링형 청년주거": "리모델링 가능",
    "리모델링 가능": "리모델링 가능",
    "건물 리모델링형": "리모델링 가능",
    "필지결합형": "필지결합형",
    "기타 후보지": "기타 후보지",
    "추가 검토 가능 후보": "기타 후보지",
}

POLICY_TYPE_COLORS = {
    "청년안심주택형 유리": "#5B6CFF",
    "조건부 개발 가능": "#2A9D8F",
    "리모델링 가능": "#F4A261",
    "필지결합형": "#E76FAD",
    "기타 후보지": "#8A94A6",
}


def _text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text.lower() == "nan" else text


def _number(value: Any, digits: int = 1) -> str:
    try:
        f = float(value)
        if math.isnan(f) or math.isinf(f):
            return "-"
        return f"{f:.{digits}f}"
    except Exception:
        return "-"


def _id_text(value: Any) -> str:
    text = _text(value)
    if not text:
        return ""
    try:
        number = float(text)
        if math.isfinite(number) and number.is_integer():
            return str(int(number))
    except Exception:
        pass
    return text


def _float_or_none(value: Any) -> float | None:
    try:
        f = float(value)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    except Exception:
        return None


MANUAL_LAND_USE_REVIEWS: dict[str, dict[str, Any]] = {
    "259": {
        "officialPrice": "7,175,000원/㎡ (2026/01)",
        "zoning": "제2종일반주거지역(7층 이하)",
        "keyChecks": ["토지거래허가구역", "대공방어협조구역", "과밀억제권역", "가축사육제한구역"],
        "riskLevel": "보통",
        "judgment": "383.5㎡ 규모와 지목 대 조건을 고려하면 단독 필지 검토가 가능하나, 7층 이하 제한과 토지거래허가구역에 따른 취득 절차 확인이 필요합니다.",
    },
    "596": {
        "officialPrice": "2,800,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(12층 이하)",
        "keyChecks": ["정비구역", "상대보호구역", "중점경관관리구역", "토지거래허가구역", "대공방어협조구역"],
        "riskLevel": "높음",
        "judgment": "611.6㎡로 규모는 좋지만 주택정비형 재개발구역에 포함되어 개별 매입·신축보다 정비사업 절차와의 정합성 확인이 우선입니다.",
    },
    "238": {
        "officialPrice": "7,959,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제3종일반주거지역, 도로(접합)",
        "keyChecks": ["건축선 3m 후퇴", "교육환경보호구역", "상대보호구역", "토지거래허가구역", "대공방어협조구역"],
        "riskLevel": "보통",
        "judgment": "제3종일반주거지역과 도로 접합은 장점이나, 125.6㎡의 작은 면적과 건축선 후퇴 조건 때문에 유효 대지면적 확인이 필요합니다.",
    },
    "509": {
        "officialPrice": "4,855,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(7층 이하), 중로1류 저촉",
        "keyChecks": ["정비구역(재건축사업)", "중로1류 저촉", "상대보호구역", "중점경관관리구역", "토지거래허가구역"],
        "riskLevel": "높음",
        "judgment": "99㎡의 소규모 필지이며 도로 저촉과 정비구역 이슈가 있어 단독 신축보다 사업구역·도로계획 확인이 우선입니다.",
    },
    "346": {
        "officialPrice": "6,821,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(7층 이하), 도로(접합)",
        "keyChecks": ["중점경관관리구역", "토지거래허가구역", "대공방어협조구역", "과밀억제권역"],
        "riskLevel": "보통",
        "judgment": "도로 접합은 확인되지만 86㎡로 매우 소규모라 단독 신축보다는 필지 결합 또는 기존 건축물 매입 관점의 검토가 적합합니다.",
    },
    "118": {
        "officialPrice": "4,115,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(7층 이하), 도로(접합)",
        "keyChecks": ["교육환경보호구역", "건축선", "토지거래허가구역", "대공방어협조구역", "과밀억제권역"],
        "riskLevel": "높음",
        "judgment": "60㎡로 단독 개발 여력이 낮아 후보지로 유지하더라도 인접 필지 결합 또는 매입임대 방식의 보조 검토가 필요합니다.",
    },
    "119": {
        "officialPrice": "3,274,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(7층 이하), 지구단위계획구역",
        "keyChecks": ["지구단위계획구역", "교육환경보호구역", "토지거래허가구역", "대공방어협조구역"],
        "riskLevel": "보통",
        "judgment": "89㎡로 매우 소규모이며 지구단위계획구역에 포함되어 세부 지침 확인 후 필지 결합 가능성을 함께 검토해야 합니다.",
    },
    "114": {
        "officialPrice": "2,182,000원/㎡ (2026/01)",
        "zoning": "도시지역, 자연녹지지역, 제2종일반주거지역",
        "keyChecks": ["개발제한구역", "정비구역", "자연녹지지역", "토지거래허가구역", "대공방어협조구역"],
        "riskLevel": "높음",
        "judgment": "90㎡ 규모에 개발제한구역·정비구역·자연녹지지역 이슈가 겹쳐 일반적인 청년주택 신축 후보로는 규제 확인 부담이 큽니다.",
    },
    "12": {
        "officialPrice": "2,928,000원/㎡ (2026/01)",
        "zoning": "도시지역, 제2종일반주거지역(7층 이하)",
        "keyChecks": ["상대보호구역", "조망가로특화경관지구", "토지거래허가구역", "대공방어협조구역"],
        "riskLevel": "보통",
        "judgment": "92㎡로 단독 개발에는 작지만 7층 이하 주거지역으로, 경관·교육환경 이슈를 확인하면서 소규모 매입 또는 결합형 검토가 가능합니다.",
    },
    "256": {
        "officialPrice": "6,445,000원/㎡ (2026/01)",
        "zoning": "제2종일반주거지역(7층 이하)",
        "keyChecks": ["중점경관관리구역", "소로3류 인접", "토지거래허가구역", "대공방어협조구역", "과밀억제권역"],
        "riskLevel": "보통",
        "judgment": "63㎡로 단독 신축 후보로는 약하며, 망원동 입지 장점은 있으나 필지 결합 또는 기존 건축물 매입 중심으로 보는 것이 적합합니다.",
    },
}


def _land_use_review(item: dict[str, Any]) -> dict[str, Any]:
    candidate_id = _id_text(
        item.get("candidate_id")
        or item.get("candidate_no")
        or item.get("후보지번호")
        or item.get("app_row_id")
        or item.get("_app_row_id")
    )
    address = _text(item.get("address") or item.get("주소"))
    land_category = _text(item.get("land_category") or item.get("지목")) or "-"
    area = f"{_number(item.get('area_sqm') or item.get('면적㎡') or item.get('면적'))}㎡"
    zoning = compact_zone_text(
        item.get("zone_main") or item.get("용도지역") or item.get("youth_zone"),
        item.get("zone_sub") or item.get("용도지역세부") or item.get("extra_zone"),
    ) or "-"
    area_review = _text(item.get("area_review") or item.get("면적검토등급")) or "-"
    area_note = _text(item.get("area_note") or item.get("면적검토메모"))

    manual = MANUAL_LAND_USE_REVIEWS.get(candidate_id)
    if manual:
        manual_land_category = land_category if land_category != "-" else manual.get("landCategory", "대")
        return {
            "status": "precision",
            "source": "토지이음 수동 확인",
            "address": address,
            "landCategory": manual_land_category,
            "area": area,
            "officialPrice": manual["officialPrice"],
            "zoning": manual["zoning"],
            "areaReview": area_review,
            "keyChecks": manual["keyChecks"],
            "riskLevel": manual["riskLevel"],
            "judgment": manual["judgment"],
            "note": area_note,
        }

    return {
        "status": "basic",
        "source": "후보 데이터 기반 예비검토",
        "address": address,
        "landCategory": land_category,
        "area": area,
        "officialPrice": "-",
        "zoning": zoning,
        "areaReview": area_review,
        "keyChecks": ["토지이음 세부 확인 필요", "용도지역·행위제한 확인 필요"],
        "riskLevel": "확인 필요",
        "judgment": "현재 후보 데이터의 면적·지목·용도지역을 기준으로 한 예비검토입니다. 사업화 전 토지이음에서 세부 규제와 행위제한을 확인해야 합니다.",
        "note": area_note,
    }


def compact_zone_text(zone_main: str = "", zone_sub: str = "") -> str:
    tokens: list[str] = []
    for raw in [zone_main, zone_sub]:
        normalized = _text(raw).replace("/", ",")
        for token in normalized.split(","):
            cleaned = _text(token)
            if cleaned and cleaned not in tokens:
                tokens.append(cleaned)

    general_residential = {"제1종일반주거지역", "제2종일반주거지역", "제3종일반주거지역"}
    if general_residential.issubset(set(tokens)):
        tokens = [token for token in tokens if token not in general_residential]
        tokens.insert(0, "제1/2/3종 일반주거지역")

    if len(tokens) > 3:
        return " · ".join(tokens[:3]) + f" 외 {len(tokens) - 3}"
    return " · ".join(tokens)


def special_zone_label(item: dict[str, Any]) -> str:
    special = (
        _text(item.get("special_zone"))
        or _text(item.get("special_zone_raw"))
        or _text(item.get("special_zone_summary"))
    )
    if not special:
        return "해당사항 없음"
    if "일반미관지구" in special:
        return "미관지구 포함"
    if "공항" in special or "중요시설물보호지구" in special:
        return "공항 보호구역 검토 필요"
    if "UQ" in special:
        return "도시계획 관련 관리구역 확인 필요"
    return "도시계획상 추가 검토사항 존재"


def candidate_policy_type(item: dict[str, Any]) -> str:
    raw = (
        _text(item.get("정책유형분류"))
        or _text(item.get("정책유형"))
        or _text(item.get("policy_group"))
        or _text(item.get("refilter_policy_type_stage1"))
        or "기타 후보지"
    )
    return POLICY_TYPE_LABELS.get(raw, raw)


def station_label(item: dict[str, Any]) -> str:
    station = (
        _text(item.get("nearest_station_point"))
        or _text(item.get("가장가까운역"))
        or _text(item.get("근접역명"))
    )
    fit = _text(item.get("입지판정")) or _text(item.get("역세권예비구간"))
    distance = item.get("nearest_station_point_distance_m") or item.get("station_distance")

    if "250m" in fit or "250m 이내" in fit:
        return f"{station} 도보권(250m)" if station else "도보권(250m)"
    if "350m" in fit:
        return f"{station} 확장 검토권(350m)" if station else "확장 검토권(350m)"

    try:
        return f"{station} {int(float(distance))}m"
    except Exception:
        return station or fit or "-"


def location_tag(item: dict[str, Any]) -> str:
    fit = _text(item.get("입지판정")) or _text(item.get("역세권예비구간"))
    if "250m" in fit:
        return "역세권 예비판정"
    if "350m" in fit:
        return "확장 검토권"
    return "생활권 기반 검토"


def policy_need_label(item: dict[str, Any]) -> str:
    return _text(item.get("청년주거수요") or item.get("youth_supply_label")) or "청년수요 확인 필요"


def worker_need_label(item: dict[str, Any]) -> str:
    return _text(item.get("직주근접등급") or item.get("worker_access_tier")) or "직장 인근 주거 수요 확인 필요"


def compact_risk_label(item: dict[str, Any]) -> str:
    note = _text(item.get("review_note") or item.get("추가검토메모") or item.get("judgment_note"))
    special = special_zone_label(item)
    if special != "해당사항 없음":
        return "특별지구 검토"
    if any(token in note for token in ["추가 검토", "확인 필요", "소규모", "필지결합"]):
        return "추가 확인 필요"
    return "일반 검토"


def candidate_tags(item: dict[str, Any]) -> list[str]:
    tags = [location_tag(item), policy_need_label(item)]
    special = special_zone_label(item)
    if special != "해당사항 없음":
        tags.append("특별지구 검토")
    return tags[:3]


def summary_text(item: dict[str, Any]) -> str:
    policy = candidate_policy_type(item)
    if policy == "청년안심주택형 유리":
        return "청년 수요와 역세권 접근성이 양호한 예비 검토 후보입니다."
    if policy == "조건부 개발 가능":
        return "기본 입지 조건은 갖추고 있으나 도시계획상 추가 검토가 필요한 후보입니다."
    if policy == "리모델링 가능":
        return "기존 건축물 활용 관점에서 예비 검토가 가능한 후보입니다."
    if policy == "필지결합형":
        return "인접 필지와의 결합 가능성을 함께 검토할 수 있는 후보입니다."
    return "정책 목적과 입지 조건을 함께 보며 추가 검토가 필요한 후보입니다."


def _build_policy_fit(item: dict[str, Any]) -> str:
    station = station_label(item)
    policy_need = policy_need_label(item)
    worker_need = worker_need_label(item)
    parts = []
    if station and station != "-":
        parts.append(f"{station} 기준 접근성을 확인했습니다.")
    if policy_need:
        parts.append(f"{policy_need} 생활권으로 정책 검토 필요성이 있습니다.")
    if worker_need and worker_need != "직장 인근 주거 수요 확인 필요":
        parts.append(f"{worker_need} 생활권으로 직장 인근 주거 수요 관점도 참고할 수 있습니다.")
    return " ".join(parts) or "정책 수요와 입지 조건을 함께 검토할 필요가 있습니다."


def _build_feasibility(item: dict[str, Any]) -> str:
    zone_interpret = _text(item.get("용도지역해석") or item.get("zone_interpret"))
    area_review = _text(item.get("면적검토등급") or item.get("area_review"))
    parts = []
    if zone_interpret:
        parts.append(zone_interpret)
    if area_review:
        parts.append(f"면적 기준은 {area_review} 수준입니다.")
    return " ".join(parts) or "용도지역과 면적 기준을 함께 검토할 필요가 있습니다."


def _build_overall(item: dict[str, Any]) -> str:
    ai_reason = _text(item.get("AI추천사유") or item.get("ai_reason") or item.get("추가검토메모"))
    if ai_reason:
        return ai_reason
    return summary_text(item)


def format_candidate_card(item: dict[str, Any], rank: int) -> dict[str, Any]:
    policy_type = candidate_policy_type(item)
    zone = compact_zone_text(
        item.get("zone_main") or item.get("용도지역") or item.get("youth_zone"),
        item.get("zone_sub") or item.get("용도지역세부") or item.get("extra_zone"),
    )
    return {
        "id": _text(item.get("app_row_id") or item.get("_app_row_id")),
        "rank": rank,
        "managementId": _text(item.get("candidate_no") or item.get("candidate_id") or item.get("후보지번호")),
        "address": _text(item.get("address") or item.get("주소")),
        "station": station_label(item),
        "policyType": policy_type,
        "projectType": _text(item.get("사업유형") or item.get("project_type") or item.get("refilter_project_type")),
        "area": f"{_number(item.get('area_sqm') or item.get('면적㎡') or item.get('면적'))}㎡",
        "zone": zone or "-",
        "policyNeed": policy_need_label(item),
        "workerNeed": worker_need_label(item),
        "risk": compact_risk_label(item),
        "summary": summary_text(item),
        "tags": candidate_tags(item),
        "color": POLICY_TYPE_COLORS.get(policy_type, POLICY_TYPE_COLORS["기타 후보지"]),
    }


def format_candidate_detail(item: dict[str, Any], llm_review: dict[str, Any] | None = None) -> dict[str, Any]:
    policy_type = candidate_policy_type(item)
    zone = compact_zone_text(
        item.get("zone_main") or item.get("용도지역") or item.get("youth_zone"),
        item.get("zone_sub") or item.get("용도지역세부") or item.get("extra_zone"),
    )
    special_review = special_zone_label(item)
    review_note = (
        _text(item.get("추가검토메모") or item.get("review_note") or item.get("judgment_note"))
        or "현재 단계에서는 추가 확인이 필요합니다."
    )
    risks = llm_review.get("risks") if llm_review else [review_note]
    return {
        "id": _text(item.get("app_row_id") or item.get("_app_row_id")),
        "managementId": _text(item.get("candidate_no") or item.get("candidate_id") or item.get("후보지번호")),
        "address": _text(item.get("address") or item.get("주소")),
        "policyType": policy_type,
        "station": station_label(item),
        "policyNeed": policy_need_label(item),
        "workerNeed": worker_need_label(item),
        "area": f"{_number(item.get('area_sqm') or item.get('면적㎡') or item.get('면적'))}㎡",
        "zone": zone or "-",
        "policyFit": llm_review.get("policyFit") if llm_review else _build_policy_fit(item),
        "feasibility": llm_review.get("feasibility") if llm_review else _build_feasibility(item),
        "landUseReview": _land_use_review(item),
        "specialZoneReview": special_review if special_review != "해당사항 없음" else "현재 단계에서는 특별지구 추가사항이 확인되지 않았습니다.",
        "riskItems": risks,
        "overall": llm_review.get("overall") if llm_review else _build_overall(item),
    }


def build_map_feature(item: dict[str, Any], rank: int, *, prefer_polygon: bool = True) -> dict[str, Any]:
    policy_type = candidate_policy_type(item)
    lat = item.get("lat") or item.get("위도")
    lon = item.get("lon") or item.get("경도")
    properties = {
        "id": _text(item.get("app_row_id") or item.get("_app_row_id")),
        "rank": rank,
        "candidateNo": _text(item.get("candidate_no") or item.get("candidate_id") or item.get("후보지번호")),
        "policyType": policy_type,
        "address": _text(item.get("address") or item.get("주소")),
        "station": station_label(item),
        "area": f"{_number(item.get('area_sqm') or item.get('면적㎡') or item.get('면적'))}㎡",
        "zone": compact_zone_text(
            item.get("zone_main") or item.get("용도지역") or item.get("youth_zone"),
            item.get("zone_sub") or item.get("용도지역세부") or item.get("extra_zone"),
        )
        or "-",
        "policyNeed": policy_need_label(item),
        "workerNeed": worker_need_label(item),
        "risk": compact_risk_label(item),
        "summary": summary_text(item),
        "color": POLICY_TYPE_COLORS.get(policy_type, POLICY_TYPE_COLORS["기타 후보지"]),
        "lat": _float_or_none(lat),
        "lon": _float_or_none(lon),
    }

    polygon = item.get("parcel_polygon_geojson")
    if prefer_polygon and polygon:
        try:
            geometry = json.loads(polygon)
            return {"type": "polygon", "geometry": geometry, "properties": properties}
        except Exception:
            pass

    flat = _float_or_none(lat)
    flon = _float_or_none(lon)

    try:
        if flon is not None and flat is not None:
            return {
                "type": "marker",
                "geometry": {"type": "Point", "coordinates": [flon, flat]},
                "properties": properties,
            }
        else:
            raise ValueError("Invalid coordinates")
    except Exception:
        return {
            "type": "marker",
            "geometry": {"type": "Point", "coordinates": [126.9780, 37.5665]},
            "properties": properties,
        }
