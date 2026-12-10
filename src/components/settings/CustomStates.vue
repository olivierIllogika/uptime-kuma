<template>
    <div class="my-4">
        <div class="mx-0 mx-lg-4 pt-1 mb-2">
            <button class="btn btn-primary" @click.stop="openAdd">
                <font-awesome-icon icon="plus" />
                {{ $t("Add Custom State") }}
            </button>
        </div>
        <p class="mx-0 mx-lg-4 text-muted">{{ $t("customStatesDescription") }}</p>

        <div class="custom-states-list my-3">
            <div
                v-for="state in $root.customStateList"
                :key="state.id"
                class="d-flex align-items-center mx-0 mx-lg-4 py-2 custom-states-row"
                @click="openEdit(state)"
            >
                <span class="state-dot me-3" :style="{ backgroundColor: state.color }"></span>
                <div class="flex-grow-1 overflow-hidden pe-3">
                    <strong>{{ state.label }}</strong>
                    <code class="ms-2">{{ state.slug }}</code>
                    <span class="badge bg-secondary ms-2">{{ $t(state.kind === "metric" ? "Metric" : "Flag") }}</span>
                    <span v-if="!state.active" class="badge bg-warning ms-1">{{ $t("Inactive") }}</span>
                </div>
                <button
                    type="button"
                    class="btn btn-outline-danger ms-2 py-1"
                    :disabled="processing"
                    @click.stop="confirmDelete(state)"
                >
                    <font-awesome-icon icon="trash" />
                </button>
            </div>
            <p v-if="$root.customStateList.length === 0" class="mx-0 mx-lg-4 text-muted">
                {{ $t("No custom states yet.") }}
            </p>
        </div>

        <form @submit.prevent="save">
            <div ref="modal" class="modal fade" tabindex="-1" data-bs-backdrop="static">
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">
                                {{ form.id ? $t("Edit Custom State") : $t("Add Custom State") }}
                            </h5>
                            <button
                                type="button"
                                class="btn-close"
                                data-bs-dismiss="modal"
                                :aria-label="$t('Close')"
                            />
                        </div>
                        <div class="modal-body">
                            <div class="row">
                                <div class="col-md-6 mb-3">
                                    <label for="cs-label" class="form-label">{{ $t("Label") }}</label>
                                    <input id="cs-label" v-model="form.label" class="form-control" required />
                                </div>
                                <div class="col-md-6 mb-3">
                                    <label for="cs-slug" class="form-label">{{ $t("Slug") }}</label>
                                    <input
                                        id="cs-slug"
                                        v-model="form.slug"
                                        class="form-control"
                                        pattern="[a-z0-9_\-]{1,32}"
                                        required
                                    />
                                    <div class="form-text">{{ $t("customStateSlugHelp") }}</div>
                                </div>
                            </div>

                            <div class="row">
                                <div class="col-md-4 mb-3">
                                    <label for="cs-kind" class="form-label">{{ $t("Kind") }}</label>
                                    <select id="cs-kind" v-model="form.kind" class="form-select">
                                        <option value="flag">{{ $t("Flag") }}</option>
                                        <option value="metric">{{ $t("Metric") }}</option>
                                    </select>
                                </div>
                                <div class="col-md-4 mb-3">
                                    <label for="cs-color" class="form-label">{{ $t("color") }}</label>
                                    <input id="cs-color" v-model="form.color" type="color" class="form-control" />
                                </div>
                                <div class="col-md-4 mb-3">
                                    <label for="cs-color-down" class="form-label">{{ $t("Color when down") }}</label>
                                    <div class="d-flex gap-2">
                                        <input
                                            id="cs-color-down"
                                            v-model="form.colorDown"
                                            type="color"
                                            class="form-control"
                                            :disabled="!hasColorDown"
                                        />
                                        <div class="form-check pt-2">
                                            <input
                                                id="cs-color-down-on"
                                                v-model="hasColorDown"
                                                type="checkbox"
                                                class="form-check-input"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div class="row">
                                <div class="col-md-6 mb-3">
                                    <label for="cs-allowed" class="form-label">{{ $t("Allowed with status") }}</label>
                                    <select id="cs-allowed" v-model="allowedChoice" class="form-select">
                                        <option value="any">{{ $t("Any") }}</option>
                                        <option value="up">{{ $t("Up") }}</option>
                                        <option value="down">{{ $t("Down") }}</option>
                                    </select>
                                </div>
                                <div v-if="form.kind === 'metric'" class="col-md-6 mb-3">
                                    <label for="cs-unit" class="form-label">{{ $t("Unit") }}</label>
                                    <input id="cs-unit" v-model="form.unit" class="form-control" maxlength="16" />
                                </div>
                            </div>

                            <div v-if="form.kind === 'flag'" class="form-check mb-3">
                                <input id="cs-notify" v-model="form.notify" type="checkbox" class="form-check-input" />
                                <label for="cs-notify" class="form-check-label">
                                    {{ $t("Notify when entering or leaving this state") }}
                                </label>
                            </div>

                            <div v-else class="mb-3">
                                <label class="form-label">{{ $t("Thresholds") }}</label>
                                <div class="form-text mb-2">{{ $t("customStateThresholdsHelp") }}</div>
                                <div
                                    v-for="(threshold, index) in form.thresholds"
                                    :key="index"
                                    class="d-flex align-items-center gap-2 mb-2"
                                >
                                    <span>≥</span>
                                    <input
                                        v-model.number="threshold.gte"
                                        type="number"
                                        step="any"
                                        class="form-control threshold-value"
                                        required
                                    />
                                    <input
                                        v-model="threshold.color"
                                        type="color"
                                        class="form-control threshold-color"
                                    />
                                    <input
                                        v-model="threshold.label"
                                        class="form-control"
                                        :placeholder="$t('Label')"
                                    />
                                    <div class="form-check text-nowrap">
                                        <input
                                            :id="`cs-th-notify-${index}`"
                                            v-model="threshold.notify"
                                            type="checkbox"
                                            class="form-check-input"
                                        />
                                        <label :for="`cs-th-notify-${index}`" class="form-check-label">
                                            {{ $t("Notify") }}
                                        </label>
                                    </div>
                                    <button
                                        type="button"
                                        class="btn btn-outline-danger btn-sm"
                                        @click="form.thresholds.splice(index, 1)"
                                    >
                                        <font-awesome-icon icon="trash" />
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    class="btn btn-outline-secondary btn-sm"
                                    :disabled="form.thresholds.length >= maxThresholds"
                                    @click="addThreshold"
                                >
                                    <font-awesome-icon icon="plus" /> {{ $t("Add Threshold") }}
                                </button>
                            </div>

                            <div class="form-check">
                                <input id="cs-active" v-model="form.active" type="checkbox" class="form-check-input" />
                                <label for="cs-active" class="form-check-label">{{ $t("Active") }}</label>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <button type="submit" class="btn btn-primary" :disabled="processing">
                                {{ $t("Save") }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </form>

        <Confirm ref="confirmDelete" btn-style="btn-danger" :yes-text="$t('Yes')" :no-text="$t('No')" @yes="remove">
            {{ $t("confirmDeleteCustomStateMsg") }}
        </Confirm>
    </div>
</template>

<script>
import { Modal } from "bootstrap";
import Confirm from "../Confirm.vue";
import { MAX_THRESHOLDS } from "../../custom-state.ts";
import { DOWN, UP } from "../../util.ts";

/**
 * Empty form values for a new state
 * @returns {object} Form model
 */
function emptyForm() {
    return {
        id: null,
        slug: "",
        label: "",
        kind: "flag",
        color: "#ffd400",
        colorDown: "#ff8800", // only saved when the "color when down" box is ticked
        notify: false,
        allowedStatuses: null,
        unit: "",
        thresholds: [],
        active: true,
    };
}

export default {
    components: { Confirm },

    data() {
        return {
            modal: null,
            processing: false,
            form: emptyForm(),
            hasColorDown: false,
            allowedChoice: "any",
            deleting: null,
            maxThresholds: MAX_THRESHOLDS,
        };
    },

    mounted() {
        this.modal = new Modal(this.$refs.modal);
        this.$root.loadCustomStates();
    },

    beforeUnmount() {
        this.modal?.dispose();
    },

    methods: {
        /**
         * Open the dialog for a new state
         * @returns {void}
         */
        openAdd() {
            this.form = emptyForm();
            this.hasColorDown = false;
            this.allowedChoice = "any";
            this.modal.show();
        },

        /**
         * Open the dialog for an existing state
         * @param {object} state State to edit
         * @returns {void}
         */
        openEdit(state) {
            this.form = {
                ...emptyForm(),
                ...JSON.parse(JSON.stringify(state)),
                unit: state.unit || "",
                thresholds: JSON.parse(JSON.stringify(state.thresholds || [])),
            };
            this.hasColorDown = !!state.colorDown;
            if (!this.hasColorDown) {
                this.form.colorDown = state.color;
            }
            const allowed = state.allowedStatuses;
            if (Array.isArray(allowed) && allowed.length === 1) {
                this.allowedChoice = allowed[0] === UP ? "up" : "down";
            } else {
                this.allowedChoice = "any";
            }
            this.modal.show();
        },

        /**
         * Add an empty threshold row
         * @returns {void}
         */
        addThreshold() {
            this.form.thresholds.push({ gte: 0, color: "#f8a306", label: "", notify: false });
        },

        /**
         * Save the form (add or edit)
         * @returns {void}
         */
        save() {
            const payload = {
                ...this.form,
                colorDown: this.hasColorDown ? this.form.colorDown : null,
                allowedStatuses:
                    this.allowedChoice === "up" ? [UP] : this.allowedChoice === "down" ? [DOWN] : null,
                thresholds: this.form.kind === "metric" ? this.form.thresholds : null,
                unit: this.form.kind === "metric" ? this.form.unit : null,
            };
            const event = this.form.id ? "editCustomState" : "addCustomState";

            this.processing = true;
            this.$root.getSocket().emit(event, payload, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
                if (res.ok) {
                    this.modal.hide();
                    this.$root.loadCustomStates();
                }
            });
        },

        /**
         * Ask for confirmation before deleting
         * @param {object} state State to delete
         * @returns {void}
         */
        confirmDelete(state) {
            this.deleting = state;
            this.$refs.confirmDelete.show();
        },

        /**
         * Delete the confirmed state
         * @returns {void}
         */
        remove() {
            this.processing = true;
            this.$root.getSocket().emit("deleteCustomState", this.deleting.id, (res) => {
                this.processing = false;
                this.$root.toastRes(res);
                if (res.ok) {
                    this.$root.loadCustomStates();
                }
            });
        },
    },
};
</script>

<style lang="scss" scoped>
@import "../../assets/vars.scss";

.custom-states-row {
    cursor: pointer;
    border-radius: 0.5rem;
    padding-left: 0.75rem;
    padding-right: 0.75rem;

    &:hover {
        background-color: rgba(128, 128, 128, 0.12);
    }
}

.state-dot {
    width: 1rem;
    height: 1rem;
    border-radius: 50%;
    flex-shrink: 0;
}

.threshold-value {
    max-width: 7rem;
}

.threshold-color {
    max-width: 4rem;
    padding: 0.2rem;
}
</style>
