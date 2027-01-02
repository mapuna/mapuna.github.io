#!/usr/bin/env python3
"""Fail the build if Quarto/Pandoc did not convert a post's math.

Usage: python scripts/check_math.py _site

Quarto wraps TeX in math spans. The post-render script replaces the TeX
with MathJax SVG and assistive MathML. Verify that every wrapper contains
its output and that visible prose contains no leaked TeX.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

_SCRIPT_STYLE = re.compile(r"<(script|style)\b.*?</\1>", re.I | re.S)
_MACROS = re.compile(
    r'<div\b[^>]*\bid="mathjax-macros"[^>]*>.*?</div>', re.I | re.S
)
_MATH_WRAP = re.compile(
    r'<(span|div)[^>]*class="[^"]*\bmath\b[^"]*"[^>]*>.*?</\1>', re.I | re.S
)
_TAG = re.compile(r"<[^>]+>")
_TEX_TOKENS = [
    r"\$\$", r"\\\[", r"\\\]", r"\\begin\{", r"\\end\{", r"\\newcommand",
    r"\\frac", r"\\sum", r"\\int", r"\\hat\{", r"\\tilde\{", r"\\mathbb",
    r"\\mathcal", r"\\operatorname", r"\\lfloor", r"\\underbrace",
]
_TEX_RE = re.compile("|".join(_TEX_TOKENS))


def has_rendered_math(html: str) -> bool:
    return ('<mjx-container class="MathJax" jax="SVG"' in html
            and "<mjx-assistive-mml" in html and "<svg" in html)


def _visible_text(html: str) -> str:
    html = _SCRIPT_STYLE.sub(" ", html)
    html = _MACROS.sub(" ", html)
    html = _MATH_WRAP.sub(" ", html)
    html = _TAG.sub(" ", html)
    return html


def find_leaked_tex(html: str) -> list[str]:
    text = _visible_text(html)
    hits = []
    for m in _TEX_RE.finditer(text):
        start = max(0, m.start() - 40)
        hits.append(text[start : m.end() + 40].strip())
    return hits


def check_tree(site: Path) -> int:
    posts_dir = site / "posts"
    html_files = sorted(posts_dir.rglob("*.html")) if posts_dir.is_dir() else []
    if not html_files:
        print(f"check_math: no post HTML under {posts_dir}", file=sys.stderr)
        return 1

    any_math = False
    failed = False
    for f in html_files:
        html = f.read_text(encoding="utf-8", errors="replace")
        for match in _MATH_WRAP.finditer(html):
            if not has_rendered_math(match.group()):
                print(f"check_math: missing static equation in {f}", file=sys.stderr)
                failed = True
                break
            any_math = True
        leaks = find_leaked_tex(html)
        if leaks:
            failed = True
            rel = f.relative_to(site)
            print(f"check_math: unconverted TeX in {rel}:", file=sys.stderr)
            for snip in leaks[:5]:
                print(f"    ...{snip}...", file=sys.stderr)

    if not any_math:
        print("check_math: no static equations found in posts", file=sys.stderr)
        failed = True

    return 1 if failed else 0


def main(argv: list[str]) -> int:
    site = Path(argv[1]) if len(argv) > 1 else Path("_site")
    return check_tree(site)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
