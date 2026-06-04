const POLICY_COLORS = {
  "청년안심주택형 유리": "#5B6CFF",
  "조건부 개발 가능": "#2A9D8F",
  "리모델링 가능": "#F4A261",
  "필지결합형": "#E76FAD",
  "기타 후보지": "#8A94A6",
};

const FILTER_DEFAULTS = Object.freeze({
  districts: [],
  candidate_scope: "both",
  station_scope: "include_conditional",
  min_area_sqm: null,
  merge_preference: "include",
  policy_need_filter: "keep",
  worker_market_filter: "keep",
});

const state = {
  options: null,
  overview: null,
  actualSupply: null,
  response: null,
  selectedId: null,
  lastQuery: "",
  map: null,
  mapMode: null,
  mapLayerGroup: null,
  mapFeatureIndex: new Map(),
  mapObjects: [],
  actualSupplyVisible: false,
  comparisonMode: false,
  kakaoLoaderPromise: null,
  mapFallbackReason: "",
};

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

function $(id) {
  return document.getElementById(id);
}

function normalizeId(value) {
  return value == null ? "" : String(value);
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDistanceMeters(value) {
  const meters = Number(value);
  if (!Number.isFinite(meters)) return "확인 불가";
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.round(meters)}m`;
}

function actualSupplyFeatures() {
  return state.actualSupply?.features || [];
}

function shouldShowActualSupplyLayer() {
  return state.actualSupplyVisible || state.comparisonMode;
}

function syncActualSupplyControls() {
  const checkbox = $("actualSupplyToggle");
  const modeButton = $("comparisonModeButton");
  const supplyLegendRow = $("actualSupplyLegendRow");
  if (checkbox) {
    checkbox.checked = shouldShowActualSupplyLayer();
  }
  if (modeButton) {
    modeButton.classList.toggle("is-active", state.comparisonMode);
    modeButton.setAttribute("aria-pressed", String(state.comparisonMode));
  }
  if (supplyLegendRow) {
    supplyLegendRow.classList.toggle("hidden", !state.comparisonMode);
  }
}

function parseDistrictFromText(value = "") {
  const match = String(value).match(/[가-힣]+구/);
  return match ? match[0] : "";
}

function distanceMeters(a, b) {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const toRad = (deg) => deg * Math.PI / 180;
  const radius = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

function actualSupplyEntriesForMap(selectedFeature = null) {
  if (!shouldShowActualSupplyLayer()) return [];

  const features = actualSupplyFeatures();
  if (!state.comparisonMode) {
    return features.map((feature) => ({ feature, mode: "all" }));
  }

  if (!selectedFeature) return [];

  const selectedPosition = getFeaturePosition(selectedFeature);
  const selectedDistrict = parseDistrictFromText(selectedFeature?.properties?.address || "");
  const withDistance = features
    .map((feature) => ({
      feature,
      distance: distanceMeters(selectedPosition, getSupplyFeaturePosition(feature)),
      district: feature?.properties?.district || parseDistrictFromText(feature?.properties?.address || ""),
    }))
    .filter((entry) => Number.isFinite(entry.distance));

  const nearby = withDistance
    .filter((entry) => entry.distance <= 500)
    .sort((a, b) => a.distance - b.distance)
    .map((entry) => ({ feature: entry.feature, mode: "nearby" }));

  if (nearby.length) return nearby;

  return withDistance
    .filter((entry) => selectedDistrict && entry.district === selectedDistrict)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 30)
    .map((entry) => ({ feature: entry.feature, mode: "district-fallback" }));
}

function currentFilters() {
  const districtSelect = $("districtSelect");
  const selectedDistricts = Array.from(districtSelect.selectedOptions).map((option) => option.value);
  return {
    districts: selectedDistricts,
    candidate_scope: $("candidateScope").value,
    station_scope: $("stationScope").value,
    min_area_sqm: $("minArea").value ? Number($("minArea").value) : null,
    merge_preference: $("mergePreference").value,
    policy_need_filter: $("policyNeedFilter").value,
    worker_market_filter: $("workerMarketFilter").value,
  };
}

function normalizeFiltersForCompare(filters = {}) {
  return {
    districts: [...(filters.districts || [])].sort(),
    candidate_scope: filters.candidate_scope || FILTER_DEFAULTS.candidate_scope,
    station_scope: filters.station_scope || FILTER_DEFAULTS.station_scope,
    min_area_sqm: filters.min_area_sqm == null || filters.min_area_sqm === "" ? null : Number(filters.min_area_sqm),
    merge_preference: filters.merge_preference || FILTER_DEFAULTS.merge_preference,
    policy_need_filter: filters.policy_need_filter || FILTER_DEFAULTS.policy_need_filter,
    worker_market_filter: filters.worker_market_filter || FILTER_DEFAULTS.worker_market_filter,
  };
}

function filtersDifferFromDefaults(filters = currentFilters()) {
  const left = normalizeFiltersForCompare(filters);
  const right = normalizeFiltersForCompare(FILTER_DEFAULTS);
  return JSON.stringify(left) !== JSON.stringify(right);
}

function applyFiltersToForm(filters = FILTER_DEFAULTS) {
  const normalized = normalizeFiltersForCompare(filters);
  const districts = new Set(normalized.districts);
  Array.from($("districtSelect").options).forEach((option) => {
    option.selected = districts.has(option.value);
  });
  $("candidateScope").value = normalized.candidate_scope;
  $("stationScope").value = normalized.station_scope;
  $("minArea").value = normalized.min_area_sqm == null ? "" : String(normalized.min_area_sqm);
  $("mergePreference").value = normalized.merge_preference;
  $("policyNeedFilter").value = normalized.policy_need_filter;
  $("workerMarketFilter").value = normalized.worker_market_filter;
}

function effectiveFilterTokens(filters = {}) {
  const normalized = normalizeFiltersForCompare(filters);
  const tokens = [];
  const hasManualOverride = filtersDifferFromDefaults(normalized);

  if (normalized.districts.length) {
    tokens.push(normalized.districts.join(", "));
  } else if (hasManualOverride) {
    tokens.push("서울 전체");
  }

  const stationLabels = {
    core_only: "역세권 250m",
    include_conditional: "역세권 350m",
    all: "생활권 전체",
  };
  tokens.push(stationLabels[normalized.station_scope] || "역세권 350m");

  if (normalized.candidate_scope === "land") {
    tokens.push("신규 개발형");
  } else if (normalized.candidate_scope === "building") {
    tokens.push("기존 건축물 활용형");
  }

  if (normalized.min_area_sqm != null) {
    tokens.push(`최소 면적 ${normalized.min_area_sqm}㎡`);
  }

  if (normalized.merge_preference === "exclude") {
    tokens.push("필지결합 제외");
  } else if (normalized.merge_preference === "merge_only") {
    tokens.push("필지결합형만");
  } else if (normalized.merge_preference === "include" && hasManualOverride) {
    tokens.push("필지결합 포함");
  }

  if (normalized.policy_need_filter === "high") {
    tokens.push("청년수요 높음");
  } else if (normalized.policy_need_filter === "high_or_medium") {
    tokens.push("청년수요 높음/보통");
  }

  if (normalized.worker_market_filter === "high") {
    tokens.push("직장수요 높음");
  } else if (normalized.worker_market_filter === "high_or_medium") {
    tokens.push("직장수요 높음/보통");
  }

  return tokens;
}

function renderAppliedConditionSummary(filters = null, { forceVisible = false } = {}) {
  const summary = $("activeConditionSummary");
  const textNode = $("activeConditionText");
  const tokens = filters ? effectiveFilterTokens(filters) : [];

  if ((!filters || !filtersDifferFromDefaults(filters)) && !forceVisible) {
    summary.classList.add("hidden");
    textNode.textContent = "";
    return;
  }

  textNode.textContent = tokens.length ? tokens.join(" · ") : "현재 적용된 추가 조건이 없습니다.";
  summary.classList.remove("hidden");
}

function renderOptions(options) {
  state.options = options;
  const districtSelect = $("districtSelect");
  districtSelect.innerHTML = "";
  (options.districts || []).forEach((district) => {
    const option = document.createElement("option");
    option.value = district;
    option.textContent = district;
    districtSelect.appendChild(option);
  });
}

function setFilterDrawerOpen(isOpen) {
  $("filterDrawer").classList.toggle("is-open", isOpen);
  $("filterDrawerBackdrop").classList.toggle("hidden", !isOpen);
  $("filterDrawer").setAttribute("aria-hidden", String(!isOpen));
  document.body.classList.toggle("drawer-open", isOpen);
}

async function resetToOverviewState() {
  state.response = null;
  state.selectedId = null;
  state.lastQuery = "";
  renderIdleCandidateState();
  renderDetail(null);
  await renderMap();
}

function tagClass(label = "") {
  if (label.includes("높음") || label.includes("우선")) return "green";
  if (label.includes("검토") || label.includes("조건부") || label.includes("보통")) return "orange";
  if (label.includes("낮음")) return "gray";
  return "";
}

function renderConditionCards(
  items = [],
  statusText = "질문을 해석해 검토 조건을 정리했습니다.",
  {
    open = false,
    emptyText = "아직 해석된 조건이 없습니다. 검색을 실행하면 자세한 기준이 정리됩니다.",
  } = {},
) {
  const container = $("conditionCards");
  container.innerHTML = "";

  if (!items.length) {
    container.innerHTML = `<div class="condition-empty">${emptyText}</div>`;
  } else {
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "condition-card";
      card.innerHTML = `
        <div class="condition-label">${item.label}</div>
        <div class="condition-value">${item.value}</div>
      `;
      container.appendChild(card);
    });
  }

  $("aiStatus").textContent = statusText;
  if (open) {
    $("analysisGuide").open = true;
  }
}

function renderCandidateList(candidates = [], emptyText = "자연어 검색이나 검토 조건 적용 후 이 영역에 후보 카드가 표시됩니다.") {
  const container = $("candidateList");
  container.innerHTML = "";

  if (!candidates.length) {
    container.innerHTML = `<div class="candidate-empty">${emptyText}</div>`;
    return;
  }

  candidates.forEach((candidate) => {
    const card = document.createElement("article");
    card.className = `candidate-card${candidate.id === state.selectedId ? " is-active" : ""}`;
    card.dataset.id = candidate.id;
    const tags = (candidate.tags || [])
      .map((tag) => `<span class="tag ${tagClass(tag)}">${tag}</span>`)
      .join("");

    card.innerHTML = `
      <h3 class="candidate-address">📍 ${candidate.address}</h3>
      <div class="candidate-subline">${candidate.station}</div>
      <div class="candidate-tags">${tags}</div>
      <div class="candidate-summary">${candidate.summary}</div>
      <div class="candidate-meta">관리 ID ${candidate.managementId}</div>
    `;
    card.addEventListener("click", () => {
      void selectCandidate(candidate.id);
    });
    container.appendChild(card);
  });
}

function renderIdleCandidateState() {
  const total = Number(state.overview?.candidateCount || 0);
  $("candidateCountText").textContent = total
    ? `서울 전체 ${total}건 후보의 위치를 먼저 지도에서 확인할 수 있습니다.`
    : "초기 지도를 준비하고 있습니다.";
  renderCandidateList([], "자연어 검색이나 검토 조건 적용 후 이 영역에 후보 카드가 표시됩니다.");
}

function renderSearchCandidateState() {
  const candidates = state.response?.candidates || [];
  $("candidateCountText").textContent = candidates.length
    ? `총 ${candidates.length}건을 지도에 표시했습니다. 후보를 클릭하면 검토 결과가 열립니다.`
    : "조건에 맞는 후보가 없습니다.";
  renderCandidateList(candidates, "조건에 맞는 후보가 없습니다.");
}

function getDetailById(candidateId) {
  const normalizedId = normalizeId(candidateId);
  return (
    state.response?.detailById?.[normalizedId]
    || state.overview?.detailById?.[normalizedId]
    || null
  );
}

function actualSupplyComparisonHtml(comparison = {}) {
  const nearestType = comparison.nearestHousingType || "-";
  const nearestSource = comparison.nearestSourceOrg || "-";
  const nearbyCount = Number(comparison.nearby500mCount || 0);
  const sameDistrictCount = Number(comparison.sameDistrictCount || 0);
  const nearestDistance = formatDistanceMeters(comparison.nearestDistanceM);
  const supplyNote = nearbyCount > 0
    ? `반경 500m 내 실제 공급 사례는 ${nearbyCount.toLocaleString()}건이며, 같은 자치구 내 공급 사례는 ${sameDistrictCount.toLocaleString()}건입니다. 가장 가까운 실제 공급지는 ${nearestSource} ${nearestType}로, 후보지와의 거리는 ${nearestDistance}입니다.`
    : `반경 500m 내 실제 공급 사례는 확인되지 않았으며, 같은 자치구 내 공급 사례는 ${sameDistrictCount.toLocaleString()}건입니다. 주변 공급 사례는 보조 지표로만 검토하는 것이 적절합니다.`;
  return `
    <section class="detail-section actual-supply-section">
      <h4>실제 공급 사례 기반 입지 검증</h4>
      <div class="supply-comparison-grid">
        <div class="supply-comparison-item">
          <span>반경 500m 내 실제 공급 사례</span>
          <strong>${nearbyCount.toLocaleString()}건</strong>
        </div>
        <div class="supply-comparison-item">
          <span>같은 자치구 내 실제 공급 사례</span>
          <strong>${sameDistrictCount.toLocaleString()}건</strong>
        </div>
        <div class="supply-comparison-item">
          <span>가장 가까운 실제 공급지 거리</span>
          <strong>${nearestDistance}</strong>
        </div>
        <div class="supply-comparison-item">
          <span>가장 가까운 실제 공급지 유형 및 출처</span>
          <strong>${escapeHtml(nearestType)} · ${escapeHtml(nearestSource)}</strong>
        </div>
      </div>
      <p class="actual-supply-note">${escapeHtml(supplyNote)}</p>
    </section>
  `;
}

function landUseReviewHtml(review = null) {
  if (!review) return "";
  const keyChecks = (review.keyChecks || [])
    .map((item) => `<span class="land-use-chip">${escapeHtml(item)}</span>`)
    .join("");
  const statusLabel = review.status === "precision" ? "정밀검토" : "예비검토";
  const statusClass = review.status === "precision" ? "is-precision" : "is-basic";

  return `
    <section class="detail-section land-use-section">
      <div class="land-use-head">
        <h4>토지·규제 정밀검토</h4>
        <span class="land-use-status ${statusClass}">${statusLabel}</span>
      </div>
      <div class="land-use-source">${escapeHtml(review.source || "후보 데이터")}</div>
      <div class="land-use-grid">
        <div class="land-use-item">
          <span>부지면적</span>
          <strong>${escapeHtml(review.area || "-")}</strong>
        </div>
        <div class="land-use-item">
          <span>지목</span>
          <strong>${escapeHtml(review.landCategory || "-")}</strong>
        </div>
        <div class="land-use-item wide">
          <span>용도지역</span>
          <strong>${escapeHtml(review.zoning || "-")}</strong>
        </div>
        <div class="land-use-item">
          <span>개별공시지가</span>
          <strong>${escapeHtml(review.officialPrice || "-")}</strong>
        </div>
        <div class="land-use-item">
          <span>면적 판정</span>
          <strong>${escapeHtml(review.areaReview || "-")}</strong>
        </div>
        <div class="land-use-item">
          <span>규제 리스크</span>
          <strong>${escapeHtml(review.riskLevel || "확인 필요")}</strong>
        </div>
      </div>
      <div class="land-use-chips">${keyChecks}</div>
      <p class="land-use-judgment">${escapeHtml(review.judgment || "")}</p>
      ${review.note ? `<p class="land-use-note">${escapeHtml(review.note)}</p>` : ""}
    </section>
  `;
}

function workerDemandHtml(detail = {}) {
  const workerNeed = String(detail.workerNeed || "").trim();
  if (!workerNeed) return "";

  const normalized = workerNeed.replace(/\s+/g, "");
  const isHigh = normalized.includes("높음") || normalized.includes("우수");
  const isMedium = normalized.includes("보통") || normalized.includes("양호");
  const isLimited = normalized.includes("제한") || normalized.includes("낮음");
  const statusClass = isHigh ? "is-high" : isMedium ? "is-medium" : isLimited ? "is-limited" : "is-basic";
  const statusLabel = isHigh ? "강한 근거" : isMedium ? "보조 근거" : isLimited ? "낮은 근거" : "확인 필요";

  let message = "직장 인근 주거수요는 보조 지표로 함께 확인할 필요가 있습니다.";
  if (isHigh) {
    message = "직장 인근 주거수요가 높은 생활권입니다. 청년·1인가구 수요와 함께 직주근접형 청년주택 공급 필요성을 설명하는 근거로 활용할 수 있습니다.";
  } else if (isMedium) {
    message = "직장 인근 주거수요가 일정 수준 확인되는 생활권입니다. 역세권 접근성과 청년수요를 보완하는 입지 근거로 함께 검토할 수 있습니다.";
  } else if (isLimited) {
    message = "직장 인근 주거수요 지표는 강하지 않습니다. 이 후보지는 직장수요보다 청년·1인가구 수요, 역세권 접근성, 실제 공급 사례와의 유사성을 중심으로 설명하는 것이 적절합니다.";
  }

  return `
    <section class="detail-section worker-demand-section">
      <div class="worker-demand-head">
        <h4>직장 인근 주거수요</h4>
        <span class="worker-demand-status ${statusClass}">${statusLabel}</span>
      </div>
      <div class="worker-demand-value">지표: ${escapeHtml(workerNeed)}</div>
      <p>${escapeHtml(message)}</p>
    </section>
  `;
}

function isHighSignal(value = "") {
  const text = String(value || "").replace(/\s+/g, "");
  return text.includes("높음") || text.includes("우수") || text.includes("강함");
}

function isLimitedSignal(value = "") {
  const text = String(value || "").replace(/\s+/g, "");
  return text.includes("낮음") || text.includes("제한") || text.includes("미흡");
}

function candidateJudgmentLabel(detail = {}) {
  const policyNeed = detail.policyNeed || "";
  const station = detail.station || "";
  const comparison = detail.actualSupplyComparison || {};
  const review = detail.landUseReview || {};

  if (isHighSignal(policyNeed) && /250m|도보권/.test(station)) {
    return "청년 생활권형 조건부 우선검토 후보";
  }
  if (Number(comparison.nearby500mCount || 0) > 0) {
    return "공급사례 유사형 조건부 검토 후보";
  }
  if (/250m|350m|도보권|검토권/.test(station)) {
    return "역세권 연계형 예비검토 후보";
  }
  if (review.riskLevel && review.riskLevel !== "확인 필요") {
    return "규제확인 필요형 예비검토 후보";
  }
  return "조건부 예비검토 후보";
}

function policyReviewText(detail = {}) {
  const station = detail.station || "접근성";
  const policyNeed = detail.policyNeed || "청년 주거 수요";
  if (isHighSignal(policyNeed)) {
    return `${station} 기준 접근성이 확인되며, ${policyNeed} 생활권입니다. 대중교통 접근성과 청년·1인가구 수요를 고려할 때 청년 생활권형 주거 공급 후보로 검토할 수 있습니다.`;
  }
  return detail.policyFit || `${station} 기준 접근성과 ${policyNeed} 여부를 함께 검토할 수 있습니다.`;
}

function developmentReviewText(detail = {}) {
  const review = detail.landUseReview || {};
  const area = review.area || detail.area || "-";
  const areaReview = review.areaReview || "";
  const zoning = review.zoning || detail.zone || "";
  const areaPhrase = area && area !== "-"
    ? `부지면적은 ${area}로 ${areaReview && areaReview !== "-" ? areaReview : "단독 필지 기준 검토 가능 여부 확인"} 수준입니다.`
    : "부지면적은 별도 확인이 필요합니다.";
  const zonePrefix = review.status === "precision" ? "토지이음 기준 " : "";
  const zonePhrase = zoning && zoning !== "-"
    ? `${zonePrefix}${zoning}에 해당하므로 용도지역 특성과 개발 규모를 함께 검토할 필요가 있습니다.`
    : "용도지역 특성과 개발 규모는 추가 확인이 필요합니다.";
  return `${areaPhrase} ${zonePhrase}`;
}

function reviewOverviewHtml(detail = {}) {
  const comparison = detail.actualSupplyComparison || {};
  const review = detail.landUseReview || {};
  const label = candidateJudgmentLabel(detail);
  const nearbyCount = Number(comparison.nearby500mCount || 0);
  const nearestType = comparison.nearestHousingType || "-";
  const nearestSource = comparison.nearestSourceOrg || "-";
  const nearestDistance = formatDistanceMeters(comparison.nearestDistanceM);
  const workerNeed = detail.workerNeed || "확인 필요";
  const policyNeed = detail.policyNeed || "청년 주거 수요 확인 필요";
  const station = detail.station || "접근성 확인 필요";
  const riskChecks = (review.keyChecks || []).slice(0, 2);
  const riskItems = [
    isLimitedSignal(workerNeed) ? `직장 인근 주거수요 ${workerNeed}` : `직장 인근 주거수요 ${workerNeed}`,
    ...(riskChecks.length ? riskChecks : ["토지이용 규제 및 도시계획 조건 추가 확인 필요"]),
    "사업화 전 세부 행위제한 검토 필요",
  ].slice(0, 3);
  const supplyText = nearbyCount > 0
    ? `반경 500m 내 실제 공급 사례 ${nearbyCount.toLocaleString()}건`
    : "반경 500m 내 실제 공급 사례 없음";
  const nearestText = nearestType !== "-" || nearestSource !== "-"
    ? `가장 가까운 공급 사례: ${nearestSource} ${nearestType}, ${nearestDistance}`
    : "가장 가까운 공급 사례: 확인 불가";
  const supplyJudgment = nearbyCount > 0
    ? "주변 실제 청년주택 공급 사례도 확인되어 입지 유사성이 있습니다."
    : "반경 500m 내 직접 공급 사례는 제한적이므로 정책 수요와 접근성 지표를 중심으로 검토해야 합니다.";
  const workerJudgment = isLimitedSignal(workerNeed)
    ? "직장수요는 강하지 않아 직주근접형보다는 청년 생활권형 후보로 보는 것이 적절합니다."
    : "직장 인근 주거수요도 보조 근거로 함께 검토할 수 있습니다.";

  return `
    <section class="review-overview-section">
      <div class="review-judgment">
        <span>검토 판단</span>
        <strong>${escapeHtml(label)}</strong>
      </div>
      <div class="review-core">
        <h4>핵심 판단</h4>
        <p>해당 후보지는 역세권 접근성과 청년 주거 수요 측면에서 검토 가치가 있습니다. ${escapeHtml(supplyJudgment)} ${escapeHtml(workerJudgment)} 토지 규제와 도시계획 조건은 사업화 전 추가 확인이 필요합니다.</p>
      </div>
      <div class="review-evidence-grid">
        <div class="review-evidence-card">
          <span>입지 근거</span>
          <strong>${escapeHtml(station)}</strong>
          <p>${escapeHtml(policyNeed)}</p>
        </div>
        <div class="review-evidence-card">
          <span>실제 공급 사례</span>
          <strong>${escapeHtml(supplyText)}</strong>
          <p>${escapeHtml(nearestText)}</p>
        </div>
        <div class="review-evidence-card">
          <span>검토 리스크</span>
          <ul>${riskItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      </div>
    </section>
  `;
}

function renderDetail(detail) {
  const panel = $("detailPanel");
  const container = $("candidateDetail");
  const resultsSection = $("resultsSection");

  if (!detail) {
    panel.classList.remove("is-open");
    resultsSection.classList.remove("has-detail");
    container.className = "detail-empty";
    container.textContent = "후보를 선택하면 이 영역에 검토 결과가 표시됩니다.";
    return;
  }

  resultsSection.classList.add("has-detail");
  panel.classList.add("is-open");
  container.className = "";
  const riskItems = (detail.riskItems || []).map((item) => `<li>${item}</li>`).join("");
  container.innerHTML = `
    <div class="detail-card-head">
      <h3 class="detail-address">📍 ${detail.address}</h3>
      <div class="detail-meta">
        ${detail.station}<br />
        관리 ID ${detail.managementId}<br />
        부지면적 ${detail.area || "-"}
      </div>
    </div>

    ${reviewOverviewHtml(detail)}

    <section class="detail-section">
      <h4>정책 적합성</h4>
      <p>${escapeHtml(policyReviewText(detail))}</p>
    </section>

    <section class="detail-section">
      <h4>개발 가능성</h4>
      <p>${escapeHtml(developmentReviewText(detail))}</p>
    </section>

    ${workerDemandHtml(detail)}

    ${landUseReviewHtml(detail.landUseReview)}

    <section class="detail-section">
      <h4>특별지구 검토</h4>
      <p>${detail.specialZoneReview}</p>
    </section>

    ${actualSupplyComparisonHtml(detail.actualSupplyComparison || {})}

    <section class="detail-section">
      <h4>추가 검토 필요</h4>
      <ul>${riskItems || "<li>현재 단계에서는 추가 확인 필요사항이 없습니다.</li>"}</ul>
    </section>

    <section class="detail-section">
      <h4>종합 의견</h4>
      <p>${detail.overall}</p>
    </section>
  `;
}

function currentSearchResultIds() {
  return new Set((state.response?.searchResultIds || []).map((id) => normalizeId(id)).filter(Boolean));
}

function featureId(feature) {
  return normalizeId(feature?.properties?.id);
}

function buildFeatureLookup(features = []) {
  const lookup = new Map();
  features.forEach((feature) => {
    const id = featureId(feature);
    if (id) {
      lookup.set(id, feature);
    }
  });
  return lookup;
}

function getFeaturePosition(feature) {
  const properties = feature?.properties || {};
  const lat = Number(properties.lat);
  const lon = Number(properties.lon);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return { lat, lon };
  }

  if (feature?.type === "marker") {
    const coordinates = feature.geometry?.coordinates || [];
    const markerLon = Number(coordinates[0]);
    const markerLat = Number(coordinates[1]);
    if (Number.isFinite(markerLat) && Number.isFinite(markerLon)) {
      return { lat: markerLat, lon: markerLon };
    }
  }

  return null;
}

function policyColor(policyType = "") {
  return POLICY_COLORS[policyType] || POLICY_COLORS["기타 후보지"];
}

function searchFeatures() {
  return state.response?.mapFeatures || [];
}

function popupTagText(properties = {}) {
  const policyNeed = String(properties.policyNeed || "").trim();
  if (policyNeed) {
    return policyNeed
      .replace("청년 주거 수요", "청년수요")
      .replace("청년 수요", "청년수요")
      .replace(/\s+/g, " ")
      .trim();
  }
  return String(properties.policyType || "후보지").trim();
}

function ensureMapShell() {
  const root = $("siteReviewMap");
  if (root.dataset.ready === "true") return;

  root.innerHTML = `
    <div id="siteReviewMapCanvas" class="map-canvas"></div>
    <div id="mapLegend" class="map-legend">
      <div class="legend-title">후보 유형 범례</div>
      <div class="legend-row"><span class="legend-swatch" style="--swatch:#5B6CFF;"></span>청년안심주택형 유리</div>
      <div class="legend-row"><span class="legend-swatch" style="--swatch:#2A9D8F;"></span>조건부 개발 가능</div>
      <div class="legend-row"><span class="legend-swatch" style="--swatch:#F4A261;"></span>리모델링 가능</div>
      <div class="legend-row"><span class="legend-swatch" style="--swatch:#E76FAD;"></span>필지결합형</div>
      <div class="legend-row"><span class="legend-swatch" style="--swatch:#8A94A6;"></span>기타 후보지</div>
      <div class="legend-divider"></div>
      <div class="legend-section-title">공간 기준</div>
      <div class="legend-row"><span class="legend-swatch legend-swatch-outline"></span>후보 필지</div>
      <div class="legend-row"><span class="legend-swatch legend-swatch-station"></span>역세권 범위</div>
      <div class="legend-divider"></div>
      <div class="legend-section-title">비교</div>
      <div id="actualSupplyLegendRow" class="legend-row hidden"><span class="legend-swatch legend-swatch-supply"></span>실제 공급지</div>
      <label class="legend-toggle-row">
        <input id="actualSupplyToggle" type="checkbox" />
        <span>실제 공급지 보기</span>
      </label>
      <button id="comparisonModeButton" class="comparison-mode-button" type="button" aria-pressed="false">
        실제 공급지 비교 모드
      </button>
    </div>
  `;

  root.dataset.ready = "true";

  $("actualSupplyToggle").addEventListener("change", async (event) => {
    state.actualSupplyVisible = event.target.checked;
    if (!state.actualSupplyVisible) {
      state.comparisonMode = false;
    }
    syncActualSupplyControls();
    await renderMap();
  });

  $("comparisonModeButton").addEventListener("click", async () => {
    state.comparisonMode = !state.comparisonMode;
    if (state.comparisonMode) {
      state.actualSupplyVisible = true;
    }
    syncActualSupplyControls();
    await renderMap();
  });

  syncActualSupplyControls();
}

function renderMapMeta() {
  return;
}

function buildMapInfoHtml(feature) {
  const properties = feature?.properties || {};

  return `
    <div class="map-info-card">
      <div class="map-info-title">📍 ${properties.address || "-"}</div>
      <div class="map-info-line">${properties.station || "-"}</div>
      <div class="map-info-tag" style="--tag-color:${policyColor(properties.policyType)};">
        [${popupTagText(properties)}]
      </div>
    </div>
  `;
}

function popupHtml(feature) {
  return buildMapInfoHtml(feature);
}

async function loadKakaoSdk(appKey) {
  if (window.kakao?.maps) {
    return window.kakao;
  }
  if (state.kakaoLoaderPromise) {
    return state.kakaoLoaderPromise;
  }

  state.kakaoLoaderPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`;
    script.onload = () => {
      window.kakao.maps.load(() => resolve(window.kakao));
    };
    script.onerror = () => {
      state.kakaoLoaderPromise = null;
      reject(new Error("카카오맵 SDK를 불러오지 못했습니다."));
    };
    document.head.appendChild(script);
  });

  return state.kakaoLoaderPromise.catch((error) => {
    state.kakaoLoaderPromise = null;
    throw error;
  });
}

