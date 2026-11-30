import { describe, expect, it } from "vitest";

import { suspensionErrorMessage } from "./errors";
import {
  draftProgress,
  replacementChoices,
  replacementNeedsEquipment,
  setupDeletionSummary,
  setupDetail,
  setupName,
} from "./setup-management";
import { trailLabel, type Equipment, type SuspensionRevision, type SuspensionSetting } from "./types";

const trail = (configNumber: number, equipment: Equipment = { ski: null, carbide: null }, extra: Partial<SuspensionRevision> = {}) =>
  ({ id: `t${configNumber}`, configNumber, equipment, feedback: [], measurementPhotos: [], ...extra }) as unknown as SuspensionRevision;

const setting = (id: string, inputMethods: SuspensionSetting["inputMethods"] = "measurement") =>
  ({ id, inputMethods }) as Pick<SuspensionSetting, "id" | "inputMethods">;

describe("suspension setup management (Migration 15)", () => {
  it("names the draft and Trails", () => {
    expect(trailLabel(null)).toBe("Initial setup");
    expect(trailLabel(7)).toBe("Trail 7");
  });

  it("describes a deleted setup by what it holds", () => {
    expect(setupDetail([])).toBe("Whole setup");
    expect(setupDetail([{ config_number: 3, is_draft: false }])).toBe("Trail 3 · whole setup");
    expect(
      setupDetail([
        { config_number: 6, is_draft: false },
        { config_number: 1, is_draft: false },
        { config_number: 4, is_draft: false },
      ]),
    ).toBe("3 Trails (1–6) · whole setup");
    expect(setupDetail([{ config_number: null, is_draft: true }])).toBe("Initial setup draft · whole setup");
    expect(setupName("Trail")).toBe("Suspension setup");
    expect(setupName("Race")).toBe("Setup “Race”");
  });

  it("offers every other Trail as the replacement, newest first (gaps kept)", () => {
    const revisions = [trail(1), trail(5), trail(3), trail(6)];
    expect(replacementChoices(revisions, revisions[3]).map((r) => r.configNumber)).toEqual([5, 3, 1]);
    expect(replacementChoices([trail(2)], trail(2))).toEqual([]);
  });

  it("asks about skis and carbides only when the replacement needs other ones", () => {
    const installed: Equipment = { ski: "ca_pro_xpt", carbide: "6" };
    expect(replacementNeedsEquipment(trail(1, { ski: "ca_pro_xpt", carbide: "6" }), installed)).toBe(false);
    expect(replacementNeedsEquipment(trail(1, { ski: null, carbide: null }), installed)).toBe(false);
    expect(replacementNeedsEquipment(trail(1, { ski: "ca_pro_xcs", carbide: "6" }), installed)).toBe(true);
    expect(replacementNeedsEquipment(undefined, installed)).toBe(false);
  });

  it("counts the initial setup's progress; blank settings are allowed and Turns only settings wait for Trail 1", () => {
    const settings = [setting("a"), setting("b", "both"), setting("c"), setting("d", "turns")];
    const values = { a: { value: "10" }, b: { value: " " }, c: { value: null } };
    expect(draftProgress(values, settings)).toEqual({ filled: 1, total: 3, blank: 2, turnsOnly: 1 });
    expect(draftProgress({}, [])).toEqual({ filled: 0, total: 0, blank: 0, turnsOnly: 0 });
  });

  it("summarizes what deleting the setup removes and keeps", () => {
    const revisions = [
      trail(1, undefined, {
        feedback: [{}, {}] as SuspensionRevision["feedback"],
        measurementPhotos: [{}] as SuspensionRevision["measurementPhotos"],
      }),
      trail(2, undefined, { measurementPhotos: [{}, {}] as SuspensionRevision["measurementPhotos"] }),
    ];
    expect(setupDeletionSummary(revisions, [1, 2, 3])).toEqual({ trails: 2, evaluations: 2, photos: 3, settings: 3 });
  });

  it("shows Migration 15's messages as written, and nothing raw", () => {
    for (const message of [
      "Choose which Trail becomes active.",
      "This is the only Trail. Delete the suspension setup instead.",
      "This snowmobile has a newer suspension setup. Delete it before restoring this one.",
      "Finish or discard the initial setup first.",
      "The initial setup was changed elsewhere. Reload it and try again.",
      "This snowmobile already has its setup. The draft can't be restored.",
    ]) {
      expect(suspensionErrorMessage({ code: "23514", message }, "configuration")).toBe(message);
    }
    expect(
      suspensionErrorMessage({ code: "XX000", message: "relation suspension_revisions does not exist" }, "configuration"),
    ).not.toContain("relation");
  });
});
