import { describe, expect, it } from "vitest";

import { createTf2AutobotSnapshot, parseTf2AutobotItem } from "./tf2-autobot.contract";

describe("TF2 Autobot metadata contract", () => {
  it("maps TF2 metadata into publishable catalog metadata", () => {
    const item = parseTf2AutobotItem({
      success: true,
      schemaItems: {
        defindex: 5021,
        item_name: "Mann Co. Supply Crate Key",
        item_type_name: "Tool",
        item_description: "Used to open crates.",
        image_url: "https://media.steampowered.com/apps/440/icons/key_small.png",
        image_url_large: "https://media.steampowered.com/apps/440/icons/key_large.png",
      },
    }, "Mann Co. Supply Crate Key");

    const snapshot = createTf2AutobotSnapshot(["Mann Co. Supply Crate Key"], [item], new Date("2026-07-31T10:00:00.000Z"));

    expect(snapshot).toMatchObject({
      provider: "tf2_autobot",
      game: "tf2",
      locale: "en",
      sourceUrl: "https://schema.autobot.tf/schema",
      sourceItemCount: 1,
      filteredOutCount: 0,
    });
    expect(snapshot.items).toEqual([
      expect.objectContaining({
        provider: "tf2_autobot",
        game: "tf2",
        locale: "en",
        marketHashName: "Mann Co. Supply Crate Key",
        title: "Mann Co. Supply Crate Key",
        description: "Used to open crates.",
        categoryName: "Tool",
        productType: "Tool",
        imageUrl: "https://media.steampowered.com/apps/440/icons/key_large.png",
        tags: ["Tool"],
      }),
    ]);
  });

  it("keeps paint and wear in the supplier identity and rejects a different weapon", () => {
    const source = {success: true, schemaItems: {
      defindex: 16139, item_name: "War Paint", item_type_name: "War Paint",
      image_url: "https://media.steampowered.com/apps/440/icons/paintkit_tool.png",
    }};
    const worn = "Civil Servant Mk.II War Paint (Field-Tested)";
    const item = parseTf2AutobotItem(source, worn);
    expect(item.marketHashName).toBe(worn);
    expect(item.title).toBe(worn);
    expect(item.description).toContain("Team Fortress 2");
    expect(item.providerItemId).not.toBe(parseTf2AutobotItem(source, "Civil Servant Mk.II War Paint (Well-Worn)").providerItemId);
    expect(() => parseTf2AutobotItem(source, "Rocket Launcher (Well-Worn)")).toThrow("CATALOG_METADATA_TF2_AUTOBOT_ITEM_INVALID");
    expect(() => parseTf2AutobotItem(source, "Civil Servant Mk.II War Paint (Unknown)")).toThrow("CATALOG_METADATA_TF2_AUTOBOT_ITEM_INVALID");
  });
});
