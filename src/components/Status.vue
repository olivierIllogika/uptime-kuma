<template>
    <span class="badge rounded-pill" :class="custom ? '' : 'bg-' + color" :style="customStyle" :title="text">
        {{ displayText }}
    </span>
</template>

<script>
import { beatCustomDisplay } from "../custom-state.ts";

export default {
    props: {
        /** Current status of monitor */
        status: {
            type: Number,
            default: 0,
        },
        /** Heartbeat carrying an optional custom state (label and color override) */
        beat: {
            type: Object,
            default: null,
        },
    },

    computed: {
        custom() {
            return this.beat ? beatCustomDisplay(this.beat, this.$root.customStateMap) : null;
        },

        customStyle() {
            return this.custom ? { backgroundColor: this.custom.color, color: "#fff" } : null;
        },

        displayText() {
            if (!this.custom) {
                return this.text;
            }
            const state = this.custom.valueText ? `${this.custom.label} ${this.custom.valueText}` : this.custom.label;
            return `${this.text} · ${state}`;
        },

        color() {
            if (this.status === 0) {
                return "danger";
            }

            if (this.status === 1) {
                return "primary";
            }

            if (this.status === 2) {
                return "warning";
            }

            if (this.status === 3) {
                return "maintenance";
            }

            return "secondary";
        },

        text() {
            if (this.status === 0) {
                return this.$t("Down");
            }

            if (this.status === 1) {
                return this.$t("Up");
            }

            if (this.status === 2) {
                return this.$t("Pending");
            }

            if (this.status === 3) {
                return this.$t("statusMaintenance");
            }

            return this.$t("Unknown");
        },
    },
};
</script>

<style scoped>
span {
    min-width: 64px;
}
</style>
