import { consola } from "/.vite-e2e/4291/deps/consola.js?v=9b9fafc7";
const isFile = (item) => item.isFile;
const isDirectory = (item) => item.isDirectory;
const getFileAsync = async (fileEntry) => {
  try {
    return new Promise((resolve, reject) => fileEntry.file(resolve, reject));
  } catch (e) {
    consola.error("[FileSystemFileEntry] file", e);
  }
};
const readEntriesAsync = async (directoryReader) => {
  try {
    return new Promise((resolve, reject) => directoryReader.readEntries(resolve, reject));
  } catch (e) {
    consola.error("[FileSystemDirectoryReader] readEntries", e);
  }
};
export const hasFilesInDataTransfer = (dataTransfer) => {
  if (dataTransfer.items.length) {
    return [...dataTransfer.items].every((x) => x.kind === "file");
  } else {
    return dataTransfer.files.length > 0;
  }
};
export const getFilesFromDataTransfer = async (dataTransfer) => {
  if (dataTransfer.items.length) {
    const entries = [...dataTransfer.items].map((x) => x.webkitGetAsEntry()).filter((x) => !!x);
    return await getFilesFromFileSystemEntries(entries);
  } else if (dataTransfer.files.length) {
    return convertFilesToFilesWithPath(dataTransfer.files);
  }
};
export const getFilesWithPathFromHTMLInputElement = async (input) => {
  if (input.webkitEntries.length) {
    return await getFilesFromFileSystemEntries(input.webkitEntries);
  } else if (input.files?.length) {
    return convertFilesToFilesWithPath(input.files);
  }
};
export const convertFilesToFilesWithPath = (files) => {
  return [...files].map((file) => ({
    file,
    path: file.webkitRelativePath === file.name ? "" : file.webkitRelativePath.slice(0, -file.name.length - 1)
  }));
};
export const getFilesFromFileSystemEntries = async (entries) => {
  const files = [];
  const items = entries.map((entry) => ({
    entry,
    path: ""
  }));
  let item = items.pop();
  while (item) {
    if (isFile(item.entry)) {
      const file = await getFileAsync(item.entry);
      if (file) {
        files.push({
          file,
          path: item.path
        });
      }
    } else if (isDirectory(item.entry)) {
      const subEntries = await readEntriesAsync(item.entry.createReader());
      if (subEntries) {
        for (const entry of subEntries) {
          items.push({
            entry,
            path: item.path ? `${item.path}/${item.entry.name}` : item.entry.name
          });
        }
      }
    }
    item = items.pop();
  }
  return files;
};
export const readFileAsTextAsync = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = (event) => reject(event);
    reader.readAsText(file, "UTF8");
  });
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImZpbGUtc3lzdGVtLWVudHJ5LnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCB0eXBlIHsgRmlsZVdpdGhQYXRoIH0gZnJvbSAnQC90eXBlcydcbmltcG9ydCB7IGNvbnNvbGEgfSBmcm9tICdjb25zb2xhJ1xuXG50eXBlIEZpbGVTeXN0ZW1FbnRyeVdpdGhQYXRoID0ge1xuICBlbnRyeTogRmlsZVN5c3RlbUVudHJ5LFxuICBwYXRoOiBzdHJpbmdcbn1cblxuY29uc3QgaXNGaWxlID0gKGl0ZW06IEZpbGVTeXN0ZW1FbnRyeSk6IGl0ZW0gaXMgRmlsZVN5c3RlbUZpbGVFbnRyeSA9PiBpdGVtLmlzRmlsZVxuXG5jb25zdCBpc0RpcmVjdG9yeSA9IChpdGVtOiBGaWxlU3lzdGVtRW50cnkpOiBpdGVtIGlzIEZpbGVTeXN0ZW1EaXJlY3RvcnlFbnRyeSA9PiBpdGVtLmlzRGlyZWN0b3J5XG5cbmNvbnN0IGdldEZpbGVBc3luYyA9IGFzeW5jIChmaWxlRW50cnk6IEZpbGVTeXN0ZW1GaWxlRW50cnkpID0+IHtcbiAgdHJ5IHtcbiAgICByZXR1cm4gbmV3IFByb21pc2U8RmlsZT4oKHJlc29sdmUsIHJlamVjdCkgPT4gZmlsZUVudHJ5LmZpbGUocmVzb2x2ZSwgcmVqZWN0KSlcbiAgfSBjYXRjaCAoZSkge1xuICAgIGNvbnNvbGEuZXJyb3IoJ1tGaWxlU3lzdGVtRmlsZUVudHJ5XSBmaWxlJywgZSlcbiAgfVxufVxuXG5jb25zdCByZWFkRW50cmllc0FzeW5jID0gYXN5bmMgKGRpcmVjdG9yeVJlYWRlcjogRmlsZVN5c3RlbURpcmVjdG9yeVJlYWRlcikgPT4ge1xuICB0cnkge1xuICAgIHJldHVybiBuZXcgUHJvbWlzZTxGaWxlU3lzdGVtRW50cnlbXT4oKHJlc29sdmUsIHJlamVjdCkgPT4gZGlyZWN0b3J5UmVhZGVyLnJlYWRFbnRyaWVzKHJlc29sdmUsIHJlamVjdCkpXG4gIH0gY2F0Y2ggKGUpIHtcbiAgICBjb25zb2xhLmVycm9yKCdbRmlsZVN5c3RlbURpcmVjdG9yeVJlYWRlcl0gcmVhZEVudHJpZXMnLCBlKVxuICB9XG59XG5cbmV4cG9ydCBjb25zdCBoYXNGaWxlc0luRGF0YVRyYW5zZmVyID0gKGRhdGFUcmFuc2ZlcjogRGF0YVRyYW5zZmVyKSA9PiB7XG4gIGlmIChkYXRhVHJhbnNmZXIuaXRlbXMubGVuZ3RoKSB7XG4gICAgcmV0dXJuIFsuLi5kYXRhVHJhbnNmZXIuaXRlbXNdXG4gICAgICAuZXZlcnkoeCA9PiB4LmtpbmQgPT09ICdmaWxlJylcbiAgfSBlbHNlIHtcbiAgICByZXR1cm4gZGF0YVRyYW5zZmVyLmZpbGVzLmxlbmd0aCA+IDBcbiAgfVxufVxuXG5leHBvcnQgY29uc3QgZ2V0RmlsZXNGcm9tRGF0YVRyYW5zZmVyID0gYXN5bmMgKGRhdGFUcmFuc2ZlcjogRGF0YVRyYW5zZmVyKSA9PiB7XG4gIGlmIChkYXRhVHJhbnNmZXIuaXRlbXMubGVuZ3RoKSB7XG4gICAgY29uc3QgZW50cmllcyA9IFsuLi5kYXRhVHJhbnNmZXIuaXRlbXNdXG4gICAgICAubWFwKHggPT4geC53ZWJraXRHZXRBc0VudHJ5KCkpXG4gICAgICAuZmlsdGVyKCh4KTogeCBpcyBGaWxlU3lzdGVtRW50cnkgPT4gISF4KVxuXG4gICAgcmV0dXJuIGF3YWl0IGdldEZpbGVzRnJvbUZpbGVTeXN0ZW1FbnRyaWVzKGVudHJpZXMpXG4gIH0gZWxzZSBpZiAoZGF0YVRyYW5zZmVyLmZpbGVzLmxlbmd0aCkge1xuICAgIHJldHVybiBjb252ZXJ0RmlsZXNUb0ZpbGVzV2l0aFBhdGgoZGF0YVRyYW5zZmVyLmZpbGVzKVxuICB9XG59XG5cbmV4cG9ydCBjb25zdCBnZXRGaWxlc1dpdGhQYXRoRnJvbUhUTUxJbnB1dEVsZW1lbnQgPSBhc3luYyAoaW5wdXQ6IEhUTUxJbnB1dEVsZW1lbnQpID0+IHtcbiAgaWYgKGlucHV0LndlYmtpdEVudHJpZXMubGVuZ3RoKSB7XG4gICAgcmV0dXJuIGF3YWl0IGdldEZpbGVzRnJvbUZpbGVTeXN0ZW1FbnRyaWVzKGlucHV0LndlYmtpdEVudHJpZXMpXG4gIH0gZWxzZSBpZiAoaW5wdXQuZmlsZXM/Lmxlbmd0aCkge1xuICAgIHJldHVybiBjb252ZXJ0RmlsZXNUb0ZpbGVzV2l0aFBhdGgoaW5wdXQuZmlsZXMpXG4gIH1cbn1cblxuZXhwb3J0IGNvbnN0IGNvbnZlcnRGaWxlc1RvRmlsZXNXaXRoUGF0aCA9IChmaWxlczogRmlsZVtdIHwgRmlsZUxpc3QpID0+IHtcbiAgcmV0dXJuIFsuLi5maWxlc11cbiAgICAubWFwKChmaWxlKTogRmlsZVdpdGhQYXRoID0+ICh7XG4gICAgICBmaWxlLFxuICAgICAgcGF0aDogZmlsZS53ZWJraXRSZWxhdGl2ZVBhdGggPT09IGZpbGUubmFtZVxuICAgICAgICA/ICcnXG4gICAgICAgIDogZmlsZS53ZWJraXRSZWxhdGl2ZVBhdGguc2xpY2UoMCwgLWZpbGUubmFtZS5sZW5ndGggLSAxKVxuICAgIH0pKVxufVxuXG5leHBvcnQgY29uc3QgZ2V0RmlsZXNGcm9tRmlsZVN5c3RlbUVudHJpZXMgPSBhc3luYyAoZW50cmllczogcmVhZG9ubHkgRmlsZVN5c3RlbUVudHJ5W10pID0+IHtcbiAgY29uc3QgZmlsZXM6IEZpbGVXaXRoUGF0aFtdID0gW11cbiAgY29uc3QgaXRlbXMgPSBlbnRyaWVzXG4gICAgLm1hcCgoZW50cnkpOiBGaWxlU3lzdGVtRW50cnlXaXRoUGF0aCA9PiAoe1xuICAgICAgZW50cnksXG4gICAgICBwYXRoOiAnJ1xuICAgIH0pKVxuXG4gIGxldCBpdGVtID0gaXRlbXMucG9wKClcbiAgd2hpbGUgKGl0ZW0pIHtcbiAgICBpZiAoaXNGaWxlKGl0ZW0uZW50cnkpKSB7XG4gICAgICBjb25zdCBmaWxlID0gYXdhaXQgZ2V0RmlsZUFzeW5jKGl0ZW0uZW50cnkpXG5cbiAgICAgIGlmIChmaWxlKSB7XG4gICAgICAgIGZpbGVzLnB1c2goe1xuICAgICAgICAgIGZpbGUsXG4gICAgICAgICAgcGF0aDogaXRlbS5wYXRoXG4gICAgICAgIH0pXG4gICAgICB9XG4gICAgfSBlbHNlIGlmIChpc0RpcmVjdG9yeShpdGVtLmVudHJ5KSkge1xuICAgICAgY29uc3Qgc3ViRW50cmllcyA9IGF3YWl0IHJlYWRFbnRyaWVzQXN5bmMoaXRlbS5lbnRyeS5jcmVhdGVSZWFkZXIoKSlcblxuICAgICAgaWYgKHN1YkVudHJpZXMpIHtcbiAgICAgICAgZm9yIChjb25zdCBlbnRyeSBvZiBzdWJFbnRyaWVzKSB7XG4gICAgICAgICAgaXRlbXMucHVzaCh7XG4gICAgICAgICAgICBlbnRyeSxcbiAgICAgICAgICAgIHBhdGg6IGl0ZW0ucGF0aFxuICAgICAgICAgICAgICA/IGAke2l0ZW0ucGF0aH0vJHtpdGVtLmVudHJ5Lm5hbWV9YFxuICAgICAgICAgICAgICA6IGl0ZW0uZW50cnkubmFtZVxuICAgICAgICAgIH0pXG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICBpdGVtID0gaXRlbXMucG9wKClcbiAgfVxuXG4gIHJldHVybiBmaWxlc1xufVxuXG5leHBvcnQgY29uc3QgcmVhZEZpbGVBc1RleHRBc3luYyA9IChmaWxlOiBGaWxlKSA9PiB7XG4gIHJldHVybiBuZXcgUHJvbWlzZTxzdHJpbmc+KChyZXNvbHZlLCByZWplY3QpID0+IHtcbiAgICBjb25zdCByZWFkZXIgPSBuZXcgRmlsZVJlYWRlcigpXG5cbiAgICByZWFkZXIub25sb2FkID0gKCkgPT4gcmVzb2x2ZShyZWFkZXIucmVzdWx0IGFzIHN0cmluZylcbiAgICByZWFkZXIub25lcnJvciA9IChldmVudCkgPT4gcmVqZWN0KGV2ZW50KVxuXG4gICAgcmVhZGVyLnJlYWRBc1RleHQoZmlsZSwgJ1VURjgnKVxuICB9KVxufVxuIl0sIm1hcHBpbmdzIjoiQUFDQSxTQUFTLGVBQWU7QUFPeEIsTUFBTSxTQUFTLENBQUMsU0FBdUQsS0FBSztBQUU1RSxNQUFNLGNBQWMsQ0FBQyxTQUE0RCxLQUFLO0FBRXRGLE1BQU0sZUFBZSxPQUFPLGNBQW1DO0FBQzdELE1BQUk7QUFDRixXQUFPLElBQUksUUFBYyxDQUFDLFNBQVMsV0FBVyxVQUFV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