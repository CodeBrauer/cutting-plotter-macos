const SVG_NS = "http://www.w3.org/2000/svg";

/** Appends an SVG element to `parent` and returns it. */
export function add(
  parent: Element,
  name: string,
  attributes: Record<string, string | number>,
  text?: string,
): SVGElement {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}
