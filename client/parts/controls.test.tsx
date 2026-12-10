import { expect, test, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

vi.mock("react-native", () => ({ Pressable: "Pressable", Text: "Text", View: "View", TextInput: "TextInput" }));
vi.mock("@getpaseo/plugin/client", () => ({}));
vi.mock("@getpaseo/plugin/client/ui", () => ({}));
import { Toggle } from "./controls";

type Element = ReactElement<{ style?: { backgroundColor?: string }; children?: unknown }>;
const colors = { accent: "accent", accentForeground: "accent-foreground", border: "border", foregroundMuted: "foreground-muted" };

test("the switch knob takes its colour from the theme, off and on", () => {
  for (const [value, colour] of [[false, "foreground-muted"], [true, "accent-foreground"]] as const) {
    const track = Toggle({ value, onValueChange: () => {}, label: "Knowledge", styles: { colors } as never }) as Element;
    const knob = track.props.children as Element;
    expect(isValidElement(knob)).toBe(true);
    expect(knob.props.style?.backgroundColor).toBe(colour);
  }
});
