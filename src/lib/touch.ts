/** 手机、平板这类没有鼠标悬停的设备（和 index.css 的 touch 变体同一条件） */
export const isTouch = () =>
  typeof window !== "undefined" && window.matchMedia?.("(hover: none) and (pointer: coarse)").matches === true;

/** 窄屏（手机竖屏），和 Tailwind 的 sm 断点一致 */
export const isNarrow = () => typeof window !== "undefined" && window.innerWidth < 640;
