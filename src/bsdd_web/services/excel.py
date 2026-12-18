"""Excel (and JSON) exports: dictionary sheets plus Use Cases, Processes, Demand and Documents."""

from __future__ import annotations

import io
import json
import re
from typing import Any

import openpyxl
from bsdd_json import BsddClass, BsddClassProperty, BsddDictionary
from bsdd_json.utils import dictionary_utils as dict_utils
from openpyxl import Workbook, styles
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.worksheet.worksheet import Worksheet

from ..ops import DEFAULT_BWD16_CATEGORIES, DEFAULT_BWD16_SUBCATEGORIES, Extras
from ..ops.documents import document_display_name
from ..ops.helpers import GOP
from .i18n import t
from .loin import Selection
from .resolve import resolver_for

COLUMN_COUNT = 6
MAX_ENTRIES = 8
TABLE_STYLE = "TableStyleLight1"
_ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_SHEET_INVALID = re.compile(r"[\\/*?:\[\]]")


def _clean(value):
    if isinstance(value, str):
        return _ILLEGAL.sub("", value)
    return value


def _bwd16_code1(dtc: str) -> str:
    s = (dtc or "").strip()
    return s[0].upper() if s and s[0].isascii() and s[0].isalpha() else ""


def _bwd16_code3(dtc: str) -> str:
    compact = re.sub(r"\s+", "", dtc or "")
    return compact[:3].upper()


def _bwd16_maps(extras: Extras) -> tuple[dict[str, str], dict[str, str]]:
    cats = extras.bwd16_categories if extras.bwd16_categories is not None else DEFAULT_BWD16_CATEGORIES
    subs = extras.bwd16_subcategories if extras.bwd16_subcategories is not None else DEFAULT_BWD16_SUBCATEGORIES
    c1 = {str(x.get("code") or "").strip().upper(): str(x.get("label") or "").strip() for x in cats}
    c3 = {str(x.get("code") or "").strip().upper(): str(x.get("label") or "").strip() for x in subs}
    return c1, c3


def _target_kind_label(kind: str, lang: str) -> str:
    mapping = {
        "purpose": "Use Case",
        "process": "Process",
        "document": "Document",
        "gop": "Group of properties",
        "class_property": "Class property",
        "info_req": "Not linked",
        "external": "External",
    }
    return t(mapping.get(kind, "External"), lang)


def _purpose_code(uc: dict[str, Any]) -> str:
    return (uc.get("code") or uc.get("name") or "").strip()


def _purpose_label(uc: dict[str, Any]) -> str:
    code = (uc.get("code") or "").strip()
    name = (uc.get("name") or "").strip()
    if code and name and code != name:
        return f"{code} – {name}"
    return code or name or str(uc.get("guid") or "")


def _link_context(d: BsddDictionary, extras: Extras) -> dict[str, Any]:
    """Build lookup maps across Use Cases, Processes, Documents, LOIN specs, and Dictionary."""
    purposes = list((extras.loin or {}).get("purposes") or [])
    milestones = list((extras.loin or {}).get("milestones") or [])
    processes = list(extras.processes or [])
    documents = list(extras.documents or [])
    specs = (extras.loin or {}).get("specs") or {}

    purpose_by_guid = {p["guid"]: p for p in purposes if p.get("guid")}
    process_by_guid = {pr["guid"]: pr for pr in processes if pr.get("guid")}
    doc_by_guid = {doc["guid"]: doc for doc in documents if doc.get("guid")}
    milestone_by_guid = {m["guid"]: m for m in milestones if m.get("guid")}
    class_by_code = {c.Code: c for c in d.Classes}

    # Bidirectional Use Case <-> Process links
    uc_to_procs: dict[str, list[dict[str, Any]]] = {g: [] for g in purpose_by_guid}
    proc_to_ucs: dict[str, list[dict[str, Any]]] = {g: [] for g in process_by_guid}
    doc_used_by: dict[str, list[str]] = {g: [] for g in doc_by_guid}

    def _add_unique(bucket: list[dict[str, Any]], item: dict[str, Any]) -> None:
        if not any(x["guid"] == item["guid"] for x in bucket):
            bucket.append(item)

    for uc in purposes:
        ug = uc.get("guid")
        if not ug:
            continue
        for rel in uc.get("relations") or []:
            uri = rel.get("RelatedPurposeUri")
            if uri in process_by_guid:
                _add_unique(uc_to_procs[ug], process_by_guid[uri])
                _add_unique(proc_to_ucs[uri], uc)
            elif uri in doc_by_guid:
                label = _purpose_label(uc)
                if label not in doc_used_by[uri]:
                    doc_used_by[uri].append(label)

    for pr in processes:
        pg = pr.get("guid")
        if not pg:
            continue
        for rel in pr.get("relations") or []:
            uri = rel.get("RelatedProcessUri")
            if uri in purpose_by_guid:
                _add_unique(proc_to_ucs[pg], purpose_by_guid[uri])
                _add_unique(uc_to_procs[uri], pr)
            elif uri in doc_by_guid:
                label = f"{pr.get('name') or pg}"
                if label not in doc_used_by[uri]:
                    doc_used_by[uri].append(label)

    # LOIN milestones & classes per use case
    uc_milestones: dict[str, list[str]] = {g: [] for g in purpose_by_guid}
    uc_classes: dict[str, list[str]] = {g: [] for g in purpose_by_guid}
    for key, spec in specs.items():
        pg, _, mg = key.partition("|")
        if pg not in purpose_by_guid:
            continue
        classes = spec.get("classes") or []
        if classes:
            ms = milestone_by_guid.get(mg)
            if ms and ms["name"] not in uc_milestones[pg]:
                uc_milestones[pg].append(ms["name"])
            for code in classes:
                cls = class_by_code.get(code)
                cname = cls.Name if cls else code
                if cname not in uc_classes[pg]:
                    uc_classes[pg].append(cname)

    return {
        "purposes": purposes,
        "processes": processes,
        "documents": documents,
        "purpose_by_guid": purpose_by_guid,
        "process_by_guid": process_by_guid,
        "doc_by_guid": doc_by_guid,
        "class_by_code": class_by_code,
        "uc_to_procs": uc_to_procs,
        "proc_to_ucs": proc_to_ucs,
        "doc_used_by": doc_used_by,
        "uc_milestones": uc_milestones,
        "uc_classes": uc_classes,
    }


