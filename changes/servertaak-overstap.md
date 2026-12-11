---
bump: minor
---

Servertaak 0010 voor de overstap: back-up van de oude database, hersteltest, importcontrole (droogloop) en echte import met Excel-rapport. Oude app en oude database blijven ongewijzigd; mislukt de import, dan start de oude app weer. `hardlopen:import --json` en `scripts/import-rapport.py` leveren het rapport.
