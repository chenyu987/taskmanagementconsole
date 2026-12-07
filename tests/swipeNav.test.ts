import { describe, expect, it } from "vitest";
import { swipeDirection } from "../src/lib/useSwipeNav";

describe("swipeDirection", () => {
  it("手指往左滑 = 下一个，往右滑 = 上一个", () => {
    expect(swipeDirection(-120, 10, 200)).toBe("next");
    expect(swipeDirection(120, -10, 200)).toBe("prev");
  });
  it("太短、太斜、太慢都不算", () => {
    expect(swipeDirection(-40, 0, 200)).toBeNull();
    expect(swipeDirection(-100, 80, 200)).toBeNull();
    expect(swipeDirection(-150, 0, 1200)).toBeNull();
  });
  it("上下滚动不算", () => {
    expect(swipeDirection(5, 300, 200)).toBeNull();
  });
});
