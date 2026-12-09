import { test } from "node:test";
import assert from "node:assert";
import { createRequire } from "node:module";
// @ts-ignore
import TestDB from "../mock-testdb";

const require = createRequire(import.meta.url);
const { R } = require("redbean-node");

test("Custom state socket handler", async (t) => {
    const testDb = new TestDB("./data/test-custom-state-socket");
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    const socket = {
        session: { user: { id: "1" } },
        on: (event: string, fn: (...args: unknown[]) => void) => {
            handlers[event] = fn;
        },
    };

    t.before(async () => {
        await testDb.create();
        const { customStateSocketHandler } = require("../../server/socket-handlers/custom-state-socket-handler");
        customStateSocketHandler(socket);
    });
    t.after(async () => {
        await testDb.destroy();
    });

    /**
     * Invoke a registered socket event and return its callback payload
     * @param event Event name
     * @param args Event arguments
     * @returns Callback payload
     */
    function call(event: string, ...args: unknown[]): Promise<any> {
        return new Promise((resolve) => handlers[event](...args, resolve));
    }

    const flag = { slug: "partial", label: "Partial", kind: "flag", color: "#ffd400", notify: true };
    let id = 0;

    await t.test("rejects when not logged in", async () => {
        const anon = { session: undefined, on: socket.on };
        const { customStateSocketHandler } = require("../../server/socket-handlers/custom-state-socket-handler");
        customStateSocketHandler(anon);
        const res = await call("getCustomStates");
        assert.strictEqual(res.ok, false);
        customStateSocketHandler(socket);
    });

    await t.test("add, list and round-trip a metric state", async () => {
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
            res.customStates.map((s: any) => s.slug),
            ["partial", "memory"]
        );
    });

    await t.test("duplicate slug and invalid input are rejected", async () => {
        assert.strictEqual((await call("addCustomState", flag)).ok, false);
        assert.strictEqual((await call("addCustomState", { ...flag, slug: "BAD" })).ok, false);
    });

    await t.test("edit keeps own slug, rejects another's, 404s unknown", async () => {
        let res = await call("editCustomState", { ...flag, id, label: "Partially up" });
        assert.strictEqual(res.ok, true, res.msg);
        assert.strictEqual(res.customState.label, "Partially up");

        res = await call("editCustomState", { ...flag, id, slug: "memory" });
        assert.strictEqual(res.ok, false);

        res = await call("editCustomState", { ...flag, id: 9999 });
        assert.strictEqual(res.ok, false);
    });

    await t.test("delete clears references on heartbeats but keeps them", async () => {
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