def _resolve_relation_target(
    rel: dict[str, Any],
    owner_kind: str,
    lctx: dict[str, Any],
) -> tuple[str, str, str, str]:
    """Return ``(relation_type, target_kind, target_name, target_uri)``."""
    uk = "RelatedProcessUri" if owner_kind == "process" else "RelatedPurposeUri"
    nk = "RelatedProcessName" if owner_kind == "process" else "RelatedPurposeName"
    rtype = str(rel.get("RelationType") or "")
    uri = str(rel.get(uk) or "")
    tkind = str(rel.get("RelatedTargetKind") or "")
    name = str(rel.get(nk) or "")

    if uri in lctx["purpose_by_guid"]:
        tkind = "purpose"
        name = _purpose_label(lctx["purpose_by_guid"][uri]) or name or uri
    elif uri in lctx["process_by_guid"]:
        tkind = "process"
        name = lctx["process_by_guid"][uri].get("name") or name or uri
    elif uri in lctx["doc_by_guid"]:
        tkind = "document"
        name = document_display_name(lctx["doc_by_guid"][uri])
    elif tkind == "info_req" or (not uri and rel.get("AttributeInfo")):
        tkind = "info_req"
        name = str(rel.get("AttributeInfo") or "")
    elif tkind in ("gop", "class_property"):
        attr_info = str(rel.get("AttributeInfo") or "").strip()
        target_label = name or uri
        name = f"{attr_info} → {target_label}" if attr_info else target_label
    else:
        tkind = tkind or "external"
        name = name or uri
    return rtype, tkind, name, uri


def _resolve_info_req_rows(
    d: BsddDictionary,
    resolve,
    entry: dict[str, Any],
    owner_kind: str,
    class_by_code: dict[str, BsddClass],
) -> list[dict[str, str]]:
    """Expand a Use Case or Process's Information Requirements (linked or unlinked) into structured rows."""
    uk = "RelatedProcessUri" if owner_kind == "process" else "RelatedPurposeUri"
    nk = "RelatedProcessName" if owner_kind == "process" else "RelatedPurposeName"
    rows: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    for rel in entry.get("relations") or []:
        uri = str(rel.get(uk) or "").strip()
        tkind = str(rel.get("RelatedTargetKind") or "")
        attr_info = str(rel.get("AttributeInfo") or "").strip()
        req = str(rel.get("Requirement") or "").strip()
        src = str(rel.get("DataSource") or "").strip()
        if not uri:
            if not attr_info:
                continue
            key = ("info_req", "", attr_info)
            if key in seen:
                continue
            seen.add(key)
            rows.append(
                {
                    "attribute_info": attr_info,
                    "kind": "info_req",
                    "class_name": "",
                    "pset": "",
                    "property": "",
                    "requirement": req,
                    "data_source": src,
                    "datatype": "",
                    "unit": "",
                    "values": "",
                    "definition": "",
                }
            )
            continue
        if tkind == "gop" or (uri in class_by_code and class_by_code[uri].ClassType == GOP):
            key = ("gop", uri, attr_info)
            if key in seen:
                continue
            seen.add(key)
            gop = class_by_code.get(uri)
            rows.append(
                {
                    "attribute_info": attr_info,
                    "kind": "gop",
                    "class_name": "",
                    "pset": gop.Name if gop else (rel.get(nk) or uri),
                    "property": "",
                    "requirement": req,
                    "data_source": src,
                    "datatype": "",
                    "unit": "",
                    "values": "",
                    "definition": (gop.Definition or "") if gop else "",
                }
            )
        elif tkind == "class_property" or "/" in uri:
            cls_code, _, cp_code = uri.partition("/")
            cls = class_by_code.get(cls_code)
            cp = next((x for x in cls.ClassProperties if x.Code == cp_code), None) if cls else None
            if not (tkind == "class_property" or cp is not None):
                continue
            key = ("class_property", uri, attr_info)
            if key in seen:
                continue
            seen.add(key)
            prop = resolve.property(cp) if cp else None
            values = (cp.AllowedValues if cp else None) or (prop.AllowedValues if prop else [])
            unit = (cp.Unit if cp else None) or (", ".join(prop.Units) if prop and prop.Units else "")
            rows.append(
                {
                    "attribute_info": attr_info,
                    "kind": "class_property",
                    "class_name": cls.Name if cls else cls_code,
                    "pset": (cp.PropertySet or "") if cp else "",
                    "property": (prop.Name if prop else cp.Code) if cp else (rel.get(nk) or cp_code),
                    "requirement": req,
                    "data_source": src,
                    "datatype": ((prop.DataType if prop else None) or "") if cp else "",
                    "unit": unit or "",
                    "values": "; ".join(v.Code for v in values) if values else "",
                    "definition": resolve.definition(cp) if cp else "",
                }
            )
    return rows


