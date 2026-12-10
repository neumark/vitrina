// Build a standalone demo or configured installation ([VIT-5](../tickets/VIT-5.md), [VIT-8](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-8.md)).
import { buildInstallation } from '../src/build.mjs';
const args = process.argv.slice(2);
if (args.length && !(args.length === 2 && args[0] === "--config"))
  throw new Error("Usage: npm run build [-- --config config.json]");
await buildInstallation({ configPath: args[1] });
console.log(
  "Built dist/. Serve over HTTP; media stays in its configured library.",
);
