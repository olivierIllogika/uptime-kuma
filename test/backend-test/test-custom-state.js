const { describe, test } = require("node:test");
const assert = require("node:assert");
const cs = require("../../server/custom-state");

const metric = {
    id: 2,
    kind: "metric",
    active: true,
    color: "#00f",
    allowedStatuses: null,
    thresholds: [
        { gte: 90, color: "#dc3545", label: "Critical", notify: true },
        { gte: 75, color: "#f8a306", label: "High", notify: false },
    ],
};
const flag = { id: 1, kind: "flag", active: true, color: "#ff0", colorDown: "#f80", label: "Partial", notify: true };

describe("custom-state thresholds", () => {
    test("evaluates boundaries and unsorted input", () => {
        assert.strictEqual(cs.evaluateThreshold(metric.thresholds, 74.9).level, null);
        assert.strictEqual(cs.evaluateThreshold(metric.thresholds, 75).level, 0);
        assert.strictEqual(cs.evaluateThreshold(metric.thresholds, 89.9).level, 0);
        assert.strictEqual(cs.evaluateThreshold(metric.thresholds, 90).level, 1);
    });
    test("rejects invalid thresholds", () => {
        assert.throws(() => cs.normalizeThresholds([{ gte: 1 }, { gte: 1 }]));
        assert.throws(() => cs.normalizeThresholds([{ gte: "x" }]));
        assert.throws(() => cs.normalizeThresholds(new Array(11).fill({ gte: 1 })));
    });
});

describe("custom-state resolvePush", () => {
    test("flag ignores value", () => {
        assert.deepStrictEqual(cs.resolvePush(flag, 1, "5"), { customStateId: 1, stateValue: null, stateLevel: null });
    });
    test("metric requires numeric value", () => {
        assert.throws(() => cs.resolvePush(metric, 1, undefined));
        assert.throws(() => cs.resolvePush(metric, 1, "abc"));
        assert.deepStrictEqual(cs.resolvePush(metric, 1, "80"), { customStateId: 2, stateValue: 80, stateLevel: 0 });
    });
    test("inactive, unknown and disallowed status are rejected", () => {
        assert.throws(() => cs.resolvePush(null, 1));
        assert.throws(() => cs.resolvePush({ ...flag, active: false }, 1));
        assert.throws(() => cs.resolvePush({ ...flag, allowedStatuses: [1] }, 0));
    });
});

describe("custom-state display", () => {
    test("flag uses colorDown on DOWN", () => {
        assert.strictEqual(cs.resolveDisplay(flag, 1, null).color, "#ff0");
        assert.strictEqual(cs.resolveDisplay(flag, 0, null).color, "#f80");
    });
    test("metric uses threshold colour, falls back to default", () => {
        assert.strictEqual(cs.resolveDisplay(metric, 1, 95).label, "Critical");
        assert.strictEqual(cs.resolveDisplay(metric, 1, 10).color, "#00f");
        assert.strictEqual(cs.resolveDisplay(null, 1, null), null);
    });
});

describe("custom-state notify matrix", () => {
    const beat = (id, level = null) => ({ customStateId: id, stateLevel: level });
    test("flag enter and leave", () => {
        assert.strictEqual(cs.stateNotifies(null, beat(null), flag, beat(1)), true);
        assert.strictEqual(cs.stateNotifies(flag, beat(1), null, beat(null)), true);
        assert.strictEqual(cs.stateNotifies(flag, beat(1), flag, beat(1)), false);
        assert.strictEqual(cs.stateNotifies({ ...flag, notify: false }, beat(1), null, beat(null)), false);
    });
    test("metric level up, down, recover", () => {
        assert.strictEqual(cs.stateNotifies(metric, beat(2, null), metric, beat(2, 0)), false); // High: no notify
        assert.strictEqual(cs.stateNotifies(metric, beat(2, 0), metric, beat(2, 1)), true); // Critical
        assert.strictEqual(cs.stateNotifies(metric, beat(2, 1), metric, beat(2, 0)), true); // left Critical
        assert.strictEqual(cs.stateNotifies(metric, beat(2, 1), metric, beat(2, 1)), false); // unchanged
        assert.strictEqual(cs.stateNotifies(metric, beat(2, 1), null, beat(null)), true); // cleared
    });
});

describe("custom-state validateDefinition", () => {
    const ok = { slug: "partial", label: "Partial", kind: "flag", color: "#ffd400", notify: true };
    test("maps a valid flag to columns", () => {
        const c = cs.validateDefinition(ok);
        assert.strictEqual(c.slug, "partial");
        assert.strictEqual(c.notify, true);
        assert.strictEqual(c.thresholds, null);
        assert.strictEqual(c.active, true);
    });
    test("maps a metric, sorting thresholds", () => {
        const c = cs.validateDefinition({
            ...ok,
            kind: "metric",
            unit: "%",
            thresholds: [
                { gte: 90, color: "#f00" },
                { gte: 75, color: "#fa0" },
            ],
        });
        assert.deepStrictEqual(
            JSON.parse(c.thresholds).map((t) => t.gte),
            [75, 90]
        );
        assert.strictEqual(c.unit, "%");
    });
    test("rejects bad input", () => {
        assert.throws(() => cs.validateDefinition(null));
        assert.throws(() => cs.validateDefinition({ ...ok, slug: "Bad Slug" }));
        assert.throws(() => cs.validateDefinition({ ...ok, label: "  " }));
        assert.throws(() => cs.validateDefinition({ ...ok, kind: "other" }));
        assert.throws(() => cs.validateDefinition({ ...ok, color: "red" }));
        assert.throws(() => cs.validateDefinition({ ...ok, allowedStatuses: [9] }));
        assert.throws(() =>
            cs.validateDefinition({ ...ok, kind: "metric", thresholds: [{ gte: 1, color: "nope" }] })
        );
    });
});
