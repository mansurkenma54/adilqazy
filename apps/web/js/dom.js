/** h('a.button', { href }, 'text', child): text is always inserted as text, never as HTML. */
export function h(selector, ...rest) {
  const [tag, ...classes] = selector.split('.');
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(' ');
  const first = rest[0];
  const hasProps = first && typeof first === 'object' && !(first instanceof Node) && !Array.isArray(first);
  for (const [name, value] of Object.entries(hasProps ? rest.shift() : {})) {
    if (value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name in node && name !== 'role') node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...rest.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}
