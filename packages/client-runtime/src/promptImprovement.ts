/**
 * Watches one Improve prompt run so a late result touches only the draft it started from.
 * `currentOwnerKey` names the draft the composer shows now, or null once it unmounted;
 * `subscribe` fires on draft store changes, so an edit counts even if it is later undone.
 */
export function watchPromptImprovement(input: {
  readonly ownerKey: string;
  readonly currentOwnerKey: () => string | null;
  readonly readText: () => string;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const original = input.readText();
  let edited = false;
  const unsubscribe = input.subscribe(() => {
    if (input.readText() !== original) edited = true;
  });
  return {
    original,
    /** "gone": the composer unmounted or shows another draft, so the result must not surface. */
    finish: (): "gone" | "edited" | "current" => {
      unsubscribe();
      if (input.currentOwnerKey() !== input.ownerKey) return "gone";
      return edited || input.readText() !== original ? "edited" : "current";
    },
  };
}
