"""Convert the official FMM Mexicali 2027-1 spreadsheets into schedule rows.

Requires openpyxl. Run from web/: python tools/import-medicine-nutrition-2027-1.py
The source links are published at https://fmed.mxl.uabc.mx/horarios.php.
"""

import io
import json
import re
import unicodedata
import urllib.request
from collections import Counter
from datetime import time
from pathlib import Path

from openpyxl import load_workbook


DATA = Path(__file__).resolve().parents[1] / "src" / "data"
SOURCES = {
    "Medicina": "https://docs.google.com/spreadsheets/d/1HEQn4L5UQlOclUl3m8L_sPFC-PtHyKD2/edit?gid=127949111",
    "Nutrición": "https://docs.google.com/spreadsheets/d/1qcVLQqAMl79auTZncpbhAVKB5oZphlxRfjS6l0V_V1s/edit?gid=1787183904",
}
DAYS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]


def workbook(url):
    export = url.split("/edit", 1)[0] + "/export?format=xlsx"
    request = urllib.request.Request(export, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return load_workbook(io.BytesIO(response.read()), data_only=True)


def key(value):
    letters = unicodedata.normalize("NFD", value.casefold())
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in letters if not unicodedata.combining(c)))


def clock(value):
    if isinstance(value, time):
        return f"{value.hour:02d}:{value.minute:02d}"
    if isinstance(value, (int, float)):
        if not float(value).is_integer():
            parts = str(value).split(".")
            hour, minute = int(parts[0]), int(parts[1])
        else:
            hour, minute = divmod(int(value), 100)
        if 0 <= hour <= 23 and 0 <= minute < 60:
            return f"{hour:02d}:{minute:02d}"
    if isinstance(value, str):
        match = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", value)
        if match and int(match[1]) <= 23 and int(match[2]) < 60:
            return f"{int(match[1]):02d}:{int(match[2]):02d}"
        match = re.fullmatch(r"\s*(\d{1,2})\.(\d{2})\s*", value)
        if match and int(match[1]) <= 23 and int(match[2]) < 60:
            return f"{int(match[1]):02d}:{int(match[2]):02d}"
    return None


def row_for(group, code, kind, control, subject, teacher, sheet, sessions):
    return {
        "grupoPagina": group,
        "clave": code,
        "tipo": kind,
        "control": control,
        "materia": subject,
        "docente": teacher,
        "paginaPdf": sheet,
        "sesiones": sessions,
    }


