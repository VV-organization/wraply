import { afterEach, describe, expect, it, vi } from "vitest";

import { Tf2AutobotClient } from "./tf2-autobot.client";

const items = [
  { name: "Decoder Ring", defindex: 5021, item_name: "Mann Co. Supply Crate Key", item_quality: 6, item_type_name: "Tool",
    item_description: "Used to open crates.", image_url: "http://media.steampowered.com/apps/440/icons/key.png" },
  { name: "Test Hat", defindex: 30000, item_name: "Test Hat", item_quality: 6, proper_name: true, item_type_name: "Hat",
    item_description: "The original hat.\n", image_url: "https://media.steampowered.com/apps/440/icons/hat.png" },
];
const document = { version: "4.9.1", time: 1796036994482, raw: { schema: {
  items, qualities: { Unique: 6, strange: 11 }, qualityNames: { Unique: "Unique", strange: "Strange" },
  attribute_controlled_attached_particles: [], paintkits: {}, attributes: [],
}, items_game: { items: {} } } };

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8" } });
}
const options = { maximumBodyBytes: 32 * 1024, requestTimeoutMs: 1_000 };
const command = { game: "tf2", locale: "en", marketHashNames: ["Strange Test Hat", "Unknown Test Hat", "Mann Co. Supply Crate Key"] } as const;

describe("Tf2AutobotClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("joins all active market names from one public schema, preserving provider identity and missing-name accounting", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(json(document)));
    vi.stubGlobal("fetch", fetcher);
    const client = new Tf2AutobotClient(options);
    const result = await client.fetch(command);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://schema.autobot.tf/schema");
    expect(result).toMatchObject({ sourceUrl: "https://schema.autobot.tf/schema", sourceItemCount: 3, filteredOutCount: 1 });
    expect(result.items.map(i => [i.marketHashName, i.raw.defindex, i.description])).toEqual([
      ["Mann Co. Supply Crate Key", 5021, "Used to open crates."], ["Strange Test Hat", 30000, "The original hat."],
    ]);
    const reversed = await client.fetch({ ...command, marketHashNames: [...command.marketHashNames].reverse() });
    expect(reversed.sourceHash).toBe(result.sourceHash);
  });

  it("preserves wear, quality and killstreak on exact TF2 paint matches", async () => {
    // Only the HTTP response is synthetic. Resolve each SIH name through the installed tf2-schema.
    const schema = {
      ...document.raw.schema,
      qualities: { Unique: 6, strange: 11, decorated: 15, unusual: 5 },
      qualityNames: { Unique: "Unique", strange: "Strange", decorated: "Decorated Weapon", unusual: "Unusual" },
      paintkits: { 4911: "Civil Servant Mk.II", 4912: "Dragon Slayer" },
      items: [
        { name: "Paintkit 4911", defindex: 99999, item_name: "War Paint", item_quality: 6,
          item_type_name: "War Paint", image_url: "https://media.steampowered.com/apps/440/icons/paint.png" },
        { name: "DragonFury", defindex: 1178, item_name: "Dragon's Fury", item_quality: 6, proper_name: true,
          item_type_name: "Flame Launcher", image_url: "https://media.steampowered.com/apps/440/icons/flame.png" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(json({ ...document, raw: { ...document.raw, schema } }))));
    const paint = "Civil Servant Mk.II War Paint";
    const expected = [
      `${paint} (Field-Tested)`,
      `${paint} (Minimal Wear)`,
      `${paint} (Battle-Scarred)`,
      `Strange ${paint} (Field-Tested)`,
      `Unusual ${paint} (Field-Tested)`,
      "Specialized Killstreak Dragon Slayer Dragon's Fury (Factory New)",
    ];
    const marketHashNames = [...expected, "Unknown War Paint (Factory New)", `Wrong ${paint} (Minimal Wear)`];
    const result = await new Tf2AutobotClient(options).fetch({ ...command, marketHashNames });
    expect(result.filteredOutCount).toBe(2);
    expect(result.items.map(item => item.marketHashName).sort()).toEqual([...expected].sort());
    expect(new Set(result.items.map(item => item.providerItemId)).size).toBe(expected.length);
    for (const item of result.items) {
      expect(item.title).toBe(item.marketHashName);
      expect(item.description).toBeTruthy();
      expect(item.categoryName).toBe(item.marketHashName.includes("War Paint") ? "War Paint" : "Flame Launcher");
    }
  });

  it.each([
    () => new Response("", { status: 429 }),
    () => json({ ...document, raw: { schema: { items: [] } } }),
    () => json("x".repeat(options.maximumBodyBytes)),
  ])("rejects unavailable, incomplete and oversized bulk responses", async makeResponse => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(makeResponse())));
    await expect(new Tf2AutobotClient(options).fetch(command)).rejects.toThrow();
  });
});
