exports.up = async (knex) => {
    await knex.schema.createTable("custom_state", (table) => {
        table.increments("id");
        table.string("slug", 32).notNullable().unique();
        table.string("label", 64).notNullable();
        table.string("kind", 16).notNullable().defaultTo("flag"); // flag | metric
        table.string("color", 20).notNullable();
        table.string("color_down", 20).nullable();
        table.boolean("notify").notNullable().defaultTo(false);
        table.text("allowed_statuses").nullable(); // JSON array of status ints, null = any
        table.string("unit", 16).nullable();
        table.text("thresholds").nullable(); // JSON array, metric only
        table.boolean("active").notNullable().defaultTo(true);
    });

    await knex.schema.alterTable("heartbeat", (table) => {
        table.integer("custom_state_id").unsigned().nullable();
        table.float("state_value").nullable();
        table.integer("state_level").nullable();
    });
};

exports.down = async (knex) => {
    await knex.schema.alterTable("heartbeat", (table) => {
        table.dropColumn("custom_state_id");
        table.dropColumn("state_value");
        table.dropColumn("state_level");
    });
    await knex.schema.dropTable("custom_state");
};
