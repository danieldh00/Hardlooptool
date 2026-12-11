"""Maakt een Excel-rapport van de uitvoer van `php artisan hardlopen:import --json`.

Gebruik:
  python3 -I scripts/import-rapport.py <import.json> <rapport.xlsx>

Tabbladen: Samenvatting (per collectie oud, uniek, nieuw, afgewezen, verschillen), Streams en tokens, Meldingen
(afgewezen records en verschillen per id). Exitcode 1 als de import niet schoon is.
"""

import json
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

HEAD = PatternFill("solid", fgColor="DDEBF7")


def header(ws, titles):
    ws.append(titles)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True)
        cell.fill = HEAD
        cell.alignment = Alignment(vertical="top", wrap_text=True)


def main(src, out):
    with open(src, encoding="utf-8") as f:
        result = json.load(f)

    wb = Workbook()
    ws = wb.active
    ws.title = "Samenvatting"
    header(ws, ["Collectie", "Oud", "Uniek", "Nieuw", "Opgeschoond", "Nieuwer in nieuw", "Afgewezen", "Verschillen"])
    for name, r in result["collections"].items():
        ws.append([name, r["old"], r["unique"], r["new"], r["cleaned"], r["newer"], len(r["rejected"]), len(r["mismatches"])])
    ws.append([])
    ws.append(["Resultaat", "SCHOON" if result["ok"] else "NIET SCHOON", "Droogloop" if result.get("dryRun") else "Uitgevoerd"])
    ws.freeze_panes = "A2"
    ws.column_dimensions["A"].width = 18

    other = wb.create_sheet("Streams en tokens")
    header(other, ["Onderdeel", "Oud", "Overgenomen", "Zonder activiteit"])
    s = result["streams"]
    other.append(["Streams", s["old"], s["imported"], s["orphans"]])
    t = result.get("adminTokens", {"old": 0, "imported": 0})
    other.append(["Admin-tokens", t["old"], t["imported"], ""])
    other.column_dimensions["A"].width = 18

    notes = wb.create_sheet("Meldingen")
    header(notes, ["Collectie", "Id", "Soort", "Reden"])
    for name, r in result["collections"].items():
        for rej in r["rejected"]:
            notes.append([name, rej["id"], "afgewezen", rej["reason"]])
        for ident in r["mismatches"]:
            notes.append([name, ident, "verschilt van de bron", ""])
    if notes.max_row == 1:
        notes.append(["", "", "geen meldingen", ""])
    notes.column_dimensions["B"].width = 40
    notes.column_dimensions["D"].width = 60

    wb.save(out)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))
