import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { DOWNLOAD_CHANNEL_ID } from "@/lib/constants";

// The app update download shows its progress in the status bar only while
// Yoink is in the background. Inside the app the sheet and the About row
// already show the percentage, so no banner sits on top of the screen.

const UPDATE_NOTIFICATION_ID = "yoink-update-download";

const backgrounded = () => AppState.currentState !== "active";

const triggerForPlatform = () => {
  if (Platform.OS === "android") {
    return {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 1,
      channelId: DOWNLOAD_CHANNEL_ID,
    };
  }
  return null;
};

export const updateDownloadNotice = async (
  percent: number,
  version: string,
  bytesLabel: string,
): Promise<void> => {
  if (Platform.OS === "web") return;
  try {
    if (!backgrounded()) {
      await Notifications.dismissNotificationAsync(
        UPDATE_NOTIFICATION_ID,
      ).catch(() => {});
      return;
    }
    await Notifications.scheduleNotificationAsync({
      identifier: UPDATE_NOTIFICATION_ID,
      content: {
        title: `Downloading Yoink ${version}`,
        body: `${Math.round(percent)}% · ${bytesLabel}`,
        autoDismiss: false,
      },
      trigger: triggerForPlatform(),
    });
  } catch {
    // Notifications are a nice extra; the download never depends on them.
  }
};

export const clearUpdateDownloadNotice = async (): Promise<void> => {
  if (Platform.OS === "web") return;
  try {
    await Notifications.dismissNotificationAsync(UPDATE_NOTIFICATION_ID);
  } catch {
    // Nothing to clear.
  }
};
