'use strict';

/**
 * Discussion threads moved from a fixed `space` enumeration to a relation with
 * a publishable `Discussion space` content type.
 *
 * Strapi's schema sync drops an attribute that no longer exists, so the old
 * `space` column must be copied before the sync runs. The new bootstrap reads
 * `legacy_space_key`, seeds the five existing spaces, and links each thread to
 * its space. The column is intentionally kept: a future release may drop it
 * after every deployment has booted once with the relation in place.
 */

const TABLE = 'discussion_threads';
const LEGACY_COLUMN = 'legacy_space_key';

module.exports = {
  async up(knex) {
    const hasTable = await knex.schema.hasTable(TABLE);
    if (!hasTable) {
      return;
    }

    const hasLegacySpace = await knex.schema.hasColumn(TABLE, 'space');
    if (!hasLegacySpace) {
      return;
    }

    const hasLegacyColumn = await knex.schema.hasColumn(TABLE, LEGACY_COLUMN);
    if (!hasLegacyColumn) {
      await knex.schema.alterTable(TABLE, (table) => {
        table.string(LEGACY_COLUMN).nullable();
      });
    }

    const rows = await knex(TABLE).select('id', 'space').whereNotNull('space');

    for (const row of rows) {
      if (typeof row.space !== 'string' || row.space.length === 0) {
        continue;
      }

      await knex(TABLE)
        .where({ id: row.id })
        .update({ [LEGACY_COLUMN]: row.space });
    }
  },

  async down() {
    throw new Error('This migration cannot be reverted.');
  },
};
