type DbError = { code?: string; message?: string } | null | undefined;

// Messages written for people in the SledWerx migrations; safe to show as-is.
const DATABASE_MESSAGES = [
  "Odometer readings cannot go down.",
  "Engine-hour readings cannot go down.",
  "The reading date cannot be in the future.",
  "Enter the current odometer reading.",
  "This reading belongs to a maintenance entry.",
  "Restore this snowmobile before editing it.",
  "Only the owner can delete or restore a snowmobile.",
  "This snowmobile is past the 30-day recovery period.",
  "Restore the garage first, or move the snowmobile to another garage.",
  "The service date cannot be in the future.",
  "Only the owner or an editor can remove the mileage from a service record.",
  "This task cannot be used on this snowmobile.",
  "Restore this record before editing it.",
  "Only tasks from your own library can be added to a package.",
  "The issue date cannot be in the future.",
  "The resolved date cannot be in the future.",
  "That service record is not on this snowmobile.",
  "Only a completed service record can resolve an issue.",
  "An issue can have at most 6 photos.",
  "You do not have permission to add photos to this issue.",
  "Restore this issue before adding photos.",
  // Parts Inventory (Migration 20)
  "Not enough stock:",
  "This location still holds stock of",
  "Storage location not found.",
  "Part not found.",
  "Part or location not found.",
  "Restore this part before changing its stock.",
  "Restore the part or location first.",
  "Restore this item before editing it.",
  "Restore this item before receiving it.",
  "This item is past the 30-day recovery period.",
  "A part or location can have at most 6 photos.",
  "A part has one primary part number.",
  "Only your own snowmobiles can be listed as compatible.",
  "Only the owner can use parts from inventory.",
  "Only parts from inventory can be deducted.",
  "Parts are deducted only for completed work.",
  "Only the owner can return parts to inventory.",
  "Only the owner can deduct parts from inventory.",
  "Restore the service record before deducting its parts again.",
  "Choose a different location to move it to.",
  "Choose the part to add the stock to, or create one.",
  "That is more than the",
  "Only items that are still to be ordered or on order can be received.",
  "Enter a quantity greater than 0, with at most two decimals.",
  "The date cannot be in the future.",
  "You do not have permission to delete this service record.",
  "You do not have permission to restore this service record.",
];

/** Turns database errors into short, friendly messages. Never echoes raw SQL errors. */
export function sledErrorMessage(error: DbError, subject = "snowmobile"): string {
  const message = error?.message ?? "";
  const known = DATABASE_MESSAGES.find((prefix) => message.startsWith(prefix));
  if (known) return message;

  switch (error?.code) {
    case "PT409":
      return `This ${subject} was changed somewhere else. Reload the page and try again.`;
    case "42501":
      return "You don't have permission to do that.";
    case "23503":
      return "Your garage could not be found. Reload the page and try again.";
    case "23505":
      return "You already have one with that name.";
    case "P0002":
      return `This ${subject} could not be found. Reload the page and try again.`;
    case "23514":
    case "22P02":
    case "22003":
      return "Some details aren't valid. Check the form and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}
