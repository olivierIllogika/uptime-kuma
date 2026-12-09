/**
 * Pure helpers for custom states (overlay metadata on heartbeats).
 * A state never changes heartbeat.status.
 */

const SLUG_REGEX = /^[a-z0-9_-]{1,32}$/;
const MAX_THRESHOLDS = 10;

/**
 * Normalise and validate thresholds, sorted ascending by gte
 * @param {any} thresholds Raw thresholds array
 * @returns {object[]} Sorted thresholds
 * @throws {Error} When invalid
 */
function normalizeThresholds(thresholds) {
    if (thresholds == null) {
        return [];
    }
    if (!Array.isArray(thresholds) || thresholds.length > MAX_THRESHOLDS) {
        throw new Error(`thresholds must be an array of at most ${MAX_THRESHOLDS} items`);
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

/**
 * Find the highest matching threshold level
 * @param {object[]} thresholds Thresholds (any order)
 * @param {number} value Metric value
 * @returns {{level: number|null, threshold: object|null}} Level is the index in ascending order
 */
function evaluateThreshold(thresholds, value) {
    const sorted = normalizeThresholds(thresholds);
    for (let i = sorted.length - 1; i >= 0; i--) {
        if (value >= sorted[i].gte) {
            return { level: i, threshold: sorted[i] };
        }
    }
    return { level: null, threshold: null };
}

/**
 * Validate a push request against a state and compute what to store on the heartbeat
 * @param {object} state Plain state (CustomState#toJSON shape)
 * @param {number} status Heartbeat status (0..3)
 * @param {string|undefined} rawValue Raw value query param
 * @returns {{customStateId: number, stateValue: number|null, stateLevel: number|null}} Fields to store
 * @throws {Error} When the push is invalid for this state
 */
function resolvePush(state, status, rawValue) {
    if (!state || !state.active) {
        throw new Error("Unknown or inactive custom state.");
    }
    if (Array.isArray(state.allowedStatuses) && !state.allowedStatuses.includes(status)) {
        throw new Error("This custom state is not allowed with the resulting status.");
    }
    if (state.kind !== "metric") {
        return { customStateId: state.id, stateValue: null, stateLevel: null };
    }
    const value = typeof rawValue === "string" && rawValue.trim() !== "" ? Number(rawValue) : NaN;
    if (!Number.isFinite(value)) {
        throw new Error("This custom state requires a numeric value.");
    }
    const { level } = evaluateThreshold(state.thresholds, value);
    return { customStateId: state.id, stateValue: value, stateLevel: level };
}

/**
 * Display info for a beat: color and label from its state, or null for the default status look
 * @param {object|null} state Plain state
 * @param {number} status Heartbeat status
 * @param {number|null} value Metric value
 * @returns {{color: string, label: string}|null} Display info
 */
function resolveDisplay(state, status, value) {
    if (!state) {
        return null;
    }
    if (state.kind === "metric" && value != null) {
        const { threshold } = evaluateThreshold(state.thresholds, value);
        return {
            color: threshold?.color || state.color,
            label: threshold?.label || state.label,
        };
    }
    return {
        color: status === 0 && state.colorDown ? state.colorDown : state.color,
        label: state.label,
    };
}

/**
 * Compare previous and current beat state fields
 * @param {object|null} prev Previous beat {customStateId, stateLevel}
 * @param {object} cur Current beat {customStateId, stateLevel}
 * @returns {boolean} True if the state (or metric level) changed
 */
function stateChanged(prev, cur) {
    const prevId = prev?.customStateId ?? null;
    const curId = cur?.customStateId ?? null;
    if (prevId !== curId) {
        return true;
    }
    if (curId === null) {
        return false;
    }
    return (prev?.stateLevel ?? null) !== (cur?.stateLevel ?? null);
}

/**
 * Should the state change trigger a notification?
 * Flag: entered or left state has notify. Metric: entered level has notify,
 * or the level left had notify (recovery notice).
 * @param {object|null} prevState Plain previous state
 * @param {object|null} prev Previous beat {customStateId, stateLevel}
 * @param {object|null} curState Plain current state
 * @param {object} cur Current beat {customStateId, stateLevel}
 * @returns {boolean} True if a notification should be sent
 */
function stateNotifies(prevState, prev, curState, cur) {
    if (!stateChanged(prev, cur)) {
        return false;
    }
    const levelNotifies = (state, beat) => {
        if (!state) {
            return false;
        }
        if (state.kind === "metric") {
            if (beat?.stateLevel == null) {
                return false;
            }
            const sorted = normalizeThresholds(state.thresholds);
            return !!sorted[beat.stateLevel]?.notify;
        }
        return !!state.notify;
    };
    return levelNotifies(curState, cur) || levelNotifies(prevState, prev);
}

module.exports = {
    SLUG_REGEX,
    MAX_THRESHOLDS,
    normalizeThresholds,
    evaluateThreshold,
    resolvePush,
    resolveDisplay,
    stateChanged,
    stateNotifies,
};