def medicine(book):
    rows = []
    skipped = Counter()
    ambiguous_groups = set()
    for page, sheet in enumerate(book.worksheets[:9], 1):
        subject = code = group = None
        previous = None
        for cells in sheet.iter_rows(values_only=True):
            cells = list(cells) + [None] * max(0, 17 - len(cells))
            a, b = cells[:2]
            match = re.match(r"\s*(\d{5})\s+(.+)", str(b or ""))
            if match:
                code, subject = match[1], match[2].strip()
                group = None
                previous = None
                continue
            if str(a or "").strip().upper() == "GRUPO:":
                group = str(int(b)) if isinstance(b, (int, float)) else str(b or "").strip()
                previous = None
                continue
            if (isinstance(a, (int, float)) or (isinstance(a, str) and re.fullmatch(r"\d+\.\d+", a))) and isinstance(b, str) and b.strip():
                kind = {"clase": "C", "taller": "T", "laboratorio": "L"}.get(b.strip().casefold(), "P")
                teacher = str(cells[3] or "").strip()
                if teacher.casefold().startswith("vacante en el sistema pero los atenderá "):
                    teacher = re.sub(r"^vacante en el sistema pero los atenderá\s+", "", teacher, flags=re.I)
                elif teacher.casefold() == "vacante":
                    teacher = ""
                professor = str(int(cells[2])) if isinstance(cells[2], (int, float)) else key(teacher)
                subgroup = str(a).rstrip("0").rstrip(".") if isinstance(a, str) else str(int(a))
                previous = (subgroup, kind, teacher, professor)
            elif a is not None or b is not None:
                previous = None
            if not previous or not subject or not group:
                continue
            start, end = clock(cells[8]), clock(cells[9])
            day_indexes = [i for i in range(7) if str(cells[10 + i] or "").strip().lower() == "x"]
            if not start or not end or start >= end or not day_indexes:
                if isinstance(a, (int, float)) or (isinstance(a, str) and re.fullmatch(r"\d+\.\d+", a)):
                    skipped["without usable time/day"] += 1
                continue
            # Numbers such as 100–300 on an asynchronous Sunday block have no AM/PM.
            if (isinstance(cells[8], (int, float)) and int(cells[8]) < 600) or (isinstance(cells[9], (int, float)) and int(cells[9]) < 600):
                skipped["ambiguous numeric time"] += 1
                if previous[1] == "C":
                    ambiguous_groups.add((code, group))
                continue
            subgroup, kind, teacher, professor = previous
            current_group = subgroup.split(".")[0] if group == "41-43" else group
            control = f"{current_group}-{kind}-{subgroup}-{professor}"
            for index in day_indexes:
                rows.append(row_for(current_group, code, kind, control, subject, teacher, page,
                                    [{"dia": DAYS[index], "inicio": start, "fin": end}]))
    # Do not offer a workshop or lab if its shared lecture was excluded.
    rows = [row for row in rows if (row["clave"], row["grupoPagina"]) not in ambiguous_groups]
    return rows, skipped


