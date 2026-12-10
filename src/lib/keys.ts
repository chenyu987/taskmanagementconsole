// 键盘：输入法（中文 / 日文等）选字时的按键交给输入法，不当成快捷键。
//
// 只看 isComposing 不够：Safari（包括 Mac 程序坞、iPhone 主屏幕上的 PWA）里，
// 用回车确认输入法里的英文时，先触发 compositionend，再来一次 keydown，
// 这次 isComposing 已经是 false，但 keyCode 是 229。所以两样都要看。
// 全站所有判断回车的地方都必须用 isEnterKey（ESLint 和 tests/imeEnter.test.ts 会拦）。

type KeyLike = {
  key: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
};

/** 正在用输入法选字（或刚用回车确认了输入法里的字）。 */
export function isImeComposing(e: KeyLike): boolean {
  if (e.isComposing || e.nativeEvent?.isComposing) return true;
  return e.keyCode === 229 || e.nativeEvent?.keyCode === 229;
}

/** 真正的回车：不是输入法确认选字的那次。 */
export function isEnterKey(e: KeyLike): boolean {
  return e.key === "Enter" && !isImeComposing(e);
}

/**
 * 全站兜底（LYC 2026-12-09：笔记编辑器里又出现了）：输入法确认选字的那次回车，
 * 在所有监听器之前（window 的捕获阶段）就拦下，谁都收不到——我们自己的 onKeyDown、
 * 第三方编辑器（BlockNote / ProseMirror 1.44 在 Safari 里会把它当成回车另起一行）、
 * 以后新加的任何输入的地方都一样。只停止传播、不 preventDefault，输入法照常把字确认上屏。
 * 紧跟着这次按键的表单提交（Safari 的隐式提交）也一起拦下。
 * 选字时的 Esc（取消输入法）同理：不能顺手关掉抽屉、取消编辑。
 */
export function installImeEnterGuard(target: EventTarget = window): () => void {
  let lastImeEnter = -Infinity;
  const onKeyDown = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if ((e.key !== "Enter" && e.key !== "Escape") || !isImeComposing(e)) return;
    if (e.key === "Enter") lastImeEnter = Date.now();
    e.stopImmediatePropagation();
  };
  const onSubmit = (e: Event) => {
    if (Date.now() - lastImeEnter > 100) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  target.addEventListener("keydown", onKeyDown, true);
  target.addEventListener("submit", onSubmit, true);
  return () => {
    target.removeEventListener("keydown", onKeyDown, true);
    target.removeEventListener("submit", onSubmit, true);
  };
}
