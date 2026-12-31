// webp.js: whether the browser writes WebP. Safari's reads it and does not write it, and that is the app's own window on a Mac:
// asked for one, it makes a PNG without a word.
export const writesWebp = () => !!Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).toDataURL('image/webp')?.startsWith('data:image/webp')
