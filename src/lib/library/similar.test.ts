import { describe, expect, it } from "vitest";

import { nameSimilarity, nameTokens, similarTasks } from "./similar";

const library = [
  { name: "Chaincase oil" },
  { name: "Spark plugs" },
  { name: "Drive belt" },
  { name: "Track tension" },
  { name: "Grease front suspension" },
  { name: "Carbide runners" },
];

describe("nameTokens", () => {
  it("lower-cases, drops punctuation, filler words and simple plurals", () => {
    expect(nameTokens("Change the Spark-Plugs!")).toEqual(["change", "spark", "plug"]);
    expect(nameTokens("Batteries & brushes")).toEqual(["battery", "brush"]);
    expect(nameTokens("Glass")).toEqual(["glass"]);
  });
});

describe("nameSimilarity", () => {
  it("treats spacing, case, word order and plurals as the same task", () => {
    expect(nameSimilarity("Chain case oil change", "Chaincase oil changes")).toBe(1);
    expect(nameSimilarity("SPARK PLUG", "spark plugs")).toBe(1);
    expect(nameSimilarity("Belt drive", "drive belt")).toBe(1);
  });

  it("scores unrelated names low", () => {
    expect(nameSimilarity("Spark plugs", "Track tension")).toBeLessThan(0.5);
    expect(nameSimilarity("Drive belt", "Carbide runners")).toBeLessThan(0.5);
  });
});

describe("similarTasks", () => {
  it("suggests existing tasks that look the same", () => {
    expect(similarTasks("chain case oil", library).map((t) => t.name)).toEqual(["Chaincase oil"]);
    expect(similarTasks("Replace spark plug", library).map((t) => t.name)).toEqual(["Spark plugs"]);
    expect(similarTasks("Check track tension", library).map((t) => t.name)).toEqual(["Track tension"]);
    expect(similarTasks("Carbides", library).map((t) => t.name)).toEqual(["Carbide runners"]);
  });

  it("suggests nothing for new tasks or very short input", () => {
    expect(similarTasks("Coolant", library)).toEqual([]);
    expect(similarTasks("Windshield", library)).toEqual([]);
    expect(similarTasks("sp", library)).toEqual([]);
  });

  it("returns at most three, most alike first", () => {
    const many = [{ name: "Oil change" }, { name: "Oil changes" }, { name: "Change oil" }, { name: "Oil change (engine)" }];
    const found = similarTasks("oil change", many);
    expect(found).toHaveLength(3);
    expect(found[0].name).toBe("Change oil");
  });
});
