// 优先写入富文本和 Markdown，最后回退到纯文本。全部失败时由工具栏提示。
export async function copyDocument(text: string, html: string) {
  let done = false;
  const onCopy = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    done = true;
  };
  // 用临时选区触发一次系统复制，在 copy 事件里换成我们准备好的两份内容（WKWebView 下最稳）
  const ta = document.createElement("textarea");
  ta.value = text || " ";
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  const previous = document.activeElement;
  ta.select();
  document.addEventListener("copy", onCopy);
  try {
    done = document.execCommand("copy") && done;
  } catch {
    done = false;
  }
  document.removeEventListener("copy", onCopy);
  ta.remove();
  if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  if (!done) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
    } catch {
      await navigator.clipboard.writeText(text);
    }
  }
}
