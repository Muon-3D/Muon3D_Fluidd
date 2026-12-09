/**
 * The words an automatic crash signature may keep (E07 SPEC 5.1.2). Control's own error strings, plus the words of common
 * JavaScript engine and browser errors. Any other word (a printer name, a user name, a file name) becomes a placeholder,
 * so nothing a person typed can reach the console in a crash event nobody looked at. Match lowercase, with apostrophes
 * removed (didn't becomes didnt).
 */
export const SIGNATURE_WORDS: ReadonlySet<string> = new Set(
  `
    abort aborted aborterror access accessing account accurate action address after again allowed allows already
    an and answer answered app arc archive archives are array as asked assign assignment at attempted audit aux
    available away bad be been before blocked bluetooth boolean bridge browser busy bytes call callable came can
    canceled cancelled cannot canvas capacity case catch cell challenge change changed characters check checked
    checksum choices choose chosen circular clone closed code collector colour command completed computer
    concurrent configuration confirm confirmation connect connected connecting connection console constant
    constructor context contract cors could cross currently data database deciding defined deleted delivered
    denied destructure destructuring detached did didn different direction disconnected document does dom
    download dropped duplicate element empty encrypted end ended endpoint error errors established evaluation
    exact exceeded exist exists expected expired failed fetch file files first for forbidden found from function
    gateway gave get gone handler handoff has have height hex host how http identify illegal immutable import in
    incomplete index indexeddb individual infinite initialization input instance instead integration invalid is
    isn it iterable iterator its json keys lacks layout least length lengths letters library link list listing
    load local long longer loop lost lowercase made malformed managed many match material maximum may memory
    method minute missing mode module moment moonraker most move ms muon must name native navigation near nearby
    needs network no nodes not notch now null number object observer of off offered offline on once one online
    only open opened optional options or organisation origin origins out outcome outside over own owner page
    pages pair parameter parse parsing passkey passkeys password path payload permission port position positive
    preferences prepared print printer printers printing prints project promise properties property protocol
    public queue quota reach reached read reading readonly ready redefine reduce refused rejection request
    requests required requires resize resource response result returned reviewing safe save saved script search
    searches seconds security see segment selected selection sent server service session set setting share shared
    shell sign signed size slicer snapshot so socket something soon stack staff stage start started starting
    status step still storage store stream string such support supported symbol sync syntax tag take takes target
    that the then this time timed timeout times to token too took tools transaction transport try two type
    typeerror unauthorized unavailable uncaught uncertain undefined understand unexpected unhandled unknown
    unreadable unsupported up upload url use valid value version waiting was webgl websocket went were while with
    within worker writes wrong xhr you your zero
    a when attempting networkerror loading chunk limit variable evaluating klipper resizeobserver
    quotaexceedederror didnt isnt doesnt test tests
  `.split(/\s+/).filter(Boolean)
)