def _fmt_info_req_summary(label: str, req: str, src: str) -> str:
    meta = ", ".join(x for x in (req, src) if x)
    return f"{label} ({meta})" if meta else label


def _style_flat_table(sheet: Worksheet, builder: "_Builder", headers: list[str], rows: list[list[Any]], table_name: str) -> None:
    """Write a clean Excel table with styled header, wrap text and sensible column widths."""
    for c_idx, h in enumerate(headers, start=1):
        cell = sheet.cell(1, c_idx, _clean(h))
        cell.font = styles.Font(bold=True)
        cell.alignment = styles.Alignment(vertical="top", wrap_text=True)

    for r_idx, row_vals in enumerate(rows, start=2):
        for c_idx, val in enumerate(row_vals, start=1):
            cell = sheet.cell(r_idx, c_idx, _clean(val))
            cell.alignment = styles.Alignment(vertical="top", wrap_text=True)

    end_row = max(len(rows) + 1, 2)
    builder.create_table(sheet, (1, end_row), (1, len(headers)), table_name)

    for c_idx, h in enumerate(headers, start=1):
        max_len = len(str(h))
        for row_vals in rows:
            val = row_vals[c_idx - 1]
            if val:
                for line in str(val).splitlines():
                    max_len = max(max_len, len(line))
        sheet.column_dimensions[get_column_letter(c_idx)].width = min(max(max_len + 3, 12), 55)


