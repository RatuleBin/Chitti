#!/usr/bin/env python3
"""Turn a text file into GitHub annotations: the lines shown on a workflow run's page and
returned by the checks API. An annotation survives where a full run log does not: the log is
served from a separate storage host that is not always reachable, and it expires with the run.

Usage: log-annotations.py <file> [--title TEXT] [--level notice|warning|error] [--max-chars N]

At most ten annotations are written (GitHub keeps ten of each kind per step); when the text is
longer, the last one says so.
"""
import argparse
import textwrap


def escape(text):
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A").replace("::", "%3A%3A")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("file", help="text file to show; - for stdin")
    parser.add_argument("--title", default="Details")
    parser.add_argument("--level", default="notice", choices=("notice", "warning", "error"))
    parser.add_argument("--max-chars", type=int, default=2600, help="most characters in one annotation")
    args = parser.parse_args()

    try:
        with open(args.file, encoding="utf-8", errors="replace") if args.file != "-" else __import__("sys").stdin as source:
            raw = source.read()
    except OSError as err:
        print(f"::{args.level} title={escape(args.title)}::{escape('Could not read ' + args.file + ': ' + str(err))}")
        return 0

    # GitHub shortens a line of about 256 characters or more without saying so, so long lines
    # are wrapped here instead (a row-per-table listing, for example, runs past that).
    chunks = []
    for line in raw.splitlines():
        for piece in textwrap.wrap(line.rstrip(), width=200) or [""]:
            piece = piece.strip()
            if not piece:
                continue
            # Every piece of a wrapped line is kept. Keeping only the last one, as an earlier
            # version of this loop did by mistake, dropped the beginning of every long line
            # without saying so.
            if chunks and len(chunks[-1]) + len(piece) + 1 <= args.max_chars:
                chunks[-1] += "\n" + piece
            else:
                chunks.append(piece)

    total = len(chunks)
    if total > 10:
        chunks = chunks[:10]
        chunks[-1] += "\n(only the first part is shown here; the rest is in the step log)"
    if total == 0:
        chunks = ["(nothing was written)"]

    for index, chunk in enumerate(chunks, 1):
        title = args.title if total <= 1 else f"{args.title} ({index}/{min(total, 10)})"
        print(f"::{args.level} title={escape(title)}::{escape(chunk)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
