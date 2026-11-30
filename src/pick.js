// Keeps the pictures from a file picker. Some phones hand over files with an empty type, so the name is checked too.
const IMG_NAME = /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif)$/i;
export function pickImages(files) {
  const all = [...(files || [])];
  const list = all.filter((f) => (f.type || '').startsWith('image/') || (!f.type && IMG_NAME.test(f.name || '')) || (!f.type && !f.name && f.size > 0));
  const info = { got: all.length, kept: list.length, files: all.slice(0, 6).map((f) => `${f.name || '?'} | ${f.type || 'no type'} | ${f.size}`) };
  return { list, info };
}
