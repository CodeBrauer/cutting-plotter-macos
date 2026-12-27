import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { findUnsupported, hasPhysicalSize } from "./svg";

function svg(content: string, attributes = 'width="100mm" height="50mm"'): Document {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;
  return new new JSDOM().window.DOMParser().parseFromString(text, "image/svg+xml");
}

describe("unsupported content", () => {
  it("accepts plain paths", () => {
    expect(findUnsupported(svg('<path d="M0,0 L1,1" style="fill:none"/>'))).toEqual([]);
  });

  it.each([
    ["<text>Hi</text>", "Text"],
    ['<image href="a.png"/>', "Images"],
    ['<use href="#a"/>', "Linked copies"],
    ['<g clip-path="url(#a)"/>', "Clipping"],
    ['<g style="fill:none;clip-path:url(#a)"/>', "Clipping"],
    ['<g mask="url(#a)"/>', "Masks"],
  ])("warns about %s", (content, start) => {
    const warnings = findUnsupported(svg(content));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(new RegExp(`^${start}`));
  });

  it("ignores clipping that is switched off", () => {
    expect(findUnsupported(svg('<g clip-path="none" mask="none"/>'))).toEqual([]);
  });
});

describe("physical size", () => {
  it.each([
    ['width="100mm" height="50mm"', true],
    ['width="4in" height="2.5in"', true],
    ['width="100%" height="100%"', false],
    ['width="600" height="350"', false],
    ['width="600px" height="350px"', false],
    ["", false],
  ])("%s -> %s", (attributes, expected) => {
    expect(hasPhysicalSize(svg("", attributes))).toBe(expected);
  });
});
