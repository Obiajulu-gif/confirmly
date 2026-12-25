/** First and last name from a full name. Middle names are left out. */
export function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? "",
    lastName: parts.length > 1 ? (parts[parts.length - 1] ?? "") : "",
  };
}
