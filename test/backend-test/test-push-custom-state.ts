import { test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { createRequire } from "node:module";
import dayjs from "dayjs";

// @ts-ignore
import TestDB from "../mock-testdb";
import { UptimeKumaServer } from "../../server/uptime-kuma-server";

const require = createRequire(import.meta.url);
const { R } = require("redbean-node");
const { Notification } = require("../../server/notification");
const { DOWN, UP } = require("../../src/util");

test("Push API custom states", async (t) => {
    const testDb = new TestDB("./data/test-push-custom-state");
    const notificationBodies: string[] = [];
    let notificationServer: http.Server;
    let apiServer: http.Server;
    let baseUrl = "";
    let pushToken = "";
    let monitorID = 0;

    t.before(async () => {
        fs.rmSync("./data/test-push-custom-state", { recursive: true, force: true });
        await testDb.create();
        Notification.init();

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
        const notificationPort = (notificationServer.address() as AddressInfo).port;

        const monitor = R.dispense("monitor");
        monitor.name = "push-state-test";
        monitor.type = "push";
        monitor.push_token = `push-state-${Date.now()}`;
        monitor.interval = 60;
        monitor.active = 1;
        monitor.maxretries = 0;
        monitor.resendInterval = 0;
        monitor.upsideDown = false;
        await R.store(monitor);
        pushToken = monitor.push_token;
        monitorID = monitor.id;

        const notification = R.dispense("notification");
        notification.name = "push-state-webhook";
        notification.active = 1;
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

        const { default: apiRouter } = await import("../../server/routers/api-router");
        const app = express();
        app.set("query parser", UptimeKumaServer.getInstance().app.get("query parser"));
        app.use(apiRouter);
        apiServer = app.listen(0, "127.0.0.1");
        await new Promise((resolve) => apiServer.once("listening", resolve));
        baseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
    });

    t.after(async () => {
        if (apiServer) {
            await new Promise((resolve) => apiServer.close(resolve));
        }
        if (notificationServer) {
            await new Promise((resolve) => notificationServer.close(resolve));
        }
        await testDb.destroy();
    });

    /**
     * Push a beat and return the response plus the latest stored heartbeat
     * @param query Query string without the leading question mark
     * @returns Response and latest heartbeat bean
     */
    async function push(query: string) {
        const response = await fetch(`${baseUrl}/api/push/${pushToken}?${query}`);
        const body = await response.json();
        const latest = await R.findOne("heartbeat", " id = (select MAX(id) from heartbeat where monitor_id = ?)", [
            monitorID,
        ]);
        return { response, body, latest };
    }

    await t.test("invalid pushes are rejected and store nothing", async () => {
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

    await t.test("plain UP after DOWN notifies once (baseline)", async () => {
        const { latest } = await push("status=up&msg=ok");
        assert.strictEqual(latest.status, UP);
        assert.strictEqual(latest.custom_state_id, null);
        assert.strictEqual(notificationBodies.length, 1);
    });

    await t.test("entering a notifying flag state on UP stores it and notifies", async () => {
        const { response, latest } = await push("status=up&state=partial");
        assert.strictEqual(response.status, 200);
        assert.strictEqual(latest.status, UP, "state must not change the status");
        assert.ok(latest.custom_state_id);
        assert.strictEqual(latest.important, 1);
        assert.strictEqual(notificationBodies.length, 2);
        assert.match(notificationBodies[1], /Partial/);
    });

    await t.test("repeating the same state does not notify again", async () => {
        await push("status=up&state=partial");
        assert.strictEqual(notificationBodies.length, 2);
    });

    await t.test("heartbeat JSON exposes the state fields", async () => {
        const { latest } = await push("status=up&state=partial");
        const json = latest.toJSON();
        assert.strictEqual(json.customStateId, latest.custom_state_id);
        assert.strictEqual(json.stateValue, null);
        assert.strictEqual(json.stateLevel, null);
    });

    await t.test("leaving the flag state notifies and clears the state", async () => {
        const { latest } = await push("status=up");
        assert.strictEqual(latest.custom_state_id, null);
        assert.strictEqual(notificationBodies.length, 3);
    });

    await t.test("metric: sub-threshold, non-notifying and notifying levels", async () => {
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

    await t.test("a DOWN push keeps DOWN and carries the state", async () => {
        const { latest } = await push("status=down&state=partial");
        assert.strictEqual(latest.status, DOWN);
        assert.ok(latest.custom_state_id);
    });
});
