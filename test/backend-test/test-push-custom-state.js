process.env.UPTIME_KUMA_HIDE_LOG = ["info_db", "info_server", "info_monitor", "warn_monitor", "debug"].join(",");

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const express = require("express");
const dayjs = require("dayjs");
const { R } = require("redbean-node");
const { Notification } = require("../../server/notification");
const { Prometheus } = require("../../server/prometheus");
const { Settings } = require("../../server/settings");
const { DOWN, UP } = require("../../src/util");
const TestDB = require("../mock-testdb");

dayjs.extend(require("dayjs/plugin/utc"));
dayjs.extend(require("../../server/modules/dayjs/plugin/timezone"));
dayjs.extend(require("dayjs/plugin/customParseFormat"));

const testDb = new TestDB("./data/test-push-custom-state");

describe("Push API custom states", () => {
    const notificationBodies = [];
    let notificationServer;
    let apiServer;
    let baseUrl = "";
    let pushToken = "";
    let monitorID = 0;

    before(async () => {
        await testDb.create();
        Notification.init();
        Prometheus.prototype.update = () => {};
        Prometheus.prototype.remove = () => {};

        notificationServer = http.createServer((request, response) => {
            let body = "";
            request.on("data", (chunk) => (body += chunk));
            request.on("end", () => {
                notificationBodies.push(body);
                response.end("ok");
            });
        });
        notificationServer.listen(0, "127.0.0.1");
        await new Promise((resolve) => notificationServer.once("listening", resolve));
        const notificationPort = notificationServer.address().port;

        const user = R.dispense("user");
        user.username = "push-state-test";
        user.password = "push-state-test";
        user.active = true;
        await R.store(user);

        const monitor = R.dispense("monitor");
        monitor.name = "push-state-test";
        monitor.type = "push";
        monitor.push_token = `push-state-${Date.now()}`;
        monitor.interval = 60;
        monitor.active = true;
        monitor.user_id = user.id;
        monitor.maxretries = 0;
        monitor.resendInterval = 0;
        monitor.upside_down = false;
        await R.store(monitor);
        pushToken = monitor.push_token;
        monitorID = monitor.id;

        const notification = R.dispense("notification");
        notification.name = "push-state-webhook";
        notification.active = true;
        notification.user_id = user.id;
        notification.config = JSON.stringify({
            type: "webhook",
            webhookURL: `http://127.0.0.1:${notificationPort}/notify`,
            webhookContentType: "json",
        });
        await R.store(notification);

        const link = R.dispense("monitor_notification");
        link.monitor_id = monitor.id;
        link.notification_id = notification.id;
        await R.store(link);

        const downBeat = R.dispense("heartbeat");
        downBeat.monitor_id = monitor.id;
        downBeat.status = DOWN;
        downBeat.time = R.isoDateTimeMillis(dayjs.utc().subtract(1, "minute"));
        downBeat.msg = "down";
        downBeat.ping = 1;
        downBeat.duration = 0;
        downBeat.retries = 0;
        downBeat.downCount = 0;
        downBeat.important = 1;
        await R.store(downBeat);

        const partial = R.dispense("custom_state");
        partial.slug = "partial";
        partial.label = "Partial";
        partial.kind = "flag";
        partial.color = "#ffd400";
        partial.notify = true;
        partial.active = true;
        await R.store(partial);

        const memory = R.dispense("custom_state");
        memory.slug = "memory";
        memory.label = "Memory";
        memory.kind = "metric";
        memory.color = "#2f81f7";
        memory.unit = "%";
        memory.notify = false;
        memory.active = true;
        memory.thresholds = JSON.stringify([
            { gte: 75, color: "#f8a306", label: "High", notify: false },
            { gte: 90, color: "#dc3545", label: "Critical", notify: true },
        ]);
        await R.store(memory);

        const upOnly = R.dispense("custom_state");
        upOnly.slug = "uponly";
        upOnly.label = "Up only";
        upOnly.kind = "flag";
        upOnly.color = "#0f0";
        upOnly.allowed_statuses = JSON.stringify([UP]);
        upOnly.active = true;
        await R.store(upOnly);

        const router = require("../../server/routers/api-router");
        const app = express();
        app.use(router);
        apiServer = app.listen(0, "127.0.0.1");
        await new Promise((resolve) => apiServer.once("listening", resolve));
        baseUrl = `http://127.0.0.1:${apiServer.address().port}`;
    });

    after(async () => {
        Settings.stopCacheCleaner();
        apiServer.closeAllConnections();
        await new Promise((resolve) => apiServer.close(resolve));
        await new Promise((resolve) => notificationServer.close(resolve));
        await testDb.destroy();
    });

    /**
     * Push a beat and return the response plus the latest stored heartbeat
     * @param {string} query Query string without the leading question mark
     * @returns {Promise<object>} Response, body and latest heartbeat bean
     */
    async function push(query) {
        const response = await fetch(`${baseUrl}/api/push/${pushToken}?${query}`);
        const body = await response.json();
        const latest = await R.findOne("heartbeat", " id = (select MAX(id) from heartbeat where monitor_id = ?)", [
            monitorID,
        ]);
        return { response, body, latest };
    }

    test("invalid pushes are rejected and store nothing", async () => {
        const before = await R.count("heartbeat", " monitor_id = ? ", [monitorID]);

        for (const query of [
            "status=up&state=nope",
            "status=up&state=memory",
            "status=up&state=memory&value=abc",
            "status=down&state=uponly",
        ]) {
            const { response, body } = await push(query);
            assert.strictEqual(response.status, 404, query);
            assert.strictEqual(body.ok, false, query);
        }

        assert.strictEqual(await R.count("heartbeat", " monitor_id = ? ", [monitorID]), before);
        assert.strictEqual(notificationBodies.length, 0);
    });

    test("plain UP after DOWN notifies once (baseline)", async () => {
        const { latest } = await push("status=up&msg=ok");
        assert.strictEqual(latest.status, UP);
        assert.strictEqual(latest.custom_state_id, null);
        assert.strictEqual(notificationBodies.length, 1);
    });

    test("entering a notifying flag state on UP stores it and notifies", async () => {
        const { response, latest } = await push("status=up&state=partial");
        assert.strictEqual(response.status, 200);
        assert.strictEqual(latest.status, UP, "state must not change the status");
        assert.ok(latest.custom_state_id);
        assert.strictEqual(latest.important, 1);
        assert.strictEqual(notificationBodies.length, 2);
        assert.match(notificationBodies[1], /Partial/);
    });

    test("repeating the same state does not notify again", async () => {
        await push("status=up&state=partial");
        assert.strictEqual(notificationBodies.length, 2);
    });

    test("heartbeat JSON exposes the state fields", async () => {
        const { latest } = await push("status=up&state=partial");
        const json = latest.toJSON();
        assert.strictEqual(json.customStateId, latest.custom_state_id);
        assert.strictEqual(json.stateValue, null);
        assert.strictEqual(json.stateLevel, null);
    });

    test("leaving the flag state notifies and clears the state", async () => {
        const { latest } = await push("status=up");
        assert.strictEqual(latest.custom_state_id, null);
        assert.strictEqual(notificationBodies.length, 3);
    });

    test("metric: sub-threshold, non-notifying and notifying levels", async () => {
        let r = await push("status=up&state=memory&value=50");
        assert.strictEqual(r.latest.state_value, 50);
        assert.strictEqual(r.latest.state_level, null);
        assert.strictEqual(notificationBodies.length, 3, "entering the metric below any threshold is quiet");

        r = await push("status=up&state=memory&value=80");
        assert.strictEqual(r.latest.state_level, 0);
        assert.strictEqual(r.latest.toJSON().stateValue, 80);
        assert.strictEqual(notificationBodies.length, 3, "High does not notify");

        r = await push("status=up&state=memory&value=95");
        assert.strictEqual(r.latest.state_level, 1);
        assert.strictEqual(notificationBodies.length, 4, "Critical notifies");
        assert.match(notificationBodies[3], /Critical/);

        r = await push("status=up&state=memory&value=60");
        assert.strictEqual(r.latest.state_level, null);
        assert.strictEqual(notificationBodies.length, 5, "leaving Critical sends a recovery notice");
    });

    test("a DOWN push keeps DOWN and carries the state", async () => {
        const { latest } = await push("status=down&state=partial");
        assert.strictEqual(latest.status, DOWN);
        assert.ok(latest.custom_state_id);
    });
});
