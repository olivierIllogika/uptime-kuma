const { BeanModel } = require("redbean-node/dist/bean-model");

class CustomState extends BeanModel {
    /**
     * Parse a JSON text column, returning fallback on null or invalid JSON
     * @param {string|null} text JSON text
     * @param {any} fallback Value when text is empty or invalid
     * @returns {any} Parsed value
     */
    static parseJSON(text, fallback) {
        if (!text) {
            return fallback;
        }
        try {
            return JSON.parse(text);
        } catch (e) {
            return fallback;
        }
    }

    /**
     * Return an object that ready to parse to JSON
     * @returns {object} Object ready to parse
     */
    toJSON() {
        return {
            id: this._id,
            slug: this._slug,
            label: this._label,
            kind: this._kind,
            color: this._color,
            colorDown: this._colorDown,
            notify: !!this._notify,
            allowedStatuses: CustomState.parseJSON(this._allowedStatuses, null),
            unit: this._unit,
            thresholds: CustomState.parseJSON(this._thresholds, null),
            active: !!this._active,
        };
    }
}

module.exports = CustomState;
