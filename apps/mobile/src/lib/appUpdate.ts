/** The version this app was built as (`0.1.7-bezenti.74`), set by the release build; null in others. */
export const APP_BUILD_VERSION: string | null =
  process.env.EXPO_PUBLIC_T3CODE_BUILD_VERSION || null;

/** Where a newer app is downloaded from, set by the release build; null when it names none. */
export const APP_DOWNLOAD_URL: string | null =
  process.env.EXPO_PUBLIC_T3CODE_APP_DOWNLOAD_URL || null;

type ParsedVersion = { readonly base: readonly number[]; readonly build: number | null };

/** `1.2.3`, optionally with a `-<name>.<build>` build number (`0.1.7-bezenti.74`); else null. */
function parseVersion(value: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z-]+\.(\d+))?$/u.exec(value.trim());
  if (match === null) return null;
  return {
    base: [Number(match[1]), Number(match[2]), Number(match[3])],
    build: match[4] === undefined ? null : Number(match[4]),
  };
}

/**
 * Whether the Hub runs a newer release than this app was built from: a higher version, or the same
 * version from a later build. False whenever either is unknown or can't be compared.
 */
export function isHubNewer(appVersion: string | null, hubVersion: string | null): boolean {
  if (appVersion === null || hubVersion === null) return false;
  const app = parseVersion(appVersion);
  const hub = parseVersion(hubVersion);
  if (app === null || hub === null) return false;
  for (let index = 0; index < 3; index += 1) {
    const difference = hub.base[index]! - app.base[index]!;
    if (difference !== 0) return difference > 0;
  }
  return app.build !== null && hub.build !== null && hub.build > app.build;
}
