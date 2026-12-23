/**
 * True when part of the app itself could not be downloaded, as opposed to a bug
 * in a page. Happens on a weak connection, and in tabs left open while a new
 * version is deployed: the files the old version refers to are gone.
 * Each browser words it differently.
 */
export const isLoadError = (error: unknown): boolean =>
  /dynamically imported module|importing a module script failed|unable to preload css|loading (css )?chunk/i.test(
    error instanceof Error ? error.message : String(error),
  );
