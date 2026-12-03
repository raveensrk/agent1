# Publish the books

```bash
~/repos/agent1/scripts/publish_books          # every repo with a docs/ folder
~/repos/agent1/scripts/publish_books agent1   # only agent1
~/repos/agent1/scripts/publish_books --book agent1   # into agent1/docs/book
```

Open `~/repos/agent1/books/index.html`. The books folder is not committed.
With `--book` the book goes into the repo's own `docs/book/` instead, as HTML
(`docs/book/html/index.html`), a PDF and an EPUB; that folder ignores itself in
git, and the PDF needs Google Chrome. `/docs publish` runs this for you. It
needs pandoc 3 and GNU texi2any 7 on the PATH, and mmdc, d2 and dot for
diagrams. A broken internal link stops the build with the file and link named;
fix it and run again. `publish_books help` has every option. How books are put
together is in [Publishing](../design/08_publishing.md).

## The shareable page

```bash
cd ~/repos/agent1 && make html
```

This needs pandoc and writes `books/model_reviews.html`, one page of model and harness
reviews you can send to someone.

## One Markdown file

```bash
~/repos/agent1/scripts/publish_note notes.md          # writes notes.html
~/repos/agent1/scripts/publish_note --open notes.md   # and opens it
```

[publish_note](../../scripts/publish_note) publishes one Markdown file as one
HTML page in the GNU manual style: the gnu.org stylesheet, a table of
contents, numbered chapters. The title, author and date come from the file's
YAML title block. It needs pandoc 3 and GNU texi2any 7. `publish_note help`
has every option.

______________________________________________________________________

[Previous: Add a check](05_add_a_check.md) · [Next: Remove agent1](07_remove_agent1.md)
