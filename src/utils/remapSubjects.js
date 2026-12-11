// The one-time move to the client's user ids (R2.3c-2): every engine user
// id in event_participants.user_id and grants.subject becomes the
// client's user id, and every guest place (user_id NULL) gets its
// guest's client user id. The client writes the mapping:
//
//   { "accounts": [{ "engine_user_id": 5, "cab_user_id": 9 }, ...],
//     "guests":   [{ "participant_id": 41, "cab_user_id": 77 }, ...] }
//
// One transaction. It changes nothing and lists the problems when a
// person holding a place or a grant has no mapping, a guest place has
// none, or two places of one person would land in one event. Old and new
// ids overlap (engine 5 -> 9 while engine 9 -> 12), so ids move to their
// negative first and are flipped after. It runs once: a marker table
// records it, and a second run is refused.

const list = (rows, key) => rows.map((r) => r[key]);

const loadMaps = async (q, { accounts = [], guests = [] }) => {
  await q(`CREATE TEMP TABLE remap_accounts (old INTEGER PRIMARY KEY, new INTEGER NOT NULL) ON COMMIT DROP`);
  await q(`CREATE TEMP TABLE remap_guests (pid INTEGER PRIMARY KEY, new INTEGER NOT NULL) ON COMMIT DROP`);
  const pairs = (rows, a, b) => {
    for (const r of rows) {
      if (!Number.isInteger(r[a]) || !Number.isInteger(r[b]) || r[b] <= 0) {
        throw new Error(`A mapping row needs whole positive ids: ${JSON.stringify(r)}`);
      }
    }
    return rows.map((r) => [r[a], r[b]]);
  };
  for (const [old, now] of pairs(accounts, "engine_user_id", "cab_user_id")) {
    await q(`INSERT INTO remap_accounts VALUES (:old, :now)`, { old, now });
  }
  for (const [pid, now] of pairs(guests, "participant_id", "cab_user_id")) {
    await q(`INSERT INTO remap_guests VALUES (:pid, :now)`, { pid, now });
  }
};

const problemsIn = async (q) => {
  const problems = [];

  const unmapped = await q(`
    SELECT DISTINCT person FROM (
      SELECT user_id AS person FROM event_participants WHERE user_id IS NOT NULL
      UNION SELECT subject FROM grants
    ) held
    WHERE person NOT IN (SELECT old FROM remap_accounts)
    ORDER BY person`);
  if (unmapped.length) {
    problems.push(`Engine users with places or grants but no mapping: ${list(unmapped, "person").join(", ")}`);
  }

  const guests = await q(`
    SELECT id FROM event_participants
    WHERE user_id IS NULL AND id NOT IN (SELECT pid FROM remap_guests)
    ORDER BY id`);
  if (guests.length) {
    problems.push(`Guest places with no mapping (participant ids): ${list(guests, "id").join(", ")}`);
  }

  const doubled = await q(`
    SELECT event_id, person, array_agg(id ORDER BY id) AS ids FROM (
      SELECT p.id, p.event_id, COALESCE(ra.new, rg.new) AS person
      FROM event_participants p
      LEFT JOIN remap_accounts ra ON ra.old = p.user_id
      LEFT JOIN remap_guests rg ON rg.pid = p.id AND p.user_id IS NULL
      WHERE p.archived_at IS NULL
    ) mapped
    WHERE person IS NOT NULL
    GROUP BY event_id, person HAVING count(*) > 1`);
  for (const d of doubled) {
    problems.push(
      `Person ${d.person} would hold two live places in event ${d.event_id}: participants ${d.ids.join(", ")}`,
    );
  }

  return problems;
};

/**
 * Applies the mapping (or, with dryRun, only checks it and counts).
 * Returns { accounts, guests, grants } - the rows that move.
 * Throws, changing nothing, on any problem or when already done.
 */
const remapSubjects = async (sequelize, mapping, { dryRun = true } = {}) =>
  sequelize.transaction(async (transaction) => {
    const q = async (sql, replacements = {}) =>
      (await sequelize.query(sql, { replacements, transaction }))[0];

    const [{ done }] = await q(`SELECT to_regclass('subjects_remapped') IS NOT NULL AS done`);
    if (done) throw new Error("The subjects were remapped already; nothing changed.");

    await loadMaps(q, mapping);
    const problems = await problemsIn(q);
    if (problems.length) {
      throw new Error(`Nothing changed. Fix these first:\n- ${problems.join("\n- ")}`);
    }

    const [{ n: accounts }] = await q(
      `SELECT count(*)::int AS n FROM event_participants p JOIN remap_accounts ra ON ra.old = p.user_id`,
    );
    const [{ n: guests }] = await q(
      `SELECT count(*)::int AS n FROM event_participants p JOIN remap_guests rg ON rg.pid = p.id WHERE p.user_id IS NULL`,
    );
    const [{ n: grants }] = await q(`SELECT count(*)::int AS n FROM grants`);
    const report = { accounts, guests, grants };
    if (dryRun) return report;

    // people are the client's ids from here: no reference to engine users
    await q(`ALTER TABLE event_participants DROP CONSTRAINT IF EXISTS event_participants_user_id_fkey`);

    await q(`UPDATE event_participants p SET user_id = -ra.new FROM remap_accounts ra WHERE p.user_id = ra.old`);
    await q(`UPDATE event_participants p SET user_id = -rg.new FROM remap_guests rg
             WHERE p.id = rg.pid AND p.user_id IS NULL`);
    await q(`UPDATE event_participants SET user_id = -user_id WHERE user_id < 0`);
    await q(`UPDATE grants g SET subject = -ra.new FROM remap_accounts ra WHERE g.subject = ra.old`);
    await q(`UPDATE grants SET subject = -subject WHERE subject < 0`);

    await q(`CREATE TABLE subjects_remapped (
               at TIMESTAMPTZ NOT NULL DEFAULT now(),
               accounts INTEGER NOT NULL, guests INTEGER NOT NULL, grants INTEGER NOT NULL)`);
    await q(`INSERT INTO subjects_remapped (accounts, guests, grants) VALUES (:accounts, :guests, :grants)`, report);
    return report;
  });

module.exports = { remapSubjects };
