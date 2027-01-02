// In development the stage uses the path directly. At build time vite.config.startup
// supplies the URL table inside the stage chunk, limited to six stills on the printer.
export const urls: Record<string, string> = {}