class _Builder:
    def __init__(self, d: BsddDictionary, selection: Selection, lang: str):
        self.d = d
        self.sel = selection
        self.lang = lang
        self.resolve = resolver_for(d)
        self.table_names: set[str] = set()
        self.sheet_names: set[str] = set()
        self.children: dict[str | None, list[BsddClass]] = {}
        for c in d.Classes:
            self.children.setdefault(c.ParentClassCode, []).append(c)

    def table_name(self, name: str) -> str:
        base = dict_utils.slugify(name, delimiter="_") or "Table"
        base = re.sub(r"[^A-Za-z0-9_]", "_", base)
        if not re.match(r"[A-Za-z_]", base):
            base = f"T_{base}"
        base = base[:200]
        candidate, i = base, 2
        while candidate.lower() in self.table_names or re.fullmatch(r"[A-Za-z]{1,3}\d+", candidate):
            candidate = f"{base}_{i}"
            i += 1
        self.table_names.add(candidate.lower())
        return candidate

    def sheet_name(self, name: str) -> str:
        base = _SHEET_INVALID.sub("_", name or "Sheet").strip("'")[:31] or "Sheet"
        candidate, i = base, 2
        while candidate.lower() in self.sheet_names:
            suffix = f" ({i})"
            candidate = base[: 31 - len(suffix)] + suffix
            i += 1
        self.sheet_names.add(candidate.lower())
        return candidate

    def cell(self, sheet: Worksheet, row: int, col: int, value) -> None:
        sheet.cell(row, col, _clean(value))

    def draw_border(self, sheet: Worksheet, rows: tuple[int, int], cols: tuple[int, int]) -> None:
        thick = styles.Side(border_style="thick", color="FF000000")
        none = styles.Side(border_style=None)
        for r in range(rows[0], rows[1] + 1):
            for c in range(cols[0], cols[1] + 1):
                sheet.cell(r, c).border = styles.Border(
                    left=thick if c == cols[0] else none,
                    right=thick if c == cols[1] else none,
                    top=thick if r == rows[0] else none,
                    bottom=thick if r == rows[1] else none,
                )

    def fill_grey(self, sheet: Worksheet, rows: tuple[int, int], cols: tuple[int, int]) -> None:
        fill = styles.PatternFill(fill_type="solid", start_color="d9d9d9")
        for r in range(rows[0], rows[1] + 1):
            for c in range(cols[0], cols[1] + 1):
                sheet.cell(r, c).fill = fill

    def create_table(self, sheet: Worksheet, rows: tuple[int, int], cols: tuple[int, int], name: str) -> None:
        ref = f"{sheet.cell(rows[0], cols[0]).coordinate}:{sheet.cell(rows[1], cols[1]).coordinate}"
        table = Table(displayName=self.table_name(name), ref=ref)
        table.tableStyleInfo = TableStyleInfo(
            name=TABLE_STYLE,
            showFirstColumn=False,
            showLastColumn=False,
            showRowStripes=True,
            showColumnStripes=False,
        )
        sheet.add_table(table)

    def draw_class(self, c: BsddClass, row: int, col: int, sheet: Worksheet) -> int:
        lang = self.lang
        self.cell(sheet, row, col, t("Name", lang))
        self.cell(sheet, row, col + 1, c.Name)
        self.cell(sheet, row, col + 2, t("Parent Code", lang))
        self.cell(sheet, row, col + 3, c.ParentClassCode or "")
        self.cell(sheet, row + 1, col, t("Identifier", lang))
        self.cell(sheet, row + 1, col + 1, c.Code)
        self.cell(sheet, row + 2, col, t("Definition", lang))
        self.cell(sheet, row + 2, col + 1, c.Definition)
        headers = ["Property", "PropertySet", "Definition", "Datatype", "Values"]
        for i, h in enumerate(headers):
            self.cell(sheet, row + 3, col + i, t(h, lang))
        self.draw_border(sheet, (row, row + 2), (col, col + 4))
        self.fill_grey(sheet, (row, row + 2), (col, col + 4))
        start = row + 3
        props: list[BsddClassProperty] = sorted(
            (cp for cp in c.ClassProperties if self.sel.property_included(c, cp)),
            key=lambda cp: cp.PropertySet or "",
        )
        n = 0
        for n, cp in enumerate(props, start=1):
            prop = self.resolve.property(cp)
            values = cp.AllowedValues or (prop.AllowedValues if prop else [])
            self.cell(sheet, start + n, col, prop.Name if prop else cp.Code)
            self.cell(sheet, start + n, col + 1, cp.PropertySet)
            self.cell(sheet, start + n, col + 2, self.resolve.definition(cp))
            self.cell(sheet, start + n, col + 3, (prop.DataType if prop else None) or "IFCLABEL")
            self.cell(sheet, start + n, col + 4, "; ".join(v.Code for v in values))
        self.create_table(sheet, (start, start + n), (col, col + 4), c.Name)
        return start + n

    def descendants(self, c: BsddClass) -> list[BsddClass]:
        out: list[BsddClass] = []
        queue = list(self.children.get(c.Code, []))
        while queue:
            child = queue.pop(0)
            out.append(child)
            queue.extend(self.children.get(child.Code, []))
        return out

    def class_sheet(self, wb: Workbook, root: BsddClass) -> list[BsddClass]:
        sheet = wb.create_sheet(self.sheet_name(root.Name))
        row, col = 1, 1
        max_row = self.draw_class(root, row, col, sheet)
        exported = [root]
        items = 1
        col += COLUMN_COUNT
        for child in self.descendants(root):
            if not self.sel.class_included(child) or child.ClassType == "GroupOfProperties":
                continue
            exported.append(child)
            max_row = max(max_row, self.draw_class(child, row, col, sheet))
            col += COLUMN_COUNT
            items += 1
            if items >= MAX_ENTRIES:
                col, row, items = 1, max_row + 2, 0
        return exported

    def overview(self, sheet: Worksheet, classes: list[BsddClass]) -> None:
        sheet.title = self.sheet_name(t("Overview", self.lang))
        for i, h in enumerate(("Code", "Name", "Definition"), start=1):
            self.cell(sheet, 1, i, h)
        row = 1
        for row, c in enumerate(classes, start=2):
            self.cell(sheet, row, 1, c.Code.strip())
            self.cell(sheet, row, 2, c.Name.strip())
            self.cell(sheet, row, 3, c.Definition or "")
        if row == 1:
            row = 2
        self.create_table(sheet, (1, row), (1, 3), sheet.title)


# ------------------------------------------------------------------ Use Cases / Processes / Documents sheets


def _append_documents_sheet(
    wb: Workbook,
    builder: _Builder,
    extras: Extras,
    lctx: dict[str, Any],
    doc_guids: list[str] | None = None,
    sheet: Worksheet | None = None,
) -> int:
    lang = builder.lang
    c1_map, c3_map = _bwd16_maps(extras)
    docs = lctx["documents"]
    if doc_guids is not None:
        wanted = set(doc_guids)
        docs = [d for d in docs if d.get("guid") in wanted]
    ws = sheet or wb.create_sheet(builder.sheet_name(t("Documents", lang)))
    if sheet is not None:
        ws.title = builder.sheet_name(t("Documents", lang))
    headers = [
        t("BWD16 (1)", lang),
        t("BWD16 category", lang),
        t("BWD16 (3)", lang),
        t("BWD16 classification", lang),
        t("DTC", lang),
        t("Document type", lang),
        t("Supplement", lang),
        t("Format", lang),
        t("Quality", lang),
        t("Documentation", lang),
        t("SIA phases", lang),
        t("Disciplines", lang),
        t("Used by", lang),
    ]
    rows: list[list[Any]] = []
    for doc in docs:
        dtc = str(doc.get("dtc") or "")
        c1 = _bwd16_code1(dtc)
        c3 = _bwd16_code3(dtc)
        rows.append(
            [
                c1,
                c1_map.get(c1, ""),
                c3,
                c3_map.get(c3, ""),
                dtc,
                doc.get("dokumentart") or "",
                doc.get("ergaenzung") or "",
                doc.get("format") or "",
                doc.get("qualitaet") or "",
                doc.get("dokumentation") or "",
                doc.get("sia_phasen") or "",
                doc.get("fachbereiche") or "",
                ", ".join(lctx["doc_used_by"].get(doc.get("guid") or "", [])),
            ]
        )
    _style_flat_table(ws, builder, headers, rows, "Documents")
    return len(docs)


