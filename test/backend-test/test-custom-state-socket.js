process.env.UPTIME_KUMA_HIDE_LOG = ["info_db", "info_server", "info_monitor", "warn_monitor", "debug"].join(",");

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const { R } = require("redbean-node");
const { Settings } = require("../../server/settings");
const TestDB = require("../mock-testdb");
const { customStateSocketHandler } = require("../../server/socket-handlers/custom-state-socket-handler");

const testDb = new TestDB("./data/test-custom-state-socket");

describe("Custom state socket handler", () => {
    const handlers = {};
    const socket = {
        userID: 1,
        on: (event, fn) => {
            handlers[event] = fn;
        },
    };

    before(async () => {
        await testDb.create();
        customStateSocketHandler(socket);
    });
    after(async () => {
        Settings.stopCacheCleaner();
        await testDb.destroy();
    });

    /**
     * Invoke a registered socket event and return its callback payload
     * @param {string} event Event name
     * @param {...any} args Event arguments
     * @returns {Promise<object>} Callback payload
     */
    function call(event, ...args) {
        return new Promise((resolve) => handlers[event](...args, resolve));
    }

    const flag = { slug: "partial", label: "Partial", kind: "flag", color: "#ffd400", notify: true };
    let id = 0;

    test("rejects when not logged in", async () => {
        const anon = { userID: undefined, on: socket.on };
        customStateSocketHandler(anon);
        const res = await call("getCustomStates");
        assert.strictEqual(res.ok, false);
        customStateSocketHandler(socket);
    });

    test("add, list and round-trip a metric state", async () => {
        let res = await call("addCustomState", flag);
        assert.strictEqual(res.ok, true, res.msg);
        id = res.customState.id;

        res = await call("addCustomState", {
            slug: "memory",
            label: "Memory",
            kind: "metric",
            color: "#2f81f7",
            unit: "%",
            colorDown: "#f00",
            allowedStatuses: [1, 0],
            thresholds: [{ gte: 90, color: "#f00", notify: true }],
        });
        assert.strictEqual(res.ok, true, res.msg);
        assert.strictEqual(res.customState.colorDown, "#f00");
        assert.deepStrictEqual(res.customState.allowedStatuses, [1, 0]);
        assert.strictEqual(res.customState.thresholds[0].gte, 90);

        res = await call("getCustomStates");
        assert.deepStrictEqual(
            res.customStates.map((s) => s.slug),
            ["partial", "memory"]
        );
    });

    test("duplicate slug and invalid input are rejected", async () => {
        assert.strictEqual((await call("addCustomState", flag)).ok, false);
        assert.strictEqual((await call("addCustomState", { ...flag, slug: "BAD" })).ok, false);
    });

    test("edit keeps own slug, rejects another's, 404s unknown", async () => {
        let res = await call("editCustomState", { ...flag, id, label: "Partially up" });
        assert.strictEqual(res.ok, true, res.msg);
        assert.strictEqual(res.customState.label, "Partially up");

        res = await call("editCustomState", { ...flag, id, slug: "memory" });
        assert.strictEqual(res.ok, false);

        res = await call("editCustomState", { ...flag, id: 9999 });
        assert.strictEqual(res.ok, false);
    });

    test("delete clears references on heartbeats but keeps them", async () => {
        const monitor = R.dispense("monitor");
        monitor.name = "m";
        monitor.type = "push";
        await R.store(monitor);
        const beat = R.dispense("heartbeat");
        beat.monitor_id = monitor.id;
        beat.status = 1;
        beat.time = R.isoDateTimeMillis(new Date().toISOString());
        beat.custom_state_id = id;
        beat.state_value = 5;
        await R.store(beat);

        const res = await call("deleteCustomState", id);
        assert.strictEqual(res.ok, true);

        const after = await R.findOne("heartbeat", " id = ? ", [beat.id]);
        assert.ok(after, "heartbeat is kept");
        assert.strictEqual(after.custom_state_id, null);
        assert.strictEqual(after.state_value, null);
        assert.strictEqual(await R.findOne("custom_state", " id = ? ", [id]), null);
    });
});
