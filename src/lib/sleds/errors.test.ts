import { describe, expect, it } from "vitest";

import { sledErrorMessage } from "./errors";

describe("snowmobile error messages", () => {
  it("shows the database's own words for deleting and restoring a whole snowmobile", () => {
    for (const message of [
      "Only the owner can delete or restore a snowmobile.",
      "This snowmobile is past the 30-day recovery period.",
      "Restore the garage first, or move the snowmobile to another garage.",
    ])
      expect(sledErrorMessage({ code: "42501", message })).toBe(message);
  });

  it("explains a refused or out-of-date delete without database wording", () => {
    expect(sledErrorMessage({ code: "PT409", message: "row version conflict" })).toBe(
      "This snowmobile was changed somewhere else. Reload the page and try again.",
    );
    expect(sledErrorMessage({ code: "42501", message: "new row violates row-level security policy" })).toBe(
      "You don't have permission to do that.",
    );
  });
});
