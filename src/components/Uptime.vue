<template>
    <span :class="className" :style="customStyle" :title="title">{{ uptime }}</span>
</template>

<script>
import { DOWN, MAINTENANCE, PENDING, UP } from "../util.ts";
import { resolveDisplay, beatStateFields } from "../custom-state";

export default {
    props: {
        /** Monitor this represents */
        monitor: {
            type: Object,
            default: null,
        },
        /** Type of monitor */
        type: {
            type: String,
            default: null,
        },
        /** Is this a pill? */
        pill: {
            type: Boolean,
            default: false,
        },
    },

    computed: {
        uptime() {
            if (this.type === "maintenance") {
                return this.$t("statusMaintenance");
            }

            let key = this.monitor.id + "_" + this.type;

            if (this.$root.uptimeList[key] !== undefined) {
                let result = Math.round(this.$root.uptimeList[key] * 10000) / 100;
                // Only perform sanity check on status page. See louislam/uptime-kuma#2628
                if (this.$route.path.startsWith("/status") && result > 100) {
                    return "100%";
                } else {
                    return result + "%";
                }
            }

            return this.$t("notAvailableShort");
        },

        color() {
            if (this.lastHeartBeat.status === MAINTENANCE) {
                return "maintenance";
            }

            if (this.lastHeartBeat.status === DOWN) {
                return "danger";
            }

            if (this.lastHeartBeat.status === UP) {
                return "primary";
            }

            if (this.lastHeartBeat.status === PENDING) {
                return "warning";
            }

            return "secondary";
        },

        lastHeartBeat() {
            if (this.monitor.id in this.$root.lastHeartbeatList && this.$root.lastHeartbeatList[this.monitor.id]) {
                return this.$root.lastHeartbeatList[this.monitor.id];
            }

            return {
                status: -1,
            };
        },

        /**
         * Color and label of the last beat's custom state, if any
         * @returns {{color: string, label: string}|null} Display info or null
         */
        customDisplay() {
            const beat = this.lastHeartBeat;
            const { id, value } = beatStateFields(beat);
            if (!id) {
                return null;
            }
            return resolveDisplay(this.$root.customStateMap[id], beat.status, value);
        },

        customStyle() {
            if (this.pill && this.customDisplay) {
                return { backgroundColor: this.customDisplay.color, color: "#fff" };
            }
            return null;
        },

        className() {
            if (this.pill) {
                return this.customDisplay ? "badge rounded-pill" : `badge rounded-pill bg-${this.color}`;
            }

            return "";
        },

        title() {
            if (this.customDisplay) {
                return this.customDisplay.label;
            }
            if (this.type === "1y") {
                return this.$t("years", 1);
            }
            if (this.type === "720") {
                return this.$t("days", 30);
            }
            return this.$t("hours", 24);
        },
    },
};
</script>

<style>
.badge {
    min-width: 62px;
}
</style>
