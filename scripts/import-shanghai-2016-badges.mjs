// Operator-authorized badge-only import from a saved Bannergress API response.
// Never imports statistics, types, portal coordinates or other business fields.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const input = process.argv[2];
if (!input) throw new Error("Pass a saved response from https://api.bannergress.com/bnrs/md-shanghai-09d6");
const root = new URL("../", import.meta.url);
const bytes = await readFile(input);
const response = JSON.parse(bytes);
const eventId = "md-shanghai-09d6";
if (response.id !== eventId) throw new Error("Wrong event");
const detail = JSON.parse(await readFile(new URL("public/data/events/bWQtc2hhbmdoYWktMDlkNg.json", root)));
const rows = Object.values(response.missions ?? {});
if (rows.length !== 36 || detail.missions.length !== 36) throw new Error("Expected 36 missions");
const missions = detail.missions.map(({ id }) => {
  const matches = rows.filter((m) => m.id === id);
  if (matches.length !== 1) throw new Error(`Missing/duplicate GUID: ${id}`);
  const icon = matches[0].picture;
  const url = new URL(icon);
  if (url.protocol !== "https:" || url.hostname !== "lh3.googleusercontent.com") throw new Error(`Unexpected badge URL: ${id}`);
  return { id, icon };
});
const output = { eventId, source: { api: "https://api.bannergress.com/bnrs/md-shanghai-09d6", attribution: "Bannergress", fetchedAt: new Date().toISOString(), responseSha256: createHash("sha256").update(bytes).digest("hex"), fields: ["missions[].id", "missions[].picture"] }, missions };
await writeFile(new URL("public/prototypes/shanghai-2016-badges.json", root), JSON.stringify(output, null, 2) + "\n");
console.log(`Imported ${missions.length} original badges by GUID; no other API fields imported.`);
