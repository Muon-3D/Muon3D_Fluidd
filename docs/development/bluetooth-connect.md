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
