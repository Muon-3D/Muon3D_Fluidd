/** What the Wi-Fi search says in each state (KAN-12770). Pure, so the words are testable. */
import type { WifiPhase } from '@/services/muon-cloud/wifi-search'

export interface WifiWordsInput {
  phase: WifiPhase | 'unsupported';
  /** The browser's question is open. */
  asking: boolean;
  permission: PermissionState | 'unknown';
  found: number;
  /** Networks that answered were left unasked. */
  partial?: boolean;
  /** This browser can also search over Bluetooth. */
  bluetooth: boolean;
  /** The page's own host, as the browser's settings name it. */
  site: string;
}

export function wifiSearchWords (i: WifiWordsInput): { title: string, detail: string } {
  const other = i.bluetooth ? 'use Bluetooth' : 'use the Muon3D app for Bluetooth'
  switch (i.phase) {
    case 'unsupported':
      return {
        title: "This browser can't search your Wi-Fi.",
        detail: `On the same Wi-Fi, type the address from the printer's screen into the address bar. Or ${other}, or open this page in Chrome or Edge on a computer.`
      }
    case 'searching':
      return i.asking
        ? { title: 'Choose Allow in your browser.', detail: 'It asks because this looks for devices on your network.' }
        : { title: 'Searching this Wi-Fi…', detail: i.found ? `Found ${i.found} so far.` : 'This can take up to a minute.' }
    case 'done':
      return i.found
        ? { title: i.found === 1 ? 'Found 1 printer on this Wi-Fi.' : `Found ${i.found} printers on this Wi-Fi.`, detail: '' }
        : {
            // "On this Wi-Fi" only when every address of each network that answered was asked.
            title: i.partial ? 'No printer answered on the networks searched.' : 'No printer answered on this Wi-Fi.',
            detail: `${i.partial ? 'There are more networks here than were searched. ' : ''}Check it's on and on this Wi-Fi, then search again. Or add it by the address on its screen, or ${other}.`
          }
    case 'denied':
      return {
        title: `Your browser is blocking ${i.site} from your network.`,
        detail: 'To allow it: click the icon left of the address, open Site settings, set Local network access to Allow, then search again.'
      }
    case 'unanswered':
      return {
        title: "Your browser's question wasn't answered.",
        detail: 'Choose Allow and the search starts. If you saw no question, search again.'
      }
    default:
      return {
        title: 'Find printers on this Wi-Fi',
        detail: i.permission === 'prompt' ? 'Your browser will ask first, because this looks for devices on your network.' : ''
      }
  }
}
