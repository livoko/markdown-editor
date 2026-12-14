const choices = ["system", "light", "blue", "paper", "dark"] as const;
type Choice = typeof choices[number];
export type Palette = Exclude<Choice, "system">;
const labels = {
  zh: { system: "跟随系统", light: "中性灰", blue: "原生蓝白", paper: "暖纸", dark: "深色" },
  en: { system: "System", light: "Neutral gray", blue: "Blue and white", paper: "Warm paper", dark: "Dark" },
};

function preference(): Choice {
  try {
    const saved = localStorage.getItem("colorTheme");
    return choices.find(choice => choice === saved) ?? "system";
  } catch {
    return "system";
  }
}

export function initThemePicker(
  apply: (palette: Palette) => void,
  dismiss: () => void,
  notify: (message: string) => void,
) {
  const toggle = document.getElementById("theme-toggle")!;
  const menu = document.getElementById("theme-menu")!;
  const media = matchMedia("(prefers-color-scheme: dark)");
  const contrast = matchMedia("(forced-colors: active)");
  let language: keyof typeof labels = "zh";
  let preferenceId = preference();

  function refresh() {
    const system = media.matches ? "dark" : "light";
    apply(preferenceId === "system" ? system : preferenceId);
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(choices[i] === preferenceId)));
  }
  function close() {
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }
  function open() {
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    buttons[choices.indexOf(preferenceId)].focus();
  }
  const buttons = choices.map(choice => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "export-item";
    button.dataset.palette = choice;
    button.addEventListener("click", () => {
      preferenceId = choice;
      refresh();
      try {
        localStorage.setItem("colorTheme", choice);
      } catch {
        notify(language === "zh" ? "无法保存配色偏好，本次切换仍有效。" : "Theme changed for this session only.");
      }
      dismiss();
      document.getElementById("btn-export")!.focus();
    });
    menu.append(button);
    return button;
  });
  toggle.addEventListener("click", () => menu.hidden ? open() : close());
  toggle.addEventListener("keydown", event => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      open();
    }
  });
  toggle.parentElement!.addEventListener("keydown", event => {
    if (menu.hidden) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowLeft" || event.key === "Escape") {
      close();
      toggle.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const delta = event.key === "ArrowDown" ? 1 : -1;
      buttons[(index + delta + buttons.length) % buttons.length].focus();
    } else if (event.key === "Tab") {
      dismiss();
      document.getElementById("btn-export")!.focus();
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  media.addEventListener("change", () => { if (preferenceId === "system") refresh(); });
  contrast.addEventListener("change", refresh);
  refresh();
  return {
    close,
    setLanguage(lang: keyof typeof labels) {
      language = lang;
      toggle.textContent = lang === "zh" ? "主题配色" : "Color theme";
      buttons.forEach((button, i) => button.textContent = labels[lang][choices[i]]);
    },
  };
}
