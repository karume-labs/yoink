/**
 * Decides whether the launch update prompt opens now. Like the hard block, it
 * only opens for the startup check while the splash is still up. Later checks
 * never interrupt a running screen.
 */
export const nextLaunchPrompt = (input: {
  /** A newer, optional update exists and the user did not skip or snooze it. */
  promptable: boolean;
  wasLaunchPrompt: boolean;
  /** True for the check that runs while `startupCheckDone` is still false. */
  startupCheck: boolean;
  /** True until the splash has fully gone away. */
  gateOpen: boolean;
}): boolean => {
  if (!input.promptable) return false;
  if (input.wasLaunchPrompt) return true;
  return input.startupCheck && input.gateOpen;
};

/**
 * Decides whether a hard block opens the full-screen gate now or waits for
 * the next app start.
 *
 * Only the startup update check may latch the block for this session, and only
 * while the launch gate is still open (before the splash screen ends). Any
 * check that runs later in the session keeps `launchBlocked` false and leaves
 * the saved block for the next app start, so the running UI is never replaced.
 */
export const nextLaunchBlocked = (input: {
  hardBlocked: boolean;
  wasLaunchBlocked: boolean;
  /** True for the check that runs while `startupCheckDone` is still false. */
  startupCheck: boolean;
  /** True until the splash has fully gone away. */
  gateOpen: boolean;
}): boolean => {
  if (!input.hardBlocked) return false;
  if (input.wasLaunchBlocked) return true;
  return input.startupCheck && input.gateOpen;
};