function buildMarkerSvg(color, variant = "base") {
  if (variant === "selected") {
    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">
        <circle cx="17" cy="17" r="15" fill="${color}" fill-opacity="0.18" />
        <circle cx="17" cy="17" r="11" fill="${color}" stroke="#ffffff" stroke-width="4" />
        <circle cx="17" cy="17" r="4" fill="#ffffff" fill-opacity="0.92" />
      </svg>
    `;
  }

  if (variant === "result") {
    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">
        <circle cx="13" cy="13" r="11" fill="${color}" fill-opacity="0.18" />
        <circle cx="13" cy="13" r="8" fill="${color}" stroke="#ffffff" stroke-width="4" />
      </svg>
    `;
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="6" fill="${color}" stroke="#ffffff" stroke-width="2.5" />
    </svg>
  `;
}

function buildKakaoMarkerImage(color, variant = "base") {
  const size = variant === "selected" ? 34 : variant === "result" ? 26 : 16;
  const svg = buildMarkerSvg(color, variant);
  return new kakao.maps.MarkerImage(
    `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    new kakao.maps.Size(size, size),
    { offset: new kakao.maps.Point(size / 2, size / 2) }
  );
}

function buildActualSupplyMarkerSvg(mode = "all") {
  const opacity = mode === "nearby" ? "0.96" : mode === "district-fallback" ? "0.42" : "0.58";
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" fill="#2563EB" fill-opacity="${opacity}" stroke="#ffffff" stroke-width="2.2" />
      <path d="M8 18V8.8c0-.45.28-.85.7-1.01l5.6-2.15c.75-.29 1.55.26 1.55 1.07V18" fill="none" stroke="#ffffff" stroke-width="1.65" stroke-linejoin="round" />
      <path d="M6.8 18h10.4M10.1 10h1.2M13.1 10h1.2M10.1 12.8h1.2M13.1 12.8h1.2M10.1 15.6h1.2M13.1 15.6h1.2" stroke="#ffffff" stroke-width="1.35" stroke-linecap="round" />
    </svg>
  `;
}

function buildKakaoActualSupplyMarkerImage(mode = "all") {
  const size = 24;
  return new kakao.maps.MarkerImage(
    `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(buildActualSupplyMarkerSvg(mode))}`,
    new kakao.maps.Size(size, size),
    { offset: new kakao.maps.Point(size / 2, size / 2) }
  );
}

function getSupplyFeaturePosition(feature) {
  const properties = feature?.properties || {};
  const lat = Number(properties.lat);
  const lon = Number(properties.lon);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return { lat, lon };
  }
  const coordinates = feature?.geometry?.coordinates || [];
  const markerLon = Number(coordinates[0]);
  const markerLat = Number(coordinates[1]);
  if (Number.isFinite(markerLat) && Number.isFinite(markerLon)) {
    return { lat: markerLat, lon: markerLon };
  }
  return null;
}

function buildActualSupplyInfoHtml(feature) {
  const properties = feature?.properties || {};
  return `
    <div class="map-info-card actual-supply-popup">
      <div class="map-info-title">실제 공급지</div>
      <div class="map-info-line">출처: ${escapeHtml(properties.sourceOrg || "-")}</div>
      <div class="map-info-line">유형: ${escapeHtml(properties.housingType || "-")}</div>
      <div class="map-info-line">주소: ${escapeHtml(properties.address || "-")}</div>
      <div class="map-info-line">인근역: ${escapeHtml(properties.nearestStation || "-")}</div>
      <div class="map-info-line">세대수: ${escapeHtml(properties.householdsTotal || "-")}</div>
    </div>
  `;
}

function extractKakaoPolygonPaths(feature) {
  const geometry = feature?.geometry || {};
  const coordinates = geometry.coordinates || [];

  const toLatLngPath = (ring) => (
    (ring || [])
      .map((coord) => {
        const lon = Number(coord[0]);
        const lat = Number(coord[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return new kakao.maps.LatLng(lat, lon);
      })
      .filter(Boolean)
  );

  if (geometry.type === "Polygon") {
    return coordinates.length ? [toLatLngPath(coordinates[0])] : [];
  }
  if (geometry.type === "MultiPolygon") {
    return coordinates.map((polygon) => toLatLngPath(polygon?.[0] || [])).filter((path) => path.length >= 3);
  }
  return [];
}

function clearKakaoObjects() {
  state.mapObjects.forEach((item) => {
    if (item && typeof item.setMap === "function") {
      item.setMap(null);
    }
  });
  state.mapObjects = [];
}

function drawKakaoActualSupplyLayer(entries = []) {
  entries.forEach(({ feature, mode }) => {
    const positionValue = getSupplyFeaturePosition(feature);
    if (!positionValue) return;
    const position = new kakao.maps.LatLng(positionValue.lat, positionValue.lon);
    const marker = new kakao.maps.Marker({
      position,
      image: buildKakaoActualSupplyMarkerImage(mode),
      clickable: true,
      zIndex: mode === "district-fallback" ? 6 : 8,
    });
    marker.setMap(state.map);
    state.mapObjects.push(marker);

    kakao.maps.event.addListener(marker, "click", () => {
      const overlay = new kakao.maps.CustomOverlay({
        position,
        content: buildActualSupplyInfoHtml(feature),
        yAnchor: 1.18,
        zIndex: 9,
      });
      overlay.setMap(state.map);
      state.mapObjects.push(overlay);
    });
  });
}

function drawKakaoComparisonRadius(selectedPosition) {
  if (!state.comparisonMode || !selectedPosition) return;
  const circle = new kakao.maps.Circle({
    center: selectedPosition,
    radius: 500,
    strokeWeight: 2,
    strokeColor: "#2563EB",
    strokeOpacity: 0.34,
    strokeStyle: "dash",
    fillColor: "#2563EB",
    fillOpacity: 0.08,
    zIndex: 0,
  });
  circle.setMap(state.map);
  state.mapObjects.push(circle);
}

function extendKakaoBoundsWithRadius(bounds, positionValue, radiusMeters) {
  if (!positionValue) return;

  const latDelta = radiusMeters / 111320;
  const cosLat = Math.cos((positionValue.lat * Math.PI) / 180) || 1;
  const lonDelta = radiusMeters / (111320 * cosLat);
  bounds.extend(new kakao.maps.LatLng(positionValue.lat + latDelta, positionValue.lon + lonDelta));
  bounds.extend(new kakao.maps.LatLng(positionValue.lat - latDelta, positionValue.lon - lonDelta));
}

function drawKakaoStationRanges(feature, positionValue, isSelected, searchBounds, selectedBounds) {
  if (!positionValue) return;

  const center = new kakao.maps.LatLng(positionValue.lat, positionValue.lon);
  const circle250 = new kakao.maps.Circle({
    center,
    radius: 250,
    strokeWeight: isSelected ? 2 : 1.5,
    strokeColor: "#4F6EF7",
    strokeOpacity: isSelected ? 0.35 : 0.24,
    fillColor: "#4F6EF7",
    fillOpacity: 0.09,
    zIndex: 0,
  });
  circle250.setMap(state.map);
  state.mapObjects.push(circle250);

  const circle350 = new kakao.maps.Circle({
    center,
    radius: 350,
    strokeWeight: isSelected ? 2 : 1.5,
    strokeColor: "#FF8B3D",
    strokeOpacity: isSelected ? 0.32 : 0.2,
    strokeStyle: "dash",
    fillColor: "#FF8B3D",
    fillOpacity: 0.08,
    zIndex: 0,
  });
  circle350.setMap(state.map);
  state.mapObjects.push(circle350);

  extendKakaoBoundsWithRadius(searchBounds, positionValue, 350);
  if (isSelected) {
    extendKakaoBoundsWithRadius(selectedBounds, positionValue, 350);
  }
}

function drawKakaoSearchPolygon(feature, color, isSelected, searchBounds, selectedBounds, entryBounds) {
  if (feature?.type !== "polygon") return false;

  let drawn = false;
  extractKakaoPolygonPaths(feature).forEach((path) => {
    if (path.length < 3) return;
    drawn = true;

    path.forEach((latLng) => {
      searchBounds.extend(latLng);
      entryBounds?.extend(latLng);
      if (isSelected) {
        selectedBounds.extend(latLng);
      }
    });

    const polygon = new kakao.maps.Polygon({
      path,
      strokeWeight: isSelected ? 4 : 2.5,
      strokeColor: color,
      strokeOpacity: isSelected ? 0.96 : 0.74,
      fillColor: color,
      fillOpacity: isSelected ? 0.26 : 0.12,
      zIndex: isSelected ? 3 : 2,
    });
    polygon.setMap(state.map);
    state.mapObjects.push(polygon);

    kakao.maps.event.addListener(polygon, "click", () => {
      void selectCandidate(featureId(feature));
    });
  });

  return drawn;
}

function ensureLeafletMap() {
  if (state.mapMode === "leaflet" && state.map) {
    return state.map;
  }

  state.mapMode = "leaflet";
  state.map = L.map("siteReviewMapCanvas", {
    zoomControl: true,
    attributionControl: true,
  }).setView([37.5665, 126.978], 11);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(state.map);

  state.mapLayerGroup = L.layerGroup().addTo(state.map);
  return state.map;
}

function resetLeafletMapIfNeeded() {
  if (state.mapMode === "leaflet" && state.map && typeof state.map.remove === "function") {
    state.map.remove();
    state.map = null;
    state.mapLayerGroup = null;
  }
}

async function ensureMap() {
  ensureMapShell();

  if (state.mapMode === "kakao" && state.map && window.kakao?.maps) {
    state.mapFallbackReason = "";
    return state.map;
  }

  if (state.mapMode === "leaflet" && state.map) {
    return state.map;
  }

  const kakaoAppKey = state.options?.mapConfig?.kakaoAppKey || "";
  if (kakaoAppKey) {
    try {
      await loadKakaoSdk(kakaoAppKey);
      resetLeafletMapIfNeeded();
      if (!state.map || state.mapMode !== "kakao") {
        state.mapMode = "kakao";
        state.map = new kakao.maps.Map($("siteReviewMapCanvas"), {
          center: new kakao.maps.LatLng(37.5665, 126.978),
          level: 8,
        });
        if (typeof state.map.setCopyrightPosition === "function") {
          state.map.setCopyrightPosition(kakao.maps.CopyrightPosition.BOTTOMRIGHT, true);
        }
      }
      state.mapFallbackReason = "";
      return state.map;
    } catch (error) {
      state.mapFallbackReason = error?.message || "알 수 없는 오류";
      console.warn("Kakao map unavailable, falling back to Leaflet.", error);
    }
  }

  return ensureLeafletMap();
}

function renderKakaoMap() {
  const overviewFeatures = state.overview?.mapFeatures || [];
  const resultFeatures = searchFeatures();
  const responseFeatureLookup = buildFeatureLookup(resultFeatures);
  const searchIds = currentSearchResultIds();
  const selectedId = normalizeId(state.selectedId);

  clearKakaoObjects();
  state.mapFeatureIndex.clear();

  const searchBounds = new kakao.maps.LatLngBounds();
  const selectedBounds = new kakao.maps.LatLngBounds();
  let selectedFeature = null;
  let selectedPosition = null;
  let selectedPositionValue = null;

  overviewFeatures.forEach((feature) => {
    const properties = feature.properties || {};
    const currentId = normalizeId(properties.id);
    const positionValue = getFeaturePosition(feature);
    if (!currentId || !positionValue) return;

    const resolvedFeature = responseFeatureLookup.get(currentId) || feature;
    const color = policyColor(properties.policyType);
    const isResult = searchIds.has(currentId);
    const isSelected = currentId === selectedId;
    const position = new kakao.maps.LatLng(positionValue.lat, positionValue.lon);
    const focusBounds = new kakao.maps.LatLngBounds();
    focusBounds.extend(position);
    if (isResult) {
      searchBounds.extend(position);
    }

    const markerImage = buildKakaoMarkerImage(color, isSelected ? "selected" : isResult ? "result" : "base");
    const marker = new kakao.maps.Marker({
      position,
      image: markerImage,
      clickable: true,
      zIndex: isSelected ? 5 : isResult ? 4 : 2,
    });
    marker.setMap(state.map);
    state.mapObjects.push(marker);

    kakao.maps.event.addListener(marker, "click", () => {
      void selectCandidate(currentId);
    });

    state.mapFeatureIndex.set(currentId, {
      feature: resolvedFeature,
      position,
      bounds: focusBounds,
      marker,
    });

    if (isSelected) {
      selectedFeature = resolvedFeature;
      selectedPosition = position;
      selectedPositionValue = positionValue;
      selectedBounds.extend(position);
    }
  });

  resultFeatures.forEach((feature) => {
    const currentId = featureId(feature);
    if (!currentId) return;

    const entry = state.mapFeatureIndex.get(currentId);
    const properties = feature.properties || {};
    const positionValue = getFeaturePosition(feature);
    const color = policyColor(properties.policyType);
    const isSelected = currentId === selectedId;

    drawKakaoStationRanges(feature, positionValue, isSelected, searchBounds, selectedBounds);

    const hasPolygon = drawKakaoSearchPolygon(
      feature,
      color,
      isSelected,
      searchBounds,
      selectedBounds,
      entry?.bounds || null,
    );

    if (entry) {
      entry.feature = feature;
      if (hasPolygon && isSelected) {
        entry.bounds = selectedBounds;
      }
    }

    if (isSelected) {
      selectedFeature = feature;
      if (!selectedPosition && positionValue) {
        selectedPosition = new kakao.maps.LatLng(positionValue.lat, positionValue.lon);
        selectedPositionValue = positionValue;
      }
      if (positionValue) {
        selectedPositionValue = positionValue;
      }
      if (!selectedBounds.isEmpty() && entry) {
        entry.bounds = selectedBounds;
      }
    }
  });

  const actualSupplyEntries = actualSupplyEntriesForMap(selectedFeature);
  if (state.comparisonMode && selectedFeature && actualSupplyEntries.length) {
    actualSupplyEntries.forEach(({ feature }) => {
      const positionValue = getSupplyFeaturePosition(feature);
      if (!positionValue) return;
      selectedBounds.extend(new kakao.maps.LatLng(positionValue.lat, positionValue.lon));
    });
  }
  if (state.comparisonMode && selectedPositionValue) {
    extendKakaoBoundsWithRadius(selectedBounds, selectedPositionValue, 500);
  }
  drawKakaoComparisonRadius(selectedPosition);
  drawKakaoActualSupplyLayer(actualSupplyEntries);

  if (!selectedBounds.isEmpty()) {
    state.map.setBounds(selectedBounds, 110, 110, 110, 110);
  } else if (!searchBounds.isEmpty()) {
    state.map.setBounds(searchBounds, 80, 80, 80, 80);
  } else {
    state.map.setCenter(new kakao.maps.LatLng(37.5665, 126.978));
    state.map.setLevel(8);
  }

  if (selectedFeature && selectedPosition) {
    const overlay = new kakao.maps.CustomOverlay({
      position: selectedPosition,
      content: buildMapInfoHtml(selectedFeature),
      yAnchor: 1.18,
      zIndex: 8,
    });
    overlay.setMap(state.map);
    state.mapObjects.push(overlay);
  }
}

function drawLeafletStationRanges(feature, latLng, isSelected) {
  const circle250 = L.circle(latLng, {
    radius: 250,
    color: "#4F6EF7",
    weight: isSelected ? 2 : 1.5,
    opacity: isSelected ? 0.35 : 0.24,
    fillColor: "#4F6EF7",
    fillOpacity: 0.09,
  });
  circle250.on("click", () => {
    void selectCandidate(featureId(feature));
  });
  circle250.addTo(state.mapLayerGroup);

  const circle350 = L.circle(latLng, {
    radius: 350,
    color: "#FF8B3D",
    weight: isSelected ? 2 : 1.5,
    opacity: isSelected ? 0.32 : 0.2,
    dashArray: "8 6",
    fillColor: "#FF8B3D",
    fillOpacity: 0.08,
  });
  circle350.on("click", () => {
    void selectCandidate(featureId(feature));
  });
  circle350.addTo(state.mapLayerGroup);

  return circle350.getBounds();
}

function drawLeafletActualSupplyLayer(entries = []) {
  entries.forEach(({ feature, mode }) => {
    const positionValue = getSupplyFeaturePosition(feature);
    if (!positionValue) return;
    const marker = L.circleMarker(L.latLng(positionValue.lat, positionValue.lon), {
      radius: mode === "nearby" ? 8 : 5,
      color: "#2563EB",
      weight: 2,
      opacity: mode === "district-fallback" ? 0.42 : 0.88,
      fillColor: "#2563EB",
      fillOpacity: mode === "district-fallback" ? 0.28 : 0.72,
      interactive: true,
    });
    marker.bindPopup(buildActualSupplyInfoHtml(feature), {
      closeButton: false,
      offset: [0, -4],
    });
    marker.addTo(state.mapLayerGroup);
  });
}

function drawLeafletComparisonRadius(latLng) {
  if (!state.comparisonMode || !latLng) return null;
  const circle = L.circle(latLng, {
    radius: 500,
    color: "#2563EB",
    weight: 2,
    opacity: 0.34,
    dashArray: "7 6",
    fillColor: "#2563EB",
    fillOpacity: 0.08,
    interactive: false,
  });
  circle.addTo(state.mapLayerGroup);
  return circle.getBounds();
}

function drawLeafletSearchPolygon(feature, color, isSelected) {
  if (feature?.type !== "polygon") return null;

  const polygonLayer = L.geoJSON(feature.geometry, {
    style: {
      color,
      weight: isSelected ? 4 : 2.5,
      opacity: isSelected ? 0.96 : 0.74,
      fillColor: color,
      fillOpacity: isSelected ? 0.26 : 0.12,
    },
  });
  polygonLayer.on("click", () => {
    void selectCandidate(featureId(feature));
  });
  polygonLayer.addTo(state.mapLayerGroup);
  return polygonLayer;
}

function renderLeafletMap() {
  const overviewFeatures = state.overview?.mapFeatures || [];
  const resultFeatures = searchFeatures();
  const responseFeatureLookup = buildFeatureLookup(resultFeatures);
  const searchIds = currentSearchResultIds();
  const selectedId = normalizeId(state.selectedId);

  state.mapLayerGroup.clearLayers();
  state.mapFeatureIndex.clear();

  let searchBounds = null;
  let selectedLayer = null;

  const extendBounds = (sourceBounds, targetBounds) => {
    if (!sourceBounds) return targetBounds;
    if (!targetBounds) return sourceBounds;
    targetBounds.extend(sourceBounds);
    return targetBounds;
  };

  overviewFeatures.forEach((feature) => {
    const properties = feature.properties || {};
    const currentId = normalizeId(properties.id);
    const positionValue = getFeaturePosition(feature);
    if (!currentId || !positionValue) return;

    const resolvedFeature = responseFeatureLookup.get(currentId) || feature;
    const color = policyColor(properties.policyType);
    const isResult = searchIds.has(currentId);
    const isSelected = currentId === selectedId;
    const latLng = L.latLng(positionValue.lat, positionValue.lon);
    const focusBounds = L.latLngBounds([latLng]);

    const marker = L.circleMarker(latLng, {
      radius: isSelected ? 11 : isResult ? 8 : 5,
      color,
      fillColor: color,
      fillOpacity: isSelected ? 1 : isResult ? 0.94 : 0.58,
      opacity: 1,
      weight: isSelected ? 4 : isResult ? 3 : 1.8,
    });
    marker.on("click", () => {
      void selectCandidate(currentId);
    });
    marker.addTo(state.mapLayerGroup);

    state.mapFeatureIndex.set(currentId, {
      feature: resolvedFeature,
      position: latLng,
      bounds: focusBounds,
      marker,
    });

    if (isResult) {
      searchBounds = extendBounds(focusBounds, searchBounds);
    }
    if (isSelected && !selectedLayer) {
      selectedLayer = marker;
    }
  });

  resultFeatures.forEach((feature) => {
    const currentId = featureId(feature);
    if (!currentId) return;

    const entry = state.mapFeatureIndex.get(currentId);
    const positionValue = getFeaturePosition(feature);
    const color = policyColor(feature.properties?.policyType);
    const isSelected = currentId === selectedId;

    if (positionValue) {
      const rangeBounds = drawLeafletStationRanges(feature, L.latLng(positionValue.lat, positionValue.lon), isSelected);
      searchBounds = extendBounds(rangeBounds, searchBounds);
      if (entry) {
        entry.bounds = entry.bounds.extend(rangeBounds);
      }
    }

    const polygonLayer = drawLeafletSearchPolygon(feature, color, isSelected);
    if (polygonLayer) {
      const polygonBounds = polygonLayer.getBounds();
      searchBounds = extendBounds(polygonBounds, searchBounds);
      if (entry && polygonBounds.isValid()) {
        entry.bounds = entry.bounds.extend(polygonBounds);
      }
      if (isSelected) {
        selectedLayer = polygonLayer;
      }
    }

    if (entry) {
      entry.feature = feature;
      if (isSelected && !selectedLayer) {
        selectedLayer = entry.marker;
      }
    }
  });

  const selectedFocus = state.selectedId ? state.mapFeatureIndex.get(state.selectedId) : null;
  const actualSupplyEntries = actualSupplyEntriesForMap(selectedFocus?.feature || null);

  if (selectedFocus) {
    const radiusBounds = drawLeafletComparisonRadius(selectedFocus?.position);
    if (radiusBounds && selectedFocus?.bounds) {
      selectedFocus.bounds.extend(radiusBounds);
    }
    if (state.comparisonMode && selectedFocus?.bounds && actualSupplyEntries.length) {
      actualSupplyEntries.forEach(({ feature }) => {
        const positionValue = getSupplyFeaturePosition(feature);
        if (!positionValue) return;
        selectedFocus.bounds.extend(L.latLng(positionValue.lat, positionValue.lon));
      });
    }
  }

  drawLeafletActualSupplyLayer(actualSupplyEntries);

  if (selectedFocus) {
    if (selectedFocus?.bounds) {
      state.map.fitBounds(selectedFocus.bounds.pad(0.12));
    }
    const popupLayer = selectedLayer || selectedFocus?.marker;
    if (popupLayer?.bindPopup) {
      popupLayer.bindPopup(popupHtml(selectedFocus.feature), {
        autoClose: false,
        closeButton: false,
        offset: [0, -8],
      }).openPopup();
    }
  } else if (searchBounds) {
    state.map.fitBounds(searchBounds.pad(0.1));
  } else {
    state.map.setView([37.5665, 126.978], 11);
  }

  state.map.invalidateSize();
}

async function renderMap() {
  await ensureMap();
  renderMapMeta();

  if (state.mapMode === "kakao") {
    renderKakaoMap();
    return;
  }

  renderLeafletMap();
}

function syncCandidatePanels() {
  if (state.response) {
    renderSearchCandidateState();
  } else {
    renderIdleCandidateState();
  }

  if (state.selectedId) {
    renderDetail(getDetailById(state.selectedId));
  } else {
    renderDetail(null);
  }
}

async function selectCandidate(candidateId) {
  state.selectedId = normalizeId(candidateId);
  syncCandidatePanels();
  await renderMap();
}

async function runExplore({ queryOverride = null, allowEmptyQuery = false } = {}) {
  const query = (queryOverride ?? $("aiQuery").value ?? "").trim();
  const filters = currentFilters();
  const hasFilterOverride = filtersDifferFromDefaults(filters);
  if (!query && !allowEmptyQuery && !hasFilterOverride) return;

  state.selectedId = null;
  renderDetail(null);

  renderConditionCards([], "검토 조건을 정리하고 있습니다...", {
    emptyText: "질문을 분석하는 중입니다. 잠시만 기다려주세요.",
  });

  const payload = {
    query,
    top_k: 5,
    filters,
  };

  try {
    const response = await fetchJSON("/api/site-review/explore", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    state.response = response;
    state.selectedId = null;
    state.lastQuery = query;

    renderConditionCards(
      response.interpretedConditions || [],
      response.usedGemini
        ? "규칙 해석과 설명 보강을 반영해 검토 조건을 정리했습니다."
        : "규칙 해석을 바탕으로 검토 조건을 정리했습니다."
    );
    renderAppliedConditionSummary(response.effectiveFilters || filters, {
      forceVisible: hasFilterOverride,
    });
    syncCandidatePanels();
    $("resultsSection").classList.remove("hidden");
    await renderMap();
  } catch (error) {
    renderConditionCards([], `검색 실패: ${error.message}`, {
      open: true,
      emptyText: "검색 요청을 완료하지 못했습니다. 입력 조건과 서버 상태를 다시 확인해주세요.",
    });
  }
}

async function init() {
  const [options, overview, actualSupply] = await Promise.all([
    fetchJSON("/api/site-review/options"),
    fetchJSON("/api/site-review/map-overview"),
    fetchJSON("/api/site-review/actual-supply"),
  ]);

  state.options = options;
  state.overview = overview;
  state.actualSupply = actualSupply;

  renderOptions(options);
  applyFiltersToForm(FILTER_DEFAULTS);
  renderAppliedConditionSummary(null);
  renderIdleCandidateState();
  renderDetail(null);
  $("resultsSection").classList.remove("hidden");
  await renderMap();
}

$("aiExploreForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  await runExplore();
});

$("advancedFilters").addEventListener("submit", (event) => {
  event.preventDefault();
});

$("filterDrawerOpen").addEventListener("click", () => {
  setFilterDrawerOpen(true);
});

$("filterDrawerClose").addEventListener("click", () => {
  setFilterDrawerOpen(false);
});

$("filterDrawerBackdrop").addEventListener("click", () => {
  setFilterDrawerOpen(false);
});

$("filterResetButton").addEventListener("click", async () => {
  applyFiltersToForm(FILTER_DEFAULTS);
  setFilterDrawerOpen(false);
  const query = $("aiQuery").value.trim() || state.lastQuery;
  const shouldSearch = Boolean(query);
  renderAppliedConditionSummary(null);
  if (shouldSearch) {
    await runExplore({ queryOverride: query, allowEmptyQuery: false });
  } else {
    await resetToOverviewState();
  }
});

$("filterApplyButton").addEventListener("click", async () => {
  const filters = currentFilters();
  const query = $("aiQuery").value.trim() || state.lastQuery || "";
  const shouldSearch = Boolean(query) || filtersDifferFromDefaults(filters) || Boolean(state.response);
  setFilterDrawerOpen(false);
  renderAppliedConditionSummary(filters, {
    forceVisible: filtersDifferFromDefaults(filters),
  });

  if (shouldSearch) {
    await runExplore({
      queryOverride: query,
      allowEmptyQuery: filtersDifferFromDefaults(filters),
    });
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setFilterDrawerOpen(false);
  }
});

init().catch((error) => {
  renderConditionCards([], `초기화 실패: ${error.message}`, {
    open: true,
    emptyText: "초기 데이터를 불러오지 못했습니다. 서버 실행 상태를 다시 확인해주세요.",
  });
});
