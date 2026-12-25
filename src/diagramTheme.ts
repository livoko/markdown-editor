// 图的配色与四套主题对应。mermaid 要用具体色值参与计算，不能直接用 CSS 变量，换主题配色时这里一起改。
import type { Palette } from "./theme";

type Colors = {
  bg: string; text: string; line: string; // 画布、文字、连线
  fill: string; border: string; // 方框
  label: string; group: string; groupLine: string; // 连线上的文字底色、分组底色与描边
  note: string; noteLine: string; bar: string; // 便签，甘特图任务条
};

const COLORS: Record<Palette, Colors> = {
  light: {
    bg: "#ffffff", text: "#1d1d1f", line: "#62626c", fill: "#f3f4f7", border: "#8e93a1",
    label: "#ffffff", group: "#fafafb", groupLine: "#d4d5db", note: "#fff6d6", noteLine: "#d3b45a", bar: "#d9deea",
  },
  blue: {
    bg: "#ffffff", text: "#1b293d", line: "#53657e", fill: "#e8f0fc", border: "#6d9bd8",
    label: "#ffffff", group: "#f5f9ff", groupLine: "#c4d5ec", note: "#fff6d6", noteLine: "#d3b45a", bar: "#c5daf7",
  },
  paper: {
    bg: "#fffbf3", text: "#382f27", line: "#736454", fill: "#f6ebda", border: "#b98d62",
    label: "#fffbf3", group: "#fbf4e8", groupLine: "#dccbb2", note: "#f3ecc4", noteLine: "#bda95a", bar: "#ecd5b5",
  },
  dark: {
    bg: "#1e1e1e", text: "#e6e6e6", line: "#a2a2ac", fill: "#2b303a", border: "#6f88ad",
    label: "#1e1e1e", group: "#242426", groupLine: "#4a4a50", note: "#3d3823", noteLine: "#8f7f45", bar: "#3a4d6b",
  },
};

export function currentPalette(): Palette {
  const name = document.documentElement.dataset.theme;
  return name === "dark" || name === "paper" || name === "blue" ? name : "light";
}

// 饼图、脑图、Git 图等靠多种颜色区分内容，继续用 mermaid 自带的配色。
const BOXED = /^\s*(?:flowchart|graph|stateDiagram|sequenceDiagram|classDiagram|erDiagram|gantt)\b/m;

export function diagramColors(source: string, palette: Palette) {
  if (!BOXED.test(source)) return { theme: palette === "dark" ? "dark" as const : "default" as const };
  const c = COLORS[palette];
  return {
    theme: "base" as const,
    themeVariables: {
      darkMode: palette === "dark", background: c.bg, textColor: c.text, lineColor: c.line, titleColor: c.text,
      primaryColor: c.fill, primaryTextColor: c.text, primaryBorderColor: c.border,
      mainBkg: c.fill, nodeBorder: c.border, nodeTextColor: c.text,
      secondaryColor: c.bar, secondaryTextColor: c.text, secondaryBorderColor: c.border,
      tertiaryColor: c.group, tertiaryTextColor: c.text, tertiaryBorderColor: c.groupLine,
      edgeLabelBackground: c.label, clusterBkg: c.group, clusterBorder: c.groupLine,
      transitionColor: c.line, transitionLabelColor: c.text, specialStateColor: c.line,
      actorBkg: c.fill, actorBorder: c.border, actorTextColor: c.text, actorLineColor: c.groupLine,
      signalColor: c.line, signalTextColor: c.text, labelBoxBkgColor: c.group, labelBoxBorderColor: c.border,
      noteBkgColor: c.note, noteBorderColor: c.noteLine, noteTextColor: c.text,
      sectionBkgColor: c.group, sectionBkgColor2: c.group, altSectionBkgColor: c.bg, gridColor: c.groupLine,
      taskBkgColor: c.bar, taskBorderColor: c.border, taskTextColor: c.text, taskTextDarkColor: c.text,
      taskTextLightColor: c.text, taskTextOutsideColor: c.text, activeTaskBkgColor: c.fill, activeTaskBorderColor: c.border,
      doneTaskBkgColor: c.group, doneTaskBorderColor: c.groupLine,
    },
  };
}