def _append_use_cases_sheets(
    wb: Workbook,
    builder: _Builder,
    d: BsddDictionary,
    extras: Extras,
    lctx: dict[str, Any],
    guids: list[str] | None = None,
    *,
    first_sheet: Worksheet | None = None,
    include_info_req_sheet: bool = True,
    include_roles_sheet: bool = True,
    include_relations_sheet: bool = False,
    include_linked_documents_sheet: bool = False,
    info_req_sheet_title: str = "Information requirements",
) -> int:
    lang = builder.lang
    purposes = lctx["purposes"]
    if guids is not None:
        wanted = set(guids)
        purposes = [p for p in purposes if p.get("guid") in wanted]

    ws = first_sheet or wb.create_sheet(builder.sheet_name(t("Use Cases", lang)))
    if first_sheet is not None:
        ws.title = builder.sheet_name(t("Use Cases", lang))

    headers = [
        t("Code", lang),
        t("Name", lang),
        t("Description", lang),
        t("Trigger", lang),
        t("Target benefit", lang),
        t("Results", lang),
        t("Tools / Data / Models / Formats", lang),
        t("Short process", lang),
        t("Operational data maintenance", lang),
        t("Interfaces", lang),
        t("Normative basis", lang),
        t("Roles / Responsibilities", lang),
        t("Processes", lang),
        t("Use Cases", lang),
        t("Documents", lang),
        t("Information requirements", lang),
        t("Groups of properties", lang),
        t("Class properties", lang),
        t("Relations", lang),
        t("Milestones (LOIN)", lang),
        t("Classes (LOIN)", lang),
        t("GUID", lang),
    ]
    rows: list[list[Any]] = []
    role_rows: list[list[Any]] = []
    info_req_rows: list[list[Any]] = []
    rel_rows: list[list[Any]] = []
    linked_doc_guids: list[str] = []

    for uc in purposes:
        ug = uc.get("guid") or ""
        uc_code = _purpose_code(uc)
        uc_name = (uc.get("name") or "").strip()
        uc_label = _purpose_label(uc)
        linked_procs = [p.get("name") or p.get("guid") or "" for p in lctx["uc_to_procs"].get(ug, [])]
        linked_ucs: list[str] = []
        linked_docs: list[str] = []
        rel_summary: list[str] = []
        for rel in uc.get("relations") or []:
            rtype, tkind, tname, turi = _resolve_relation_target(rel, "purpose", lctx)
            rel_summary.append(f"{rtype}: {tname}")
            rel_rows.append([uc_label, rtype, _target_kind_label(tkind, lang), tname, turi])
            if tkind == "purpose" and tname not in linked_ucs:
                linked_ucs.append(tname)
            if tkind == "document":
                if tname not in linked_docs:
                    linked_docs.append(tname)
                if turi in lctx["doc_by_guid"] and turi not in linked_doc_guids:
                    linked_doc_guids.append(turi)

        role_summary: list[str] = []
        for r_item in uc.get("roles") or []:
            role_txt = str(r_item.get("role") or "").strip()
            resp_txt = str(r_item.get("responsibilities") or "").strip()
            if not role_txt and not resp_txt:
                continue
            role_rows.append([uc_code, uc_name, role_txt, resp_txt])
            role_summary.append(f"{role_txt}: {resp_txt}" if role_txt and resp_txt else (role_txt or resp_txt))

        uc_info_reqs = _resolve_info_req_rows(d, builder.resolve, uc, "purpose", lctx["class_by_code"])
        info_summary = [
            _fmt_info_req_summary(
                item["attribute_info"] or item["property"] or item["pset"],
                item["requirement"],
                item["data_source"],
            )
            for item in uc_info_reqs
        ]
        gops = [_fmt_info_req_summary(item["pset"], item["requirement"], item["data_source"]) for item in uc_info_reqs if item["kind"] == "gop"]
        cps = [
            _fmt_info_req_summary(
                f"{item['class_name']} › {item['pset']} › {item['property']}" if item["pset"] else f"{item['class_name']} › {item['property']}",
                item["requirement"],
                item["data_source"],
            )
            for item in uc_info_reqs
            if item["kind"] == "class_property"
        ]
        for item in uc_info_reqs:
            info_req_rows.append(
                [
                    uc_label,
                    item["attribute_info"],
                    _target_kind_label(item["kind"], lang),
                    item["class_name"],
                    item["pset"],
                    item["property"],
                    item["requirement"],
                    item["data_source"],
                    item["datatype"],
                    item["unit"],
                    item["values"],
                    item["definition"],
                ]
            )

        rows.append(
            [
                uc_code,
                uc_name,
                uc.get("description") or "",
                uc.get("trigger") or "",
                uc.get("target_benefit") or "",
                uc.get("results") or "",
                uc.get("tools_data_models_formats") or "",
                uc.get("short_process") or "",
                uc.get("operational_data_maintenance") or "",
                uc.get("interfaces") or "",
                uc.get("normative_basis") or "",
                "\n".join(role_summary),
                "\n".join(linked_procs),
                "\n".join(linked_ucs),
                "\n".join(linked_docs),
                "\n".join(info_summary),
                "\n".join(gops),
                "\n".join(cps),
                "\n".join(rel_summary),
                ", ".join(lctx["uc_milestones"].get(ug, [])),
                ", ".join(lctx["uc_classes"].get(ug, [])),
                ug,
            ]
        )
    _style_flat_table(ws, builder, headers, rows, "UseCases")

    if include_roles_sheet and role_rows:
        roles_ws = wb.create_sheet(builder.sheet_name(t("Roles / Responsibilities", lang)))
        roles_headers = [
            t("Code", lang),
            t("Use Case", lang),
            t("Role", lang),
            t("Responsibilities", lang),
        ]
        _style_flat_table(roles_ws, builder, roles_headers, role_rows, "UseCaseRoles")

    if include_info_req_sheet and info_req_rows:
        ir_ws = wb.create_sheet(builder.sheet_name(t(info_req_sheet_title, lang)))
        ir_headers = [
            t("Use Case", lang),
            t("Attribute / Information", lang),
            t("Kind", lang),
            t("Class", lang),
            t("PropertySet", lang),
            t("Property", lang),
            t("Requirement", lang),
            t("Data source", lang),
            t("Datatype", lang),
            t("Unit", lang),
            t("Values", lang),
            t("Definition", lang),
        ]
        _style_flat_table(ir_ws, builder, ir_headers, info_req_rows, "UseCaseInfoReq")

    if include_relations_sheet and rel_rows:
        rel_ws = wb.create_sheet(builder.sheet_name(t("Relations", lang)))
        rel_headers = [
            t("Use Case", lang),
            t("Relation type", lang),
            t("Target type", lang),
            t("Target", lang),
            t("Target URI / GUID", lang),
        ]
        _style_flat_table(rel_ws, builder, rel_headers, rel_rows, "UseCaseRelations")

    if include_linked_documents_sheet and linked_doc_guids:
        _append_documents_sheet(wb, builder, extras, lctx, doc_guids=linked_doc_guids)

    return len(purposes)


