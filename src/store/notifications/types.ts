export interface NotificationsState {
  notifications: AppNotification[];
}

export interface AppNotificationAction {
  label: string;
  runKey: string;
  tid?: string;
}

export interface AppNotification {
  id: string;
  type: AppNotificationType;
  title: string;
  description?: string;
  suffix?: string;
  suffixIcon?: string;
  to?: string;
  btnText?: string;
  action?: AppNotificationAction;
  icon?: string;
  timestamp: number;
  clear: boolean; // user can clear the notification.
  merge: boolean; // try to merge into an existing notification.
  noCount?: boolean; // if true, don't increment the count.
}

export interface AppPushNotification {
  id?: string;
  type: AppNotificationType;
  title: string;
  description?: string;
  suffix?: string;
  suffixIcon?: string;
  to?: string;
  btnText?: string;
  action?: AppNotificationAction;
  icon?: string;
  timestamp?: number;
  snackbar?: boolean;
  clear?: boolean;
  merge?: boolean;
  noCount?: boolean;
}

export type AppNotificationType = 'success' | 'info' | 'warning' | 'error' | 'announcement'
