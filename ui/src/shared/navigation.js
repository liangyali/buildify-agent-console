// Only scroll the horizontal menu, keeping the page and its content in place.
export function revealActiveLink(selector) {
  const menu = document.querySelector(selector)
  const link = menu?.querySelector('[aria-current="page"]')
  if (!link || menu.scrollWidth <= menu.clientWidth) return
  const {left, right} = link.getBoundingClientRect()
  const bounds = menu.getBoundingClientRect()
  if (left < bounds.left) menu.scrollLeft += left - bounds.left - 8
  if (right > bounds.right) menu.scrollLeft += right - bounds.right + 8
}
