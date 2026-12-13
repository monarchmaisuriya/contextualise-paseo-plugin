import { describe, expect, it } from "vitest";
import { SECTION_END, SECTION_START, withoutSection } from "./prompt-section";

const section = (text: string) => [SECTION_START, text, SECTION_END].join("\n");
// How the agent-create hook adds this plugin's section: the old one removed, the new one appended.
const withSection = (prompt: string | undefined, added: string) => {
  const base = withoutSection(prompt);
  return base ? `${base}\n\n${added}` : added;
};

describe("prompt section", () => {
  it("leaves text after a start marker with no end marker, and still replaces its own section", () => {
    const prompt = `Keep this.\n${SECTION_START}\nOther text that must stay.`;
    expect(withoutSection(prompt)).toBe(prompt);
    const replaced = withSection(prompt, section("first"));
    expect(withoutSection(withSection(replaced, section("second")))).toBe(prompt);
  });

  it("replaces only its own section in a prompt", () => {
    const first = withSection("Be brief.\n\n<!-- memorise -->\nfacts\n<!-- /memorise -->", section("first"));
    const again = withSection(first, section("attached folders"));
    expect(again.startsWith("Be brief.\n\n<!-- memorise -->\nfacts\n<!-- /memorise -->\n\n")).toBe(true);
    expect(again.match(new RegExp(SECTION_START, "g"))).toHaveLength(1);
    expect(again).toContain("attached folders");
    expect(again).not.toContain("first");
    expect(withoutSection(again)).toBe("Be brief.\n\n<!-- memorise -->\nfacts\n<!-- /memorise -->");
    expect(withoutSection(section("x"))).toBeUndefined();
  });
});
