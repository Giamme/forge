// keyboard.js: menus by keyboard. One of the app's own menus or questions takes the keyboard out of the page, and when
// that closes the browser no longer knows where it was: here it comes back.
const AT_ONCE = 100 // milliseconds in which one thing follows from another
const STOPS = '[tabindex="0"], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])'

// up is an element and what it lies in, out to the page itself.
const up = (el) => (el && el !== document.body ? [el, ...up(el.parentElement)] : [])

export function comesBack() {
  let [lost, left, pressed] = [null, null, -Infinity]
  const now = () => performance.now()
  document.addEventListener('pointerdown', () => (pressed = now()), true)
  document.addEventListener('focusout', ({ target, relatedTarget }) => (lost = relatedTarget ? null : { from: up(target), at: now() }), true)
  window.addEventListener('blur', () => ([left, lost] = [lost && now() - lost.at < AT_ONCE ? lost.from : null, null]))
  window.addEventListener('focus', () => {
    // Who comes back with a press goes where they pressed. What a menu took away leaves the keyboard in its place.
    if (left && document.activeElement === document.body && now() - pressed > AT_ONCE) {
      const near = left.find((el) => el.isConnected)
      const to = near === left[0] ? near : near?.querySelector(STOPS)
      to?.focus({ preventScroll: true })
    }
    left = null
  })
}

// openMenuOf asks for the menu of what the keyboard is on, or of all when it is on nothing. With Shift F10 most browsers
// do that by themselves, but not on a Mac.
export function openMenuOf(el, all) {
  const on = el === document.body ? all : el
  const { left, top, width, height } = on.getBoundingClientRect()
  on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2 }))
}
