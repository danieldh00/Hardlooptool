"""Vergelijkt twee sync-snapshots (oude app en nieuwe app) en maakt een Excel-rapport.

Gebruik:
  python3 -I scripts/vergelijk-sync.py <oud.json> <nieuw.json> <uitvoer.xlsx>

Beide bestanden zijn het antwoord van GET api/sync (zelfde vorm in oude en nieuwe app). Per collectie:
aantallen (levend en verwijderd), ontbrekende en extra id's en verschillen per veld. `changedAt` telt niet mee:
dat is servertijd van de laatste wijziging en verandert bij een import bewust. Het rapport bevat geen
veldwaarden van persoonlijke aard buiten de verschillen zelf; deel het alleen met de eigenaar.
"""

import json
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

IGNORE = {"changedAt"}
COLLECTIONS = ("trainings", "history", "profile", "activities")
HEAD = PatternFill("solid", fgColor="DDEBF7")


def load(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    return {name: {r["id"]: r for r in data.get(name, [])} for name in COLLECTIONS}


def short(value):
    text = json.dumps(value, ensure_ascii=False, sort_keys=True) if not isinstance(value, str) else value
    return text if len(text) <= 300 else text[:297] + "..."


def compare(old, new):
    summary, diffs = [], []
    for name in COLLECTIONS:
        o, n = old[name], new[name]
        missing = sorted(set(o) - set(n))
        extra = sorted(set(n) - set(o))
        changed = 0
        for rid in sorted(set(o) & set(n)):
            keys = (set(o[rid]) | set(n[rid])) - IGNORE
            fields = [k for k in sorted(keys) if o[rid].get(k) != n[rid].get(k)]
            if fields:
                changed += 1
                for k in fields:
                    diffs.append((name, rid, k, short(o[rid].get(k)), short(n[rid].get(k))))
        for rid in missing:
            diffs.append((name, rid, "(record)", "aanwezig", "ONTBREEKT"))
        for rid in extra:
            diffs.append((name, rid, "(record)", "ontbreekt", "extra in nieuw"))
        alive = lambda d: sum(1 for r in d.values() if not r.get("deleted"))
        verdict = "OK" if not (missing or extra or changed) else "VERSCHIL"
        summary.append((name, len(o), alive(o), len(n), alive(n), len(missing), len(extra), changed, verdict))
    return summary, diffs


def sheet(wb, title, header, rows, widths):
    ws = wb.create_sheet(title)
    ws.append(header)
    for cell in ws[1]:
        cell.font = Font(bold=True)
        cell.fill = HEAD
    for row in rows:
        ws.append(list(row))
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + i)].width = w
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "A2"
    return ws


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    old, new = load(sys.argv[1]), load(sys.argv[2])
    summary, diffs = compare(old, new)
    wb = Workbook()
    wb.remove(wb.active)
    sheet(wb, "Samenvatting", ["Collectie", "Oud totaal", "Oud levend", "Nieuw totaal", "Nieuw levend", "Ontbreekt in nieuw", "Extra in nieuw", "Records met verschil", "Uitkomst"], summary, [16, 12, 12, 13, 13, 18, 14, 20, 12])
    sheet(wb, "Verschillen", ["Collectie", "Id", "Veld", "Oud", "Nieuw"], diffs or [("-", "-", "-", "Geen verschillen", "-")], [14, 28, 18, 55, 55])
    wb.save(sys.argv[3])
    bad = [s for s in summary if s[-1] != "OK"]
    print(f"{len(diffs)} verschillen; collecties met verschil: {', '.join(s[0] for s in bad) or 'geen'}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
