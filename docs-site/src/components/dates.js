const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 2026-10-31 as "Oct 31, 2026". Worked out from the text, so it's the same day everywhere: a
// Date would be read as UTC and shown in the reader's own time zone.
export function shortDate(date) {
  if (!date) {
    return '';
  }
  const [year, month, day] = date.split('-').map(Number);
  return `${months[month - 1]} ${day}, ${year}`;
}
