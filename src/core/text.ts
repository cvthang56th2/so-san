/** Lowercase, strip Vietnamese diacritics, collapse whitespace/punctuation. */
export function fold(input: unknown): string {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()
}
