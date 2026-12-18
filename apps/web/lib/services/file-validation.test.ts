import { describe, expect, it } from "vitest";
import { sniffFile } from "./file-validation";

const enc = (s: string) => new TextEncoder().encode(s);

describe("sniffFile", () => {
  it("detects images and pdf by magic bytes regardless of name", () => {
    expect(sniffFile("x.txt", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffFile("a.png", enc("%PDF-1.7 ..."))).toBe("application/pdf");
  });
  it("accepts UTF-8 text with known extensions", () => {
    expect(sniffFile("notes.md", enc("# hi"))).toBe("text/markdown");
    expect(sniffFile("main.py", enc("print('x')"))).toBe("text/x-python");
  });
  it("rejects executables, unknown extensions, binary and html", () => {
    expect(sniffFile("evil.exe", new Uint8Array([0x4d, 0x5a, 0x90, 0]))).toBeNull();
    expect(sniffFile("page.html", enc("<script>alert(1)</script>"))).toBeNull();
    expect(sniffFile("image.svg", enc("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffFile("data.txt", new Uint8Array([0x61, 0x00, 0x62]))).toBeNull();
    expect(sniffFile("bad.txt", new Uint8Array([0xff, 0xfe, 0xfd]))).toBeNull();
  });
});
