# Publish an Obsidian Note

Use this workflow when Codex is asked to prepare or publish a post for Bits and Priors. This repository renders Quarto documents and deploys through the [Publish workflow](../.github/workflows/publish.yml) on pushes to `main`.

## Import the Note

1. Read the supplied Markdown file and identify the assets it references. Keep the Obsidian source intact. Choose a URL slug from the title and create `posts/<slug>/index.qmd`. If the slug is already in use, check whether the request is for an update before editing that post.
2. Use the front matter in the [authoring guide](../README.md#front-matter-template). Preserve the supplied title, author, date, and description when available. For an undated release, use the publication date. Use the note's subtitle or a short summary for a missing description and map topics to the blog's existing categories. Quarto displays the description in the title block. If it comes from a standalone subtitle at the start of the note, move that line into the front matter so it appears once. Copy only properties intended for the public post.
3. Keep the author's prose, references, and equation notation. Quarto accepts inline `$…$` and display `$$…$$`; check the rendered result before changing delimiters or whitespace. Use the existing MathJax macros and keep existing Quarto equation labels. Preserve manual section numbers when the note already uses them.
4. Adapt Obsidian-only syntax in the public copy. Remove `%%…%%` comments outside code. Turn image embeds such as `![[plot.png]]` into Markdown images with alt text and copy their files into the post directory. Resolve wiki links to confirmed public targets. Map callouts to Quarto callout blocks. Review note embeds, private links, and plugin-generated content individually before including any of it. Flag unresolved references and missing assets before publishing. Leave ordinary fenced code as examples unless the post is meant to execute it.

For syntax examples, see [Obsidian formatting](https://obsidian.md/help/obsidian-flavored-markdown), [Quarto math](https://quarto.org/docs/authoring/markdown-basics.html#equations), and [Quarto callouts](https://quarto.org/docs/authoring/callouts.html).

## Verify the Build

Run these from the repository root with the project's Python environment active.

```bash
python -m pytest tests/
quarto render
python scripts/check_math.py _site
grep -q 'class="post-nav"' _site/posts/colophon/index.html
```

Open the rendered post and check its headings, links, images, and equations. Confirm the post appears on the home page and in RSS. The math check detects unconverted TeX; use a browser preview to check actual MathJax typesetting when available. For posts with executable cells, follow the [freeze instructions](../README.md#code-cells-python).

## Publish and Confirm

For a prepare or preview request, hand back the post path and check results. For a publish request, stage the post, its assets, and any required freeze output. Review the staged diff for unrelated changes and private vault content. Commit and push through the repository's GitHub Pages publishing branch, `main`.

Look up the run for the commit that was pushed. Allow time for the run to appear, then watch its deployment.

```bash
gh run list --repo mapuna/mapuna.github.io --workflow publish.yml \
  --branch main --commit <commit-sha> --event push
gh run watch <run-id> --repo mapuna/mapuna.github.io --exit-status
```

After deployment succeeds, fetch `https://mapuna.github.io/posts/<slug>/` and verify the expected title. Report the live URL and the deployment result.
