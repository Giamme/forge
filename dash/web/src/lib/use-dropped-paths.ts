// A place that wants to know where the files are that a person drops on it, as a terminal does. Only the app's own window can
// say (droppedPaths): in a browser nothing is taken, and the pointer shows it.
import { droppedPaths, saysPaths } from './desktop'
import { bringsFiles } from './dropped-files'
import { useFileDrop } from './use-file-drop'

export const useDroppedPaths = (take: (paths: string[]) => void, failed: () => void, off = false) =>
  useFileDrop((types) => !off && saysPaths() && bringsFiles(types), (files) => void droppedPaths(files).then(take, failed))
