// Vite emits the files separately. This table contains their hashed URLs only.
export const urls = import.meta.glob<string>(['/src/assets/setup/*.{avif,mp4}', '!/src/assets/setup/lite-*'], {
  eager: true, query: '?url', import: 'default'
})
