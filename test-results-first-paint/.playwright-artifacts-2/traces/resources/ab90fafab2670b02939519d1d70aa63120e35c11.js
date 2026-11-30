import getFilePaths from "/src/util/get-file-paths.ts";
export default (root, file) => {
  if ("path" in file) {
    const paths2 = getFilePaths(file.path, root);
    return {
      type: "file",
      filename: paths2.filename,
      extension: paths2.filename.split(".").pop() || "",
      name: paths2.filename,
      path: paths2.path,
      size: file.size,
      modified: file.modified
    };
  }
  const paths = getFilePaths(file.filename, root);
  return {
    ...file,
    type: "file",
    filename: paths.filename,
    extension: paths.filename.split(".").pop() || "",
    name: paths.filename,
    path: paths.path,
    modified: new Date(file.modified).getTime()
  };
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImZvcm1hdC1hcy1maWxlLnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCBnZXRGaWxlUGF0aHMgZnJvbSAnLi9nZXQtZmlsZS1wYXRocydcbmltcG9ydCB0eXBlIHsgRmlsZUNoYW5nZUl0ZW0sIEtsaXBwZXJGaWxlLCBLbGlwcGVyRmlsZVdpdGhNZXRhLCBBcHBGaWxlLCBBcHBGaWxlV2l0aE1ldGEgfSBmcm9tICdAL3N0b3JlL2ZpbGVzL3R5cGVzJ1xuXG4vKipcbiAqIFRha2VzIGZpbGUgY2hhbmdlIGl0ZW0gYW5kIGZvcm1hdHMgdG8gcmVwcmVzZW50IGFuIGFwcCBmaWxlLlxuICovXG5leHBvcnQgZGVmYXVsdCAocm9vdDogc3RyaW5nLCBmaWxlOiBGaWxlQ2hhbmdlSXRlbSB8IEtsaXBwZXJGaWxlIHwgS2xpcHBlckZpbGVXaXRoTWV0YSk6IEFwcEZpbGUgfCBBcHBGaWxlV2l0aE1ldGEgPT4ge1xuICAvLyBBIEZpbGVDaGFuZ2VJdGVtXG4gIGlmICgncGF0aCcgaW4gZmlsZSkge1xuICAgIGNvbnN0IHBhdGhzID0gZ2V0RmlsZVBhdGhzKGZpbGUucGF0aCwgcm9vdClcbiAgICByZXR1cm4ge1xuICAgICAgdHlwZTogJ2ZpbGUnLFxuICAgICAgZmlsZW5hbWU6IHBhdGhzLmZpbGVuYW1lLFxuICAgICAgZXh0ZW5zaW9uOiBwYXRocy5maWxlbmFtZS5zcGxpdCgnLicpLnBvcCgpIHx8ICcnLFxuICAgICAgbmFtZTogcGF0aHMuZmlsZW5hbWUsXG4gICAgICBwYXRoOiBwYXRocy5wYXRoLFxuICAgICAgc2l6ZTogZmlsZS5zaXplLFxuICAgICAgbW9kaWZpZWQ6IGZpbGUubW9kaWZpZWRcbiAgICB9XG4gIH1cblxuICBjb25zdCBwYXRocyA9IGdldEZpbGVQYXRocyhmaWxlLmZpbGVuYW1lLCByb290KVxuICByZXR1cm4ge1xuICAgIC4uLmZpbGUsXG4gICAgdHlwZTogJ2ZpbGUnLFxuICAgIGZpbGVuYW1lOiBwYXRocy5maWxlbmFtZSxcbiAgICBleHRlbnNpb246IHBhdGhzLmZpbGVuYW1lLnNwbGl0KCcuJykucG9wKCkgfHwgJycsXG4gICAgbmFtZTogcGF0aHMuZmlsZW5hbWUsXG4gICAgcGF0aDogcGF0aHMucGF0aCxcbiAgICBtb2RpZmllZDogbmV3IERhdGUoZmlsZS5tb2RpZmllZCkuZ2V0VGltZSgpXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBQUEsT0FBTyxrQkFBa0I7QUFNekIsZUFBZSxDQUFDLE1BQWMsU0FBd0Y7QUFFcEgsTUFBSSxVQUFVLE1BQU07QUFDbEIsVUFBTUEsU0FBUSxhQUFhLEtBQUssTUFBTSxJQUFJO0FBQzFDLFdBQU87QUFBQSxNQUNMLE1BQU07QUFBQSxNQUNOLFVBQVVBLE9BQU07QUFBQSxNQUNoQixXQUFXQSxPQUFNLFNBQVMsTUFBTSxHQUFHLEVBQUUsSUFBSSxLQUFLO0FBQUEsTUFDOUMsTUFBTUEsT0FBTTtBQUFBLE1BQ1osTUFBTUEsT0FBTTtBQUFBLE1BQ1osTUFBTSxLQUFLO0FBQUEsTUFDWCxVQUFVLEtBQUs7QUFBQSxJQUNqQjtBQUFBLEVBQ0Y7QUFFQSxRQUFNLFFBQVEsYUFBYSxLQUFLLFVBQVUsSUFBSTtBQUM5QyxTQUFPO0FBQUEsSUFDTCxHQUFHO0FBQUEsSUFDSCxNQUFNO0FBQUEsSUFDTixVQUFVLE1BQU07QUFBQSxJQUNoQixXQUFXLE1BQU0sU0FBUyxNQUFNLEdBQUcsRUFBRSxJQUFJLEtBQUs7QUFBQSxJQUM5QyxNQUFNLE1BQU07QUFBQSxJQUNaLE1BQU0sTUFBTTtBQUFBLElBQ1osVUFBVSxJQUFJLEtBQUssS0FBSyxRQUFRLEVBQUUsUUFBUTtBQUFBLEVBQzVDO0FBQ0Y7IiwibmFtZXMiOlsicGF0aHMiXX0=