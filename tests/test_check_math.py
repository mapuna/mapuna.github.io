from pathlib import Path

import scripts.check_math as cm

FIX = Path(__file__).parent / "math-fixtures"


def test_good_html_has_no_leaks():
    html = (FIX / "good.html").read_text(encoding="utf-8")
    assert cm.find_leaked_tex(html) == []


def test_bad_html_flags_unwrapped_display_math():
    html = (FIX / "bad.html").read_text(encoding="utf-8")
    leaks = cm.find_leaked_tex(html)
    assert any("$$" in x or "\\frac" in x for x in leaks)


def test_requires_static_math_and_accessible_markup():
    assert cm.has_rendered_math((FIX / "good.html").read_text())
    assert not cm.has_rendered_math(r'<span class="math inline">\(x\)</span>')


def test_check_tree_returns_nonzero_on_bad(tmp_path):
    posts = tmp_path / "_site" / "posts" / "p"
    posts.mkdir(parents=True)
    (posts / "index.html").write_text(
        (FIX / "bad.html").read_text(encoding="utf-8"), encoding="utf-8"
    )
    assert cm.check_tree(tmp_path / "_site") == 1


def test_check_tree_returns_zero_on_good(tmp_path):
    posts = tmp_path / "_site" / "posts" / "p"
    posts.mkdir(parents=True)
    (posts / "index.html").write_text(
        (FIX / "good.html").read_text(encoding="utf-8"), encoding="utf-8"
    )
    assert cm.check_tree(tmp_path / "_site") == 0
