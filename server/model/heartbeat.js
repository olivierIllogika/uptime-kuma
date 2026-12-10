const { BeanModel } = require("redbean-node/dist/bean-model");
const zlib = require("node:zlib");
const { promisify } = require("node:util");
const { resolveDisplay } = require("../../src/custom-state");
const brotliDecompress = promisify(zlib.brotliDecompress);

/**
 * status:
 *      0 = DOWN
 *      1 = UP
 *      2 = PENDING
 *      3 = MAINTENANCE
 */
class Heartbeat extends BeanModel {
    /**
     * Return an object that ready to parse to JSON for public
     * Only show necessary data to public
     * @param {Record<number, object>|null} stateById Custom state definitions keyed by id
     * @returns {object} Object ready to parse
     */
    toPublicJSON(stateById = null) {
        const json = {
            status: this.status,
            time: this.time,
            msg: "", // Hide for public
            ping: this.ping,
        };

        // Only the resolved color and label are public, never the raw metric value
        const state = this.custom_state_id && stateById ? stateById[this.custom_state_id] : null;
        const display = resolveDisplay(state, this.status, this.state_value);
        if (display) {
            json.stateColor = display.color;
            json.stateLabel = display.label;
        }
        return json;
    }

    /**
     * Return an object that ready to parse to JSON
     * @returns {object} Object ready to parse
     */
    toJSON() {
        return {
            monitorID: this._monitorId,
            status: this._status,
            time: this._time,
            msg: this._msg,
            ping: this._ping,
            important: this._important,
            duration: this._duration,
            retries: this._retries,
            response: this._response,
            customStateId: this._customStateId ?? null,
            stateValue: this._stateValue ?? null,
            stateLevel: this._stateLevel ?? null,
        };
    }

    /**
     * Return an object that ready to parse to JSON
     * @param {{ decodeResponse?: boolean }} opts Options for JSON serialization
     * @returns {Promise<object>} Object ready to parse
     */
    async toJSONAsync(opts) {
        return {
            monitorID: this._monitorId,
            status: this._status,
            time: this._time,
            msg: this._msg,
            ping: this._ping,
            important: this._important,
            duration: this._duration,
            retries: this._retries,
            response: opts?.decodeResponse ? await Heartbeat.decodeResponseValue(this._response) : undefined,
            customStateId: this._customStateId ?? null,
            stateValue: this._stateValue ?? null,
            stateLevel: this._stateLevel ?? null,
        };
    }

    /**
     * Decode compressed response payload stored in database.
     * @param {string|null} response Encoded response payload.
     * @returns {string|null} Decoded response payload.
     */
    static async decodeResponseValue(response) {
        if (!response) {
            return response;
        }

        try {
            // Offload brotli decode from main event loop to libuv thread pool
            return (await brotliDecompress(Buffer.from(response, "base64"))).toString("utf8");
        } catch (error) {
            return response;
        }
    }
}

module.exports = Heartbeat;
