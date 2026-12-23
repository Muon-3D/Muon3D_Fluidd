# Measuring Bluetooth connection time

Control records durations only when a tab opts in. In the browser console, run
`sessionStorage.setItem('muon.ble.timing', '1')`. Use a fresh tab or reload
before each group to clear the in-memory sample window. Keep the page loaded
during the group. To stop, run `sessionStorage.removeItem('muon.ble.timing')`
and reload. No samples are sent to a server.

## Bench plan for a person at the printer

Collect ten successful connections for each combination of Bradawl and Cutter
with desktop Chrome and Android Chrome. Record browser version, build and
whether the browser already had permission. Use **Connect over Bluetooth**,
select the printer, wait for the first live status, then disconnect Bluetooth
before repeating. Keep other printers out of the sample window. Record failures
and cancellations separately. Do not mix automatic reconnects with chooser runs.

For each group, save the console table after ten samples. It gives the count,
median and nearest-rank p90 in milliseconds for each phase. A skipped chooser
has no sample. Only completed connections enter the rolling ten-sample table.

| Phase | What the timer covers |
| --- | --- |
| chooser | Browser request through selection, including human response time |
| gatt | GATT attempts for INFO, setup probe and live link |
| discovery | Service and characteristic lookup, INFO read and notification setup |
| handshake | Link handshake through authenticated dial, including an intervening setup check |
| firstStatus | Authenticated dial to the initial Bluetooth object subscription response |

Repeated stages accumulate within a connection, including failed attempts. These are phase measurements.
They exclude time between stages such as retry delays and loading the endpoint.
Compare phases before proposing changes. A slow chooser warrants a separate
run using an already permitted device. For slow GATT or discovery, compare
the setup probe path with a known printer. For slow first status, compare
subscription payload sizes. Fake radio tests cannot establish hardware latency.

# What the page says while it connects

Nothing is said that was not read from the printer or the radio (KAN-12957).

| What happened | What the page says | Where |
| --- | --- | --- |
| The printer let the page in and has not said yet what it may do | "Checking what you can do here…" on every control, and the controls open by themselves | `followGrantedRole` in `granted-role.ts` |
| The printer read out `INFO`, then hung up on the first write, twice | The connection dropped, and another device may be connected: only one at a time can use its Bluetooth | `BluetoothHungUp` in `link.ts` |
| The same, and the printer's advertisement said it is taken | It is connected to another device | `BluetoothHungUp` with `said` |
| The printer read out `INFO` and then did not answer | It is near, but isn't ready yet | `PrinterNotReady` in `link.ts` |
| The radio did not connect, or dropped | Couldn't reach it: come closer | `setup.ts` |

What the page may do follows the printer for as long as the connection lasts. A read with no answer is asked again and is
never a no; the pause between grows to 30 seconds, and a hidden tab waits until it is looked at. The printer tells every open page when its protection level changes, and the page asks again at once; if the
printer was locked, the page gives its controls up first. The emergency stop is not part of any of this.

A printer's Bluetooth name (`muon-m1-maple-e5ca`) is shown as "Maple" (`displayName` in `webBluetooth.ts`). The name in an
advertisement can be cut to 15 bytes (`muon-m1-mape5ca`); that one is shown as "M1" with the same four characters.

On the Wi-Fi page the network the printer is on comes from its saved networks, which name the interface each is active on
and need no scan. A scan that does not list that network does not take the printer off it. A printer can leave a network
out of both lists: with a Wi-Fi address, or a device that says it is connected, the page says "Connected to Wi-Fi" and that
the printer doesn't share the name.
