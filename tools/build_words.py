#!/usr/bin/env python3
"""
בונה מחדש את web/js/words.js מתוך answers.txt ו-extra-valid.txt.
הרצה:  python tools/build_words.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS_JS = ROOT / "web" / "js" / "words.js"
ALPH = "אבגדהוזחטיכלמנסעפצקרשת"
FROM_FINAL = {"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"}


def read_list(path):
    out, bad = [], []
    for line in path.read_text(encoding="utf-8").splitlines():
        w = line.strip()
        if not w or w.startswith("#"):
            continue
        if not re.fullmatch(r"[א-ת]{5}", w) or re.search(r"[ךםןףץ].", w):
            bad.append(w)
            continue
        out.append("".join(FROM_FINAL.get(c, c) for c in w))
    return out, bad


def encode(w):
    return "".join(chr(97 + ALPH.index(c)) for c in w)


def main():
    raw = WORDS_JS.read_text(encoding="utf-8").split("window.NAHESH_WORDS=", 1)[1].strip().rstrip(";")
    data = json.loads(raw)
    valid = {data["v"][i:i + 5] for i in range(0, len(data["v"]), 5)}

    answers, bad1 = read_list(Path(__file__).parent / "answers.txt")
    extra, bad2 = read_list(Path(__file__).parent / "extra-valid.txt")
    if bad1 or bad2:
        print("שורות לא תקינות (לא 5 אותיות עבריות):", ", ".join(bad1 + bad2))
        sys.exit(1)

    seen, uniq = set(), []
    for w in answers:
        if w not in seen:
            seen.add(w)
            uniq.append(w)

    valid |= {encode(w) for w in uniq + extra}
    data = {"a": "".join(encode(w) for w in uniq), "v": "".join(sorted(valid))}
    WORDS_JS.write_text(
        "/* מאגר מילים: a = מילים לפתרון, v = מילון לבדיקת ניחושים. מקודד: כל אות עברית = אות לטינית (א=a ... ת=v) */\n"
        "window.NAHESH_WORDS=" + json.dumps(data) + ";\n",
        encoding="utf-8",
    )
    print(f"נשמר: {len(uniq)} מילים לפתרון, {len(valid)} מילים במילון")


if __name__ == "__main__":
    main()
