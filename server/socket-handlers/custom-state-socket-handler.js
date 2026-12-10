const { checkLogin } = require("../util-server");
const { R } = require("redbean-node");
const { validateDefinition } = require("../custom-state");

/**
 * Apply validated column values to a bean
 * @param {import("redbean-node").Bean} bean custom_state bean
 * @param {object} columns Column values from validateDefinition
 * @returns {void}
 */
function applyColumns(bean, columns) {
    for (const [key, value] of Object.entries(columns)) {
        bean[key] = value;
    }
}

/**
 * Check that no other custom state uses the slug
 * @param {string} slug Slug to check
 * @param {number|null} exceptId Id to ignore (when editing)
 * @returns {Promise<void>}
 * @throws {Error} When the slug is taken
 */
async function assertSlugFree(slug, exceptId) {
    const existing = await R.findOne("custom_state", " slug = ? ", [slug]);
    if (existing && existing.id !== exceptId) {
        throw new Error("This slug is already used by another custom state.");
    }
}

/**
 * Handlers for custom states
 * @param {Socket} socket Socket.io instance
 * @returns {void}
 */
module.exports.customStateSocketHandler = (socket) => {
    socket.on("getCustomStates", async (callback) => {
        try {
            checkLogin(socket);
            const list = await R.findAll("custom_state", " ORDER BY id ");
            callback({
                ok: true,
                customStates: list.map((bean) => bean.toJSON()),
            });
        } catch (e) {
            callback({ ok: false, msg: e.message });
        }
    });

    socket.on("addCustomState", async (input, callback) => {
        try {
            checkLogin(socket);
            const columns = validateDefinition(input);
            await assertSlugFree(columns.slug, null);

            const bean = R.dispense("custom_state");
            applyColumns(bean, columns);
            await R.store(bean);

            callback({
                ok: true,
                msg: "successAdded",
                msgi18n: true,
                customState: bean.toJSON(),
            });
        } catch (e) {
            callback({ ok: false, msg: e.message });
        }
    });

    socket.on("editCustomState", async (input, callback) => {
        try {
            checkLogin(socket);
            const bean = await R.findOne("custom_state", " id = ? ", [input?.id]);
            if (!bean) {
                throw new Error("Custom state not found.");
            }
            const columns = validateDefinition(input);
            await assertSlugFree(columns.slug, bean.id);

            applyColumns(bean, columns);
            await R.store(bean);

            callback({
                ok: true,
                msg: "Saved.",
                msgi18n: true,
                customState: bean.toJSON(),
            });
        } catch (e) {
            callback({ ok: false, msg: e.message });
        }
    });

    socket.on("deleteCustomState", async (id, callback) => {
        try {
            checkLogin(socket);
            // No FK on heartbeat: keep the beats, drop their state reference
            await R.exec("UPDATE heartbeat SET custom_state_id = NULL, state_value = NULL, state_level = NULL WHERE custom_state_id = ? ", [id]);
            await R.exec("DELETE FROM custom_state WHERE id = ? ", [id]);

            callback({
                ok: true,
                msg: "successDeleted",
                msgi18n: true,
            });
        } catch (e) {
            callback({ ok: false, msg: e.message });
        }
    });
};
