/**
 * Control's host of printer-bridge/1 for /design. Design is given the
 * account's Library and Control's look, and nothing of any printer: the
 * welcome grants no printer, file or print capability, so nothing in that
 * frame can reach a machine.
 */
import { createBridgeHost, type BridgeHost, type HostAdapter, type HostLibrary } from '@/services/slicer-bridge/vendor/printer-client/bridge/host'
import type { HostLook, Theme } from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import { printerError } from '@/services/slicer-bridge/vendor/printer-client/errors/kinds'

export const DESIGN_CAPABILITIES = ['ui.look', 'library', 'library.source']

const refuse = async (): Promise<never> => {
  throw printerError('unsupported', 'Design has no printer')
}
const noPrinter: HostAdapter = {
  selected: () => null,
  read: refuse,
  printStats: refuse,
  upload: refuse,
  start: refuse,
  queue: refuse,
  cancelPrint: refuse,
  confirm: refuse,
  status: () => null
}

export interface DesignHostOptions {
  frame: HTMLIFrameElement;
  designUrl: URL;
  library: HostLibrary;
  theme: Theme;
  look?: HostLook;
  hostVersion: string;
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

/** Listens first, then loads the frame. Answers only the frame's window at the origin of its address. */
export function startDesignHost (options: DesignHostOptions): BridgeHost {
  const bridge = createBridgeHost({
    frame: { window: () => options.frame.contentWindow, origin: options.designUrl.origin },
    target: options.target ?? window,
    host: 'fluidd',
    hostVersion: options.hostVersion,
    theme: options.theme,
    look: options.look,
    capabilities: DESIGN_CAPABILITIES,
    library: options.library,
    adapter: noPrinter
  })
  options.frame.src = options.designUrl.href
  return bridge
}
