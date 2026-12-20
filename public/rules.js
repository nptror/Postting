export const MAX_BYTES = 8 * 1024 * 1024;
export const shopTone = 'Tiệm hoa dễ thương';
export const tones = [shopTone, 'Tự nhiên', 'Ấm áp', 'Thanh lịch', 'Vui tươi'];
export function captionLength(value) {
  const encoder = new TextEncoder();
  return Array.from(value.normalize('NFC')).reduce((n, c) =>
    n + (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}/u.test(c) ? encoder.encode(c).length : 1), 0);
}