def _append_processes_sheets(
    wb: Workbook,
    builder: _Builder,
    d: BsddDictionary,
    extras: Extras,
    lctx: dict[str, Any],
    guids: list[str] | None = None,
    *,
    first_sheet: Worksheet | None = None,
    include_demand_sheet: bool = True,
    include_relations_sheet: bool = False,
    include_linked_documents_sheet: bool = False,
    demand_sheet_title: str = "Information requirements",
) -> int:
    lang = builder.lang
    processes = lctx["processes"]
    if guids is not None:
        wanted = set(guids)
        processes = [pr for pr in processes if pr.get("guid") in wanted]

    ws = first_sheet or wb.create_sheet(builder.sheet_name(t("Processes", lang)))
    if first_sheet is not None:
        ws.title = builder.sheet_name(t("Processes", lang))

    headers = [
        t("Name", lang),
        t("ARIS process", lang),
        t("Description", lang),
        t("Short process", lang),
        t("Use Cases", lang),
        t("Documents", lang),
        t("Information requirements", lang),
        t("Groups of properties", lang),
        t("Class properties", lang),
        t("Relations", lang),
        t("GUID", lang),
    ]
    rows: list[list[Any]] = []
    demand_rows: list[list[Any]] = []
    rel_rows: list[list[Any]] = []
    linked_doc_guids: list[str] = []

    for pr in processes:
        pg = pr.get("guid") or ""
        pr_name = pr.get("name") or ""
        aris = pr.get("aris_process") or ""
        linked_ucs = [_purpose_label(u) for u in lctx["proc_to_ucs"].get(pg, [])]
        linked_docs: list[str] = []
        rel_summary: list[str] = []
        for rel in pr.get("relations") or []:
            rtype, tkind, tname, turi = _resolve_relation_target(rel, "process", lctx)
            rel_summary.append(f"{rtype}: {tname}")
            rel_rows.append([pr_name, rtype, _target_kind_label(tkind, lang), tname, turi])
            if tkind == "document":
                if tname not in linked_docs:
                    linked_docs.append(tname)
                if turi in lctx["doc_by_guid"] and turi not in linked_doc_guids:
                    linked_doc_guids.append(turi)

        pr_demand = _resolve_info_req_rows(d, builder.resolve, pr, "process", lctx["class_by_code"])
        info_summary = [
            _fmt_info_req_summary(
                item["attribute_info"] or item["property"] or item["pset"],
                item["requirement"],
                item["data_source"],
            )
            for item in pr_demand
        ]
        gops = [_fmt_info_req_summary(item["pset"], item["requirement"], item["data_source"]) for item in pr_demand if item["kind"] == "gop"]
        cps = [
            _fmt_info_req_summary(
                f"{item['class_name']} › {item['pset']} › {item['property']}" if item["pset"] else f"{item['class_name']} › {item['property']}",
                item["requirement"],
                item["data_source"],
            )
            for item in pr_demand
            if item["kind"] == "class_property"
        ]
        for item in pr_demand:
            demand_rows.append(
                [
                    pr_name,
                    aris,
                    item["attribute_info"],
                    _target_kind_label(item["kind"], lang),
                    item["class_name"],
                    item["pset"],
                    item["property"],
                    item["requirement"],
                    item["data_source"],
                    item["datatype"],
                    item["unit"],
                    item["values"],
                    item["definition"],
                ]
            )

        rows.append(
            [
                pr_name,
                aris,
                pr.get("description") or "",
                pr.get("short_process") or "",
                "\n".join(linked_ucs),
                "\n".join(linked_docs),
                "\n".join(info_summary),
                "\n".join(gops),
                "\n".join(cps),
                "\n".join(rel_summary),
                pg,
            ]
        )

    _style_flat_table(ws, builder, headers, rows, "Processes")

    if include_demand_sheet and demand_rows:
        dem_ws = wb.create_sheet(builder.sheet_name(t(demand_sheet_title, lang)))
        dem_headers = [
            t("Process", lang),
            t("ARIS process", lang),
            t("Attribute / Information", lang),
            t("Kind", lang),
            t("Class", lang),
            t("PropertySet", lang),
            t("Property", lang),
            t("Requirement", lang),
            t("Data source", lang),
            t("Datatype", lang),
            t("Unit", lang),
            t("Values", lang),
            t("Definition", lang),
        ]
        _style_flat_table(dem_ws, builder, dem_headers, demand_rows, "ProcessInfoReq")

    if include_relations_sheet and rel_rows:
        rel_ws = wb.create_sheet(builder.sheet_name(t("Relations", lang)))
        rel_headers = [
            t("Process", lang),
            t("Relation type", lang),
            t("Target type", lang),
            t("Target", lang),
            t("Target URI / GUID", lang),
        ]
        _style_flat_table(rel_ws, builder, rel_headers, rel_rows, "ProcessRelations")

    if include_linked_documents_sheet and linked_doc_guids:
        _append_documents_sheet(wb, builder, extras, lctx, doc_guids=linked_doc_guids)

    return len(processes)


