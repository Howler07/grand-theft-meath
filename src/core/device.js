// Is this a phone or a tablet? A laptop with a touch screen is not: its main pointer is still a mouse.
// ?touch=1 forces the touch controls on (for trying them on a computer), ?touch=0 forces them off.
const P = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
export const IS_TOUCH = P.get('touch') === '1' ? true : P.get('touch') === '0' ? false
  : typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && (coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(ua));
