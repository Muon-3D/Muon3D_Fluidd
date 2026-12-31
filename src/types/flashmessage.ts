export interface FlashMessage {
  type?: FlashMessageTypes;
  open: boolean;
  text?: string;
  timeout?: number;
  action?: { label: string, run: () => void };
  /** A note that can be missed: it is not shown over a message that is. */
  polite?: boolean;
}

export type FlashMessageTypes = 'success' | 'error' | 'warning' | 'primary' | 'secondary'