# ------------------------------------------------------------------ Public export entry points


def export_excel(
    d: BsddDictionary,
    selection: Selection,
    lang: str = "en",
    *,
    extras: Extras | None = None,
    include_use_cases: bool = False,
    include_processes: bool = False,
    include_documents: bool = False,
) -> tuple[bytes, int]:
    """Return the xlsx bytes and the number of exported classes."""
    builder = _Builder(d, selection, lang)
    classes = [c for c in d.Classes if selection.class_included(c) and c.ClassType != "GroupOfProperties"]
    codes = {c.Code for c in classes}
    # a "root" is a selected class without a selected ancestor
    roots = []
    index = {c.Code: c for c in d.Classes}
    for c in classes:
        parent = c.ParentClassCode
        has_selected_ancestor = False
        seen = set()
        while parent and parent not in seen:
            seen.add(parent)
            if parent in codes:
                has_selected_ancestor = True
                break
            parent = index[parent].ParentClassCode if parent in index else None
        if not has_selected_ancestor:
            roots.append(c)
    wb = openpyxl.Workbook()
    overview = wb.active
    exported: list[BsddClass] = []
    for root in roots:
        exported.extend(builder.class_sheet(wb, root))
    builder.overview(overview, exported)

    if extras is not None and (include_use_cases or include_processes or include_documents):
        lctx = _link_context(d, extras)
        if include_use_cases:
            _append_use_cases_sheets(
                wb,
                builder,
                d,
                extras,
                lctx,
                include_info_req_sheet=True,
                info_req_sheet_title="Use Case Information requirements",
            )
        if include_processes:
            _append_processes_sheets(
                wb,
                builder,
                d,
                extras,
                lctx,
                include_demand_sheet=True,
                demand_sheet_title="Process Information requirements",
            )
        if include_documents:
            _append_documents_sheet(wb, builder, extras, lctx)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), len(exported)


def export_use_cases_excel(
    d: BsddDictionary,
    extras: Extras,
    lang: str = "en",
    guids: list[str] | None = None,
) -> tuple[bytes, int]:
    """Export Use Cases (with Information requirements, Relations and linked Documents) as an Excel workbook."""
    lctx = _link_context(d, extras)
    purposes = lctx["purposes"] if guids is None else [p for p in lctx["purposes"] if p.get("guid") in set(guids)]
    if not purposes:
        raise ValueError("No use cases selected")
    builder = _Builder(d, Selection(everything=True), lang)
    wb = openpyxl.Workbook()
    count = _append_use_cases_sheets(
        wb,
        builder,
        d,
        extras,
        lctx,
        guids=guids,
        first_sheet=wb.active,
        include_info_req_sheet=True,
        include_relations_sheet=True,
        include_linked_documents_sheet=True,
        info_req_sheet_title="Information requirements",
    )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), count


