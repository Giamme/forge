// shortPath writes a path under the home folder with ~, and long folders of nvm with …, for reading: the
// whole path goes in the title of what shows it.
export function shortPath(path: string | undefined): string {
  if (!path) return ''
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~').replace(/\/\.nvm\/versions\/node\//, '/.nvm/…/')
}
