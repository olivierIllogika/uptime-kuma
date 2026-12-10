"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_THRESHOLDS = void 0;
exports.normalizeThresholds = normalizeThresholds;
exports.evaluateThreshold = evaluateThreshold;
exports.resolveDisplay = resolveDisplay;
exports.stateChanged = stateChanged;
exports.beatStateFields = beatStateFields;
exports.beatCustomDisplay = beatCustomDisplay;
exports.MAX_THRESHOLDS = 10;
function normalizeThresholds(thresholds) {
    if (thresholds == null) {
        return [];
    }
    if (!Array.isArray(thresholds) || thresholds.length > exports.MAX_THRESHOLDS) {
        throw new Error(`thresholds must be an array of at most ${exports.MAX_THRESHOLDS} items`);
    }
    const seen = new Set();
    for (const t of thresholds) {
        if (!t || typeof t.gte !== "number" || !Number.isFinite(t.gte)) {
            throw new Error("each threshold needs a numeric gte");
        }
        if (seen.has(t.gte)) {
            throw new Error("duplicate threshold gte");
        }
        seen.add(t.gte);
    }
    return [...thresholds].sort((a, b) => a.gte - b.gte);
}
function evaluateThreshold(thresholds, value) {
    const sorted = normalizeThresholds(thresholds);
    for (let i = sorted.length - 1; i >= 0; i--) {
        if (value >= sorted[i].gte) {
            return { level: i, threshold: sorted[i] };
        }
    }
    return { level: null, threshold: null };
}
function resolveDisplay(state, status, value) {
    if (!state) {
        return null;
    }
    if (state.kind === "metric" && value != null) {
        const { threshold } = evaluateThreshold(state.thresholds, value);
        return {
            color: (threshold === null || threshold === void 0 ? void 0 : threshold.color) || state.color,
            label: (threshold === null || threshold === void 0 ? void 0 : threshold.label) || state.label,
        };
    }
    return {
        color: status === 0 && state.colorDown ? state.colorDown : state.color,
        label: state.label,
    };
}
function stateChanged(prev, cur) {
    var _a, _b, _c, _d;
    const prevId = (_a = prev === null || prev === void 0 ? void 0 : prev.customStateId) !== null && _a !== void 0 ? _a : null;
    const curId = (_b = cur === null || cur === void 0 ? void 0 : cur.customStateId) !== null && _b !== void 0 ? _b : null;
    if (prevId !== curId) {
        return true;
    }
    if (curId === null) {
        return false;
    }
    return ((_c = prev === null || prev === void 0 ? void 0 : prev.stateLevel) !== null && _c !== void 0 ? _c : null) !== ((_d = cur === null || cur === void 0 ? void 0 : cur.stateLevel) !== null && _d !== void 0 ? _d : null);
}
function beatStateFields(beat) {
    var _a, _b, _c, _d;
    if (!beat || typeof beat !== "object") {
        return { id: null, value: null };
    }
    return {
        id: (_b = (_a = beat.customStateId) !== null && _a !== void 0 ? _a : beat.custom_state_id) !== null && _b !== void 0 ? _b : null,
        value: (_d = (_c = beat.stateValue) !== null && _c !== void 0 ? _c : beat.state_value) !== null && _d !== void 0 ? _d : null,
    };
}
function beatCustomDisplay(beat, stateMap) {
    if (!beat || typeof beat !== "object") {
        return null;
    }
    if (beat.stateColor && beat.stateLabel) {
        return { color: beat.stateColor, label: beat.stateLabel, valueText: "" };
    }
    const { id, value } = beatStateFields(beat);
    const state = id ? stateMap === null || stateMap === void 0 ? void 0 : stateMap[id] : null;
    const display = resolveDisplay(state, Number(beat.status), value);
    if (!state || !display) {
        return null;
    }
    return {
        color: display.color,
        label: display.label,
        valueText: value != null ? `${value}${state.unit || ""}` : "",
    };
}
