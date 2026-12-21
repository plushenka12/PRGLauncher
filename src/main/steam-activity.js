// Fallback only: per-app Running flags can stay stuck at 1 after a game,
// a crash or an update, so the first flagged app is not always the one
// that is actually running.
function parseRunningSteamAppId(output) {
  let currentAppId = null;
  for (const line of String(output || '').split(/\r?\n/)) {
    const keyMatch = line.match(/\\Apps\\(\d+)\s*$/i);
    if (keyMatch) { currentAppId = keyMatch[1]; continue; }
    if (currentAppId && /\bRunning\b\s+REG_DWORD\s+0x1\b/i.test(line)) return currentAppId;
  }
  return null;
}

// Steam's own RunningAppID value names the game it launched (0 when none).
// Resolves the App ID, null when nothing runs, or undefined when the value
// is missing so the caller can fall back to the per-app flags.
function parseRunningAppIdValue(output) {
  const match = String(output || '').match(/\bRunningAppID\b\s+REG_DWORD\s+0x([0-9a-f]+)\b/i);
  if (!match) return undefined;
  const appId = parseInt(match[1], 16);
  return appId > 0 ? String(appId) : null;
}

module.exports = { parseRunningSteamAppId, parseRunningAppIdValue };