def nutrition(book):
    # Each sheet has an explicit subject/code table below its half-hour grid.
    subjects = {}
    for sheet in book.worksheets:
        for row in sheet.iter_rows(values_only=True):
            if len(row) < 3 or not isinstance(row[1], (int, float)) or not isinstance(row[2], str):
                continue
            title = re.sub(r"\s*\(optativa compartida.*", "", row[2], flags=re.I).strip()
            subjects[key(title)] = (str(int(row[1])), title)
    aliases = {
        key("Nutrición en el paciente oncológico"): key("Nutrición en el Paciente Oncológico"),
        key("Programas computacionales para nutrición"): key("Programas Computacionales para Nutrición"),
        key("VIH: Manejo y Enfoque Nutricional"): key("VIH: Manejo y Enfoque Nutricional en el Paciente Adulto"),
        key("VIH"): key("VIH: Manejo y Enfoque Nutricional en el Paciente Adulto"),
        key("EN"): key("Educación Nutricional"),
        key("NCB"): key("Nutrición Clínica Básica"),
        key("NCA"): key("Nutrición Clínica Aplicada"),
    }
    # These appear in the published grid, but its subject/code table omits them.
    subjects[key("Medical English I")] = ("fmm-nut-medical-english-i", "Medical English I")
    subjects[key("Diabetes")] = ("fmm-nut-diabetes", "Diabetes")
    rows = []
    skipped = Counter()
    for page, sheet in enumerate(book.worksheets, 1):
        table_row = next((row[0].row for row in sheet.iter_rows(min_col=1, max_col=3)
                          if len(row) >= 3 and row[1].value == "Clave" and row[2].value == "Asignatura"), None)
        if table_row is None:
            raise ValueError(f"No subject table in {sheet.title}")
        merged = {rng.min_row * 100 + rng.min_col: rng for rng in sheet.merged_cells.ranges
                  if rng.min_row < table_row and rng.min_col >= 2 and rng.max_col <= 11}
        for line in sheet.iter_rows(min_row=4, max_row=table_row - 1, min_col=2, max_col=11):
            for cell in line:
                if not isinstance(cell.value, str) or not cell.value.strip() or not isinstance(sheet.cell(cell.row, 1).value, str):
                    continue
                text = cell.value.strip()
                first = text.splitlines()[0].strip()
                label, *first_teacher = re.split(r"\s*/\s*", first, maxsplit=1)
                title = re.split(r"\s*\u00b7\s*", label, maxsplit=1)[0].strip()
                abbreviation = re.match(r"^(NCB|NCA)\s+([1-8]-\d)\s+(.+)$", title, re.I)
                if abbreviation:
                    title = abbreviation[1]
                if title.startswith("Microbiología con Orientación a Alimentos Edgar "):
                    title = "Microbiología con Orientación a Alimentos"
                    first_teacher = ["Edgar Torres Maravilla"]
                found = subjects.get(aliases.get(key(title), key(title)))
                if not found:
                    skipped[f"unknown or unlabelled: {title}"] += 1
                    continue
                raw_kind = label[len(title):].casefold()
                kind = "L" if "laboratorio" in raw_kind else "T" if "taller" in raw_kind else "P" if "práctica" in raw_kind else "C"
                if abbreviation or title == "EN":
                    kind = "P"
                parts = [part.strip() for part in text.splitlines()]
                teacher = first_teacher[0].split("/")[0].strip() if first_teacher else (parts[1].lstrip("/ ") if len(parts) > 1 else "")
                teacher = re.sub(r"\s*\b[1-8]-[0-9]\b.*$", "", teacher).split("/")[0].strip()
                if teacher.casefold().startswith("grupo "):
                    teacher = ""
                if abbreviation:
                    teacher = ""  # Only a first name or nickname is printed in these blocks.
                group_match = re.search(r"\b([1-8])-(\d)\b", text)
                group = group_match[1] if group_match else "U"
                subgroup = group_match[0] if group_match else "unico"
                span = merged.get(cell.row * 100 + cell.column)
                last_row = span.max_row if span else cell.row
                start_label = str(sheet.cell(cell.row, 1).value)
                end_label = str(sheet.cell(last_row, 1).value)
                start_match = re.match(r"\s*(\d{1,2}:\d{2})\s*[–-]", start_label)
                end_match = re.search(r"[–-]\s*(\d{1,2}:\d{2})\s*$", end_label)
                start, end = clock(start_match[1]) if start_match else None, clock(end_match[1]) if end_match else None
                if not start or not end or start >= end:
                    skipped["without usable time"] += 1
                    continue
                day = DAYS[(cell.column - 2) // 2]
                code, subject = found
                control = f"{group}-{kind}-{subgroup}-{key(teacher)}"
                rows.append(row_for(group, code, kind, control, subject, teacher, page,
                                    [{"dia": day, "inicio": start, "fin": end}]))
    # Shared optatives appear on several semester sheets. Keep each real weekly session once.
    unique = {}
    for row in rows:
        identity = (row["clave"], row["control"], *row["sesiones"][0].values())
        unique.setdefault(identity, row)
    return list(unique.values()), skipped


def main():
    medical, medical_skipped = medicine(workbook(SOURCES["Medicina"]))
    nutrition_rows, nutrition_skipped = nutrition(workbook(SOURCES["Nutrición"]))
    if len(medical) < 700 or len(nutrition_rows) < 100:
        raise ValueError("Source structure changed; conversion is incomplete")
    programs = [
        {"campus": "Mexicali", "faculty": "Facultad de Medicina y Nutrición",
         "name": "Medicina", "urls": [SOURCES["Medicina"]], "rows": medical},
        {"campus": "Mexicali", "faculty": "Facultad de Medicina y Nutrición",
         "name": "Nutrición", "urls": [SOURCES["Nutrición"]], "rows": nutrition_rows},
    ]
    (DATA / "medicine-nutrition-2027-1.json").write_text(
        json.dumps(programs, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for name, rows, skipped in [("Medicina", medical, medical_skipped), ("Nutrición", nutrition_rows, nutrition_skipped)]:
        print(f"{name}: {len(rows)} sessions, {len(set(r['clave'] for r in rows))} subjects, skipped {dict(skipped)}")


if __name__ == "__main__":
    main()
