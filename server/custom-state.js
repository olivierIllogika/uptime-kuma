/**
 * Pure helpers for custom states (overlay metadata on heartbeats).
 * A state never changes heartbeat.status.
 */

const {
    MAX_THRESHOLDS,
    normalizeThresholds,
    evaluateThreshold,
    resolveDisplay,
    stateChanged,
} = require("../src/custom-state");

const SLUG_REGEX = /^[a-z0-9_-]{1,32}$/;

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

const COLOR_REGEX = /^#[0-9a-fA-F]{3,8}$/;

/**
 * Validate a custom state definition from the client and map it to column values
 * @param {object} input Definition as sent by the client (camelCase)
 * @returns {object} Column values for the custom_state table
 * @throws {Error} When invalid
 */
function validateDefinition(input) {
    if (!input || typeof input !== "object") {
        throw new Error("Invalid custom state.");
    }
    const slug = String(input.slug ?? "");
    if (!SLUG_REGEX.test(slug)) {
        throw new Error("Slug must match [a-z0-9_-] and be 1-32 characters.");
    }
    const label = String(input.label ?? "").trim();
    if (label === "" || label.length > 64) {
        throw new Error("Label is required (max 64 characters).");
    }
    const kind = input.kind;
    if (kind !== "flag" && kind !== "metric") {
        throw new Error("Kind must be flag or metric.");
    }
    if (!COLOR_REGEX.test(String(input.color ?? ""))) {
        throw new Error("Color must be a hex color.");
    }
    if (input.colorDown && !COLOR_REGEX.test(String(input.colorDown))) {
        throw new Error("Color (down) must be a hex color.");
    }

    let allowedStatuses = null;
    if (input.allowedStatuses != null) {
        if (!Array.isArray(input.allowedStatuses) || !input.allowedStatuses.every((x) => [0, 1, 2, 3].includes(x))) {
            throw new Error("Allowed statuses must be an array of 0-3.");
        }
        allowedStatuses = JSON.stringify(input.allowedStatuses);
    }

    let thresholds = null;
    let unit = null;
    if (kind === "metric") {
        const sorted = normalizeThresholds(input.thresholds);
        for (const t of sorted) {
            if (!COLOR_REGEX.test(String(t.color ?? ""))) {
                throw new Error("Each threshold needs a hex color.");
            }
        }
        thresholds = JSON.stringify(sorted);
        unit = input.unit ? String(input.unit).slice(0, 16) : null;
    }

    return {
        slug,
        label,
        kind,
        color: input.color,
        color_down: input.colorDown || null,
        notify: !!input.notify,
        allowed_statuses: allowedStatuses,
        unit,
        thresholds,
        active: input.active !== false,
    };
}

module.exports = {
    SLUG_REGEX,
    validateDefinition,
    MAX_THRESHOLDS,
    normalizeThresholds,
    evaluateThreshold,
    resolvePush,
    resolveDisplay,
    stateChanged,
    stateNotifies,
};
