from __future__ import annotations

import csv
import html
import io
import zipfile
from .types import EngineConfig, Issue, RosterEntry


ROSTER_HEADERS = ["employee", "pod", "date", "status"]
ISSUE_HEADERS = ["code", "severity", "date", "message", "employee", "brand", "process"]


def _field(value: object, name: str, default: object = "") -> object:
    if isinstance(value, dict):
        return value.get(name, default)
    return getattr(value, name, default)


def _labels(rows: object) -> dict[str, str]:
    if not isinstance(rows, list):
        return {}
    return {
        str(_field(row, "id")): str(_field(row, "name", _field(row, "id")))
        for row in rows
        if _field(row, "id")
    }


def _roster_rows(config: EngineConfig, entries: list[RosterEntry], pods: object) -> list[list[str]]:
    people = {employee.id: employee for employee in config.employees}
    pod_names = _labels(pods)
    rows = [ROSTER_HEADERS]
    for entry in sorted(entries, key=lambda item: (item.date, item.employee_id)):
        employee = people.get(entry.employee_id)
        pod_id = employee.pod_id if employee else None
        rows.append([
            employee.name if employee else entry.employee_id,
            pod_names.get(pod_id or "", pod_id or ""),
            entry.date,
            entry.status,
        ])
    return rows


def _issue_rows(config: EngineConfig, issues: list[Issue], brands: object) -> list[list[str]]:
    people = {employee.id: employee.name for employee in config.employees}
    brand_names = _labels(brands)
    process_names = {process.id: process.name for process in config.processes}
    rows = [ISSUE_HEADERS]
    for issue in sorted(issues, key=lambda item: (item.date, item.severity, item.code, item.process_id or "")):
        rows.append([
            issue.code,
            issue.severity,
            issue.date,
            issue.message,
            people.get(issue.employee_id or "", issue.employee_id or ""),
            brand_names.get(issue.brand_id or "", issue.brand_id or ""),
            process_names.get(issue.process_id or "", issue.process_id or ""),
        ])
    return rows


def export_roster_csv(
    config: EngineConfig,
    entries: list[RosterEntry],
    issues: list[Issue],
    pods: object = None,
    brands: object = None,
) -> str:
    """Export roster rows followed by a clearly labelled issues section."""
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\n")
    for row in _roster_rows(config, entries, pods):
        writer.writerow(row)
    writer.writerow([])
    writer.writerow(["Issues"])
    for row in _issue_rows(config, issues, brands):
        writer.writerow(row)
    return buffer.getvalue()


def _column_name(index: int) -> str:
    name = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        name = chr(65 + remainder) + name
    return name


def _worksheet(rows: list[list[str]]) -> str:
    xml_rows = []
    for row_index, row in enumerate(rows, start=1):
        cells = []
        for column_index, value in enumerate(row, start=1):
            address = f"{_column_name(column_index)}{row_index}"
            safe_value = html.escape(str(value), quote=False)
            cells.append(f'<c r="{address}" t="inlineStr"><is><t xml:space="preserve">{safe_value}</t></is></c>')
        xml_rows.append(f'<row r="{row_index}">{"".join(cells)}</row>')
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(xml_rows)}</sheetData></worksheet>'
    )


def export_roster_xlsx(
    config: EngineConfig,
    entries: list[RosterEntry],
    issues: list[Issue],
    pods: object = None,
    brands: object = None,
) -> bytes:
    """Create a minimal valid XLSX workbook using only the Python standard library."""
    roster_xml = _worksheet(_roster_rows(config, entries, pods))
    issues_xml = _worksheet(_issue_rows(config, issues, brands))
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '</Types>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Roster" sheetId="1" r:id="rId1"/>'
        '<sheet name="Issues" sheetId="2" r:id="rId2"/></sheets></workbook>'
    )
    workbook_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        '</Relationships>'
    )
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", root_rels)
        archive.writestr("xl/workbook.xml", workbook)
        archive.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        archive.writestr("xl/worksheets/sheet1.xml", roster_xml)
        archive.writestr("xl/worksheets/sheet2.xml", issues_xml)
    return output.getvalue()
