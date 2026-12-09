import { test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import http from "node:http";
import express from "express";
import { createRequire } from "node:module";
import dayjs from "dayjs";

// @ts-ignore
import TestDB from "../mock-testdb";

const require = createRequire(import.meta.url);
const { R } = require("redbean-node");

test("Status page heartbeats expose resolved custom states only", async (t) => {
    const testDb = new TestDB("./data/test-status-page-custom-state");
    let server: http.Server;
    let baseUrl = "";

    t.before(async () => {
        fs.rmSync("./data/test-status-page-custom-state", { recursive: true, force: true });
        await testDb.create();

        const monitor = R.dispense("monitor");
        monitor.name = "public-push";
        monitor.type = "push";
        monitor.push_token = "public-token";
        await R.store(monitor);

        const page = R.dispense("status_page");
        page.slug = "demo";
        page.title = "Demo";
        page.icon = "/icon.svg";
        page.theme = "auto";
        page.published = true;
        await R.store(page);

        const group = R.dispense("group");
        group.name = "g";
        group.public = true;
        group.status_page_id = page.id;
        await R.store(group);

        const link = R.dispense("monitor_group");
        link.monitor_id = monitor.id;
        link.group_id = group.id;
        await R.store(link);

        const flag = R.dispense("custom_state");
        flag.slug = "partial";
        flag.label = "Partial";
        flag.kind = "flag";
        flag.color = "#ffd400";
        flag.color_down = "#ff8800";
        flag.active = true;
        await R.store(flag);

        const metric = R.dispense("custom_state");
        metric.slug = "memory";
        metric.label = "Memory";
        metric.kind = "metric";
        metric.color = "#2f81f7";
        metric.unit = "%";
        metric.thresholds = JSON.stringify([{ gte: 90, color: "#dc3545", label: "Critical", notify: true }]);
        metric.active = true;
        await R.store(metric);

        /**
         * Store one heartbeat of the test monitor
         * @param minutesAgo How old the beat is
         * @param status Heartbeat status
         * @param stateId Custom state id or null
         * @param value Metric value or null
         */
        async function beat(minutesAgo: number, status: number, stateId: number | null, value: number | null) {
            const b = R.dispense("heartbeat");
            b.monitor_id = monitor.id;
            b.status = status;
            b.time = R.isoDateTimeMillis(dayjs.utc().subtract(minutesAgo, "minute"));
            b.msg = "secret message";
            b.ping = 1;
            b.duration = 0;
            b.retries = 0;
            b.downCount = 0;
            b.important = 0;
            b.custom_state_id = stateId;
            b.state_value = value;
            await R.store(b);
        }
        await beat(5, 1, null, null);
        await beat(4, 1, flag.id, null);
        await beat(3, 0, flag.id, null);
        await beat(2, 1, metric.id, 95);
        await beat(1, 1, metric.id, 10);

        const { default: router } = await import("../../server/routers/status-page-router");
        const app = express();
        app.use(router);
        server = app.listen(0, "127.0.0.1");
        await new Promise((resolve) => server.once("listening", resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    t.after(async () => {
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        await testDb.destroy();
    });

    await t.test("beats carry stateColor and stateLabel, and nothing private", async () => {
        const res = await fetch(`${baseUrl}/api/status-page/heartbeat/demo`);
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        const beats = Object.values(body.heartbeatList)[0] as any[];
        assert.strictEqual(beats.length, 5);

        assert.strictEqual(beats[0].stateColor, undefined, "plain beat has no state");
        assert.deepStrictEqual([beats[1].stateColor, beats[1].stateLabel], ["#ffd400", "Partial"]);
        assert.deepStrictEqual([beats[2].stateColor, beats[2].stateLabel], ["#ff8800", "Partial"], "colorDown on DOWN");
        assert.deepStrictEqual([beats[3].stateColor, beats[3].stateLabel], ["#dc3545", "Critical"]);
        assert.deepStrictEqual([beats[4].stateColor, beats[4].stateLabel], ["#2f81f7", "Memory"], "below threshold");

        const raw = JSON.stringify(body);
        for (const secret of ["stateValue", "state_value", "customStateId", "custom_state_id", "secret message"]) {
            assert.ok(!raw.includes(secret), `public payload must not contain ${secret}`);
        }
        assert.ok(!/:95[,}]/.test(raw), "the raw metric value must not be exposed");
    });
});
