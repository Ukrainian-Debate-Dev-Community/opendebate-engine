// node scripts/remap-subjects.js <mapping.json> [--apply]
// The one-time move to the client's user ids (src/utils/remapSubjects.js).
// Without --apply it only checks the mapping and counts what would move.
const fs = require("fs");
const { sequelize } = require("../src/models");
const { remapSubjects } = require("../src/utils/remapSubjects");

const main = async () => {
  const [file, flag] = process.argv.slice(2);
  if (!file) throw new Error("Usage: node scripts/remap-subjects.js <mapping.json> [--apply]");
  const mapping = JSON.parse(fs.readFileSync(file, "utf8"));
  const apply = flag === "--apply";

  const report = await remapSubjects(sequelize, mapping, { dryRun: !apply });
  console.log(
    `${apply ? "Remapped" : "Would remap (dry run; --apply to write)"}: ` +
      `${report.accounts} account places, ${report.guests} guest places, ${report.grants} grants.`,
  );
};

main()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error(error.message);
    process.exitCode = 1;
    await sequelize.close();
  });
