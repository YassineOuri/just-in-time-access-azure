import { readFile } from "node:fs/promises";
import { createClient, DATABASE, REQUESTS_CONTAINER } from "../src/azure/cosmos.js";

const { Values: settings } = JSON.parse(await readFile(new URL("../local.settings.json", import.meta.url), "utf8"));

if (!settings.COSMOS_KEY) {
  console.error("COSMOS_KEY is not set: cosmos:init only targets the local emulator. Azure resources are created by Terraform.");
  process.exit(1);
}

const client = createClient(settings);
const { database } = await client.databases.createIfNotExists({ id: DATABASE });
const { container } = await database.containers.createIfNotExists({
  id: REQUESTS_CONTAINER,
  partitionKey: { paths: ["/requesterId"] },
});

console.log(`Ready: ${settings.COSMOS_ENDPOINT} → ${database.id}/${container.id} (partition key /requesterId)`);
