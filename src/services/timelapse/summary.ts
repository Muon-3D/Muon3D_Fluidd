export const VIDEO = /\.(mp4|webm|mkv|mov|gif)$/i

/** For the Timelapse header: how many videos the printer keeps, and the space the folder takes. */
export function timelapseSummary (files: Array<{ filename: string, size: number }>): { videos: number, bytes: number } {
  return {
    videos: files.filter(f => VIDEO.test(f.filename)).length,
    bytes: files.reduce((sum, f) => sum + (f.size || 0), 0)
  }
}
