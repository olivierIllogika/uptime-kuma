/**
 * Custom state logic shared by the server and the dashboard.
 * A custom state is an overlay on a heartbeat and never changes its status.
 */

export const MAX_THRESHOLDS = 10;

export interface Threshold {
    gte: number;
    color?: string;
    label?: string;
    notify?: boolean;
}

export interface CustomStateDef {
    id: number;
    slug: string;
    label: string;
    kind: "flag" | "metric";
    color: string;
    colorDown?: string | null;
    notify?: boolean;
    allowedStatuses?: number[] | null;
    unit?: string | null;
    thresholds?: Threshold[] | null;
    active?: boolean;
}

export interface BeatStateFields {
    customStateId?: number | null;
    stateLevel?: number | null;
}

/**
 * Normalise and validate thresholds, sorted ascending by gte
 * @param thresholds Raw thresholds array
 * @returns Sorted thresholds
 * @throws Error when invalid
 */
export function normalizeThresholds(thresholds: unknown): Threshold[] {
    if (thresholds == null) {
        return [];
    }
    if (!Array.isArray(thresholds) || thresholds.length > MAX_THRESHOLDS) {
        throw new Error(`thresholds must be an array of at most ${MAX_THRESHOLDS} items`);
    }
    const seen = new Set<number>();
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
 * @param thresholds Thresholds (any order)
 * @param value Metric value
 * @returns Level is the index in ascending order, null when nothing matches
 */
export function evaluateThreshold(
    thresholds: unknown,
    value: number
): { level: number | null; threshold: Threshold | null } {
    const sorted = normalizeThresholds(thresholds);
    for (let i = sorted.length - 1; i >= 0; i--) {
        if (value >= sorted[i].gte) {
            return { level: i, threshold: sorted[i] };
        }
    }
    return { level: null, threshold: null };
}

/**
 * Display info for a beat: color and label from its state, or null for the default status look
 * @param state Plain state definition
 * @param status Heartbeat status
 * @param value Metric value
 * @returns Display info, or null when there is no state
 */
export function resolveDisplay(
    state: CustomStateDef | null | undefined,
    status: number,
    value?: number | null
): { color: string; label: string } | null {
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
 * @param prev Previous beat fields
 * @param cur Current beat fields
 * @returns True if the state (or metric level) changed
 */
export function stateChanged(prev: BeatStateFields | null | undefined, cur: BeatStateFields): boolean {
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
 * Read the custom state fields of a beat. Live beats are camelCase (toJSON) while
 * history rows are raw database rows (snake_case), so accept both.
 * @param beat Heartbeat object
 * @returns State id and metric value, id is null when the beat has no state
 */
export function beatStateFields(beat: any): { id: number | null; value: number | null } {
    if (!beat || typeof beat !== "object") {
        return { id: null, value: null };
    }
    return {
        id: beat.customStateId ?? beat.custom_state_id ?? null,
        value: beat.stateValue ?? beat.state_value ?? null,
    };
}

export interface BeatCustomDisplay {
    color: string;
    label: string;
    /** Metric value with unit, e.g. "95%". Empty for flags and for public beats (value stays private). */
    valueText: string;
}

/**
 * Resolve how a beat should look because of its custom state, for the dashboard and public status pages.
 * Public beats arrive pre-resolved by the server (stateColor/stateLabel, no raw value);
 * dashboard beats carry a state id that is looked up in the definitions map.
 * @param beat Heartbeat object (live camelCase or raw row)
 * @param stateMap Custom state definitions keyed by id
 * @returns Display info, or null when the beat has no state
 */
export function beatCustomDisplay(
    beat: any,
    stateMap: Record<number, CustomStateDef> | null | undefined
): BeatCustomDisplay | null {
    if (!beat || typeof beat !== "object") {
        return null;
    }
    if (beat.stateColor && beat.stateLabel) {
        return { color: beat.stateColor, label: beat.stateLabel, valueText: "" };
    }
    const { id, value } = beatStateFields(beat);
    const state = id ? stateMap?.[id] : null;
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
