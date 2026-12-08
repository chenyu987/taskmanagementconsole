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