def export_use_cases_json(
    d: BsddDictionary,
    extras: Extras,
    guids: list[str] | None = None,
) -> tuple[bytes, int]:
    """Export Use Cases (with resolved links, information requirements & referenced documents) as JSON."""
    lctx = _link_context(d, extras)
    c1_map, c3_map = _bwd16_maps(extras)
    resolve = resolver_for(d)
    purposes = lctx["purposes"] if guids is None else [p for p in lctx["purposes"] if p.get("guid") in set(guids)]
    if not purposes:
        raise ValueError("No use cases selected")
    items = []
    referenced_docs: dict[str, dict[str, Any]] = {}
    for uc in purposes:
        ug = uc.get("guid") or ""
        entry = dict(uc)
        entry["linked_processes"] = [
            {"guid": p["guid"], "name": p.get("name") or "", "aris_process": p.get("aris_process") or ""}
            for p in lctx["uc_to_procs"].get(ug, [])
        ]
        linked_ucs = []
        linked_docs = []
        for rel in uc.get("relations") or []:
            uri = rel.get("RelatedPurposeUri")
            if uri in lctx["purpose_by_guid"]:
                other = lctx["purpose_by_guid"][uri]
                if not any(x["guid"] == other["guid"] for x in linked_ucs):
                    linked_ucs.append({"guid": other["guid"], "code": _purpose_code(other), "name": other.get("name") or ""})
            elif uri in lctx["doc_by_guid"]:
                doc = lctx["doc_by_guid"][uri]
                dtc = str(doc.get("dtc") or "")
                c1, c3 = _bwd16_code1(dtc), _bwd16_code3(dtc)
                enriched_doc = {
                    **doc,
                    "bwd16_code1": c1,
                    "bwd16_category": c1_map.get(c1, ""),
                    "bwd16_code3": c3,
                    "bwd16_classification": c3_map.get(c3, ""),
                }
                linked_docs.append({"guid": doc["guid"], "dtc": dtc, "dokumentart": doc.get("dokumentart") or ""})
                referenced_docs[doc["guid"]] = enriched_doc
        entry["linked_use_cases"] = linked_ucs
        entry["information_requirements"] = _resolve_info_req_rows(d, resolve, uc, "purpose", lctx["class_by_code"])
        entry["linked_documents"] = linked_docs
        entry["loin_milestones"] = lctx["uc_milestones"].get(ug, [])
        entry["loin_classes"] = lctx["uc_classes"].get(ug, [])
        items.append(entry)

    payload = {
        "dictionary": {
            "OrganizationCode": d.OrganizationCode,
            "DictionaryCode": d.DictionaryCode,
            "DictionaryName": d.DictionaryName,
            "DictionaryVersion": d.DictionaryVersion,
            "LanguageIsoCode": d.LanguageIsoCode,
        },
        "use_cases": items,
        "documents": list(referenced_docs.values()),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"), len(items)


def export_processes_excel(
    d: BsddDictionary,
    extras: Extras,
    lang: str = "en",
    guids: list[str] | None = None,
) -> tuple[bytes, int]:
    """Export Processes (with Information requirements, Relations and linked Documents) as an Excel workbook."""
    lctx = _link_context(d, extras)
    processes = lctx["processes"] if guids is None else [p for p in lctx["processes"] if p.get("guid") in set(guids)]
    if not processes:
        raise ValueError("No processes selected")
    builder = _Builder(d, Selection(everything=True), lang)
    wb = openpyxl.Workbook()
    count = _append_processes_sheets(
        wb,
        builder,
        d,
        extras,
        lctx,
        guids=guids,
        first_sheet=wb.active,
        include_demand_sheet=True,
        include_relations_sheet=True,
        include_linked_documents_sheet=True,
        demand_sheet_title="Information requirements",
    )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), count


def export_processes_json(
    d: BsddDictionary,
    extras: Extras,
    guids: list[str] | None = None,
) -> tuple[bytes, int]:
    """Export Processes (with resolved Use Cases, Information requirements and linked Documents) as JSON."""
    lctx = _link_context(d, extras)
    c1_map, c3_map = _bwd16_maps(extras)
    resolve = resolver_for(d)
    processes = lctx["processes"] if guids is None else [p for p in lctx["processes"] if p.get("guid") in set(guids)]
    if not processes:
        raise ValueError("No processes selected")
    items = []
    referenced_docs: dict[str, dict[str, Any]] = {}
    for pr in processes:
        pg = pr.get("guid") or ""
        entry = dict(pr)
        entry["linked_use_cases"] = [
            {"guid": u["guid"], "code": _purpose_code(u), "name": u.get("name") or ""}
            for u in lctx["proc_to_ucs"].get(pg, [])
        ]
        entry["information_requirements"] = _resolve_info_req_rows(d, resolve, pr, "process", lctx["class_by_code"])
        linked_docs = []
        for rel in pr.get("relations") or []:
            uri = rel.get("RelatedProcessUri")
            if uri in lctx["doc_by_guid"]:
                doc = lctx["doc_by_guid"][uri]
                dtc = str(doc.get("dtc") or "")
                c1, c3 = _bwd16_code1(dtc), _bwd16_code3(dtc)
                enriched_doc = {
                    **doc,
                    "bwd16_code1": c1,
                    "bwd16_category": c1_map.get(c1, ""),
                    "bwd16_code3": c3,
                    "bwd16_classification": c3_map.get(c3, ""),
                }
                linked_docs.append({"guid": doc["guid"], "dtc": dtc, "dokumentart": doc.get("dokumentart") or ""})
                referenced_docs[doc["guid"]] = enriched_doc
        entry["linked_documents"] = linked_docs
        items.append(entry)

    payload = {
        "dictionary": {
            "OrganizationCode": d.OrganizationCode,
            "DictionaryCode": d.DictionaryCode,
            "DictionaryName": d.DictionaryName,
            "DictionaryVersion": d.DictionaryVersion,
            "LanguageIsoCode": d.LanguageIsoCode,
        },
        "processes": items,
        "documents": list(referenced_docs.values()),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"), len(items)
