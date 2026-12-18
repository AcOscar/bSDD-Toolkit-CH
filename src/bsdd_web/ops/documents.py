"""Operations on project documents (``Extras.documents``)."""

from __future__ import annotations

import re
import uuid
from typing import Any

from . import Ctx, DEFAULT_BWD16_CATEGORIES, DEFAULT_BWD16_SUBCATEGORIES, OpError, op
from .processes import remove_dangling_cross_relations, update_cross_relation_names

DTC_FIRST_LETTER_RE = re.compile(r"^[A-Za-z]")
BWD16_CODE3_RE = re.compile(r"^[A-Z][A-Z0-9]{2}$")


def _validate_dtc(dtc: str) -> str:
    val = (dtc or "").strip()
    if not val:
        raise OpError("DTC must not be empty")
    if not DTC_FIRST_LETTER_RE.match(val):
        raise OpError("The first character of DTC must be a letter")
    return val

DOCUMENT_FIELDS = (
    "dtc",
    "dokumentart",
    "ergaenzung",
    "format",
    "qualitaet",
    "dokumentation",
    "sia_phasen",
    "fachbereiche",
)


def document_display_name(entry: dict[str, Any]) -> str:
    dtc = (entry.get("dtc") or "").strip()
    art = (entry.get("dokumentart") or "").strip()
    if dtc and art:
        return f"{dtc} – {art}"
    return art or dtc or entry.get("guid", "")


def _find(items: list[dict[str, Any]], guid: str) -> dict[str, Any]:
    for item in items:
        if item["guid"] == guid:
            return item
    raise OpError("Document not found")


def _clean_fields(data: dict[str, Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    for k in DOCUMENT_FIELDS:
        if k in data:
            val = (data[k] or "").strip() if isinstance(data[k], str) else ""
            out[k] = val
    return out


@op("document.add")
def add_document(ctx: Ctx, data: dict[str, Any] | None = None, **kwargs: Any) -> str:
    raw = {**kwargs, **(data or {})}
    cleaned = _clean_fields(raw)
    dtc = _validate_dtc(cleaned.get("dtc", ""))
    guid = str(uuid.uuid4())
    entry: dict[str, Any] = {
        "guid": guid,
        "dtc": dtc,
        "dokumentart": cleaned.get("dokumentart", ""),
    }
    for k in DOCUMENT_FIELDS:
        if k in ("dtc", "dokumentart"):
            continue
        if cleaned.get(k):
            entry[k] = cleaned[k]
    ctx.extras.documents.append(entry)
    return guid


@op("document.update")
def update_document(ctx: Ctx, guid: str, data: dict[str, Any] | None = None, **kwargs: Any) -> None:
    entry = _find(ctx.extras.documents, guid)
    old_display = document_display_name(entry)
    raw = {**kwargs, **(data or {})}
    cleaned = _clean_fields(raw)
    new_dtc = _validate_dtc(cleaned["dtc"] if "dtc" in cleaned else entry.get("dtc", ""))
    new_art = cleaned["dokumentart"] if "dokumentart" in cleaned else entry.get("dokumentart", "")
    entry["dtc"] = new_dtc
    entry["dokumentart"] = new_art
    for k in DOCUMENT_FIELDS:
        if k in ("dtc", "dokumentart"):
            continue
        if k in cleaned:
            if cleaned[k]:
                entry[k] = cleaned[k]
            else:
                entry.pop(k, None)
    new_display = document_display_name(entry)
    if new_display != old_display:
        update_cross_relation_names(ctx, guid, new_display)


@op("document.remove")
def remove_document(ctx: Ctx, guid: str) -> None:
    _find(ctx.extras.documents, guid)
    ctx.extras.documents = [x for x in ctx.extras.documents if x["guid"] != guid]
    remove_dangling_cross_relations(ctx, guid)


@op("document.reorder")
def reorder_documents(ctx: Ctx, order: list[str]) -> None:
    by_guid = {x["guid"]: x for x in ctx.extras.documents}
    ordered = [by_guid[g] for g in order if g in by_guid]
    ordered.extend(x for x in ctx.extras.documents if x["guid"] not in order)
    ctx.extras.documents = ordered


@op("settings.set_bwd16_categories")
def set_bwd16_categories(ctx: Ctx, categories: list[dict[str, Any]]) -> None:
    """Replace the BWD16 1-letter DTC lookup table stored in project extras."""
    cleaned: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in categories:
        code = str(item.get("code") or "").strip().upper()
        label = str(item.get("label") or "").strip()
        if not code:
            raise OpError("BWD16 code must not be empty")
        if len(code) != 1 or not code.isascii() or not code.isalpha():
            raise OpError(f"BWD16 code '{code}' must be a single letter (A–Z)")
        if code in seen:
            raise OpError(f"Duplicate BWD16 code '{code}'")
        seen.add(code)
        cleaned.append({"code": code, "label": label})
    ctx.extras.bwd16_categories = cleaned


@op("settings.reset_bwd16_categories")
def reset_bwd16_categories(ctx: Ctx) -> None:
    ctx.extras.bwd16_categories = [dict(x) for x in DEFAULT_BWD16_CATEGORIES]


@op("settings.set_bwd16_subcategories")
def set_bwd16_subcategories(ctx: Ctx, subcategories: list[dict[str, Any]]) -> None:
    """Replace the BWD16 3-character DTC lookup table stored in project extras."""
    cleaned: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in subcategories:
        code = str(item.get("code") or "").strip().upper()
        label = str(item.get("label") or "").strip()
        if not code:
            raise OpError("BWD16 code must not be empty")
        if not BWD16_CODE3_RE.match(code):
            raise OpError(f"BWD16 code '{code}' must start with a letter and have 3 characters (e.g. V07)")
        if code in seen:
            raise OpError(f"Duplicate BWD16 code '{code}'")
        seen.add(code)
        cleaned.append({"code": code, "label": label})
    ctx.extras.bwd16_subcategories = cleaned


@op("settings.reset_bwd16_subcategories")
def reset_bwd16_subcategories(ctx: Ctx) -> None:
    ctx.extras.bwd16_subcategories = [dict(x) for x in DEFAULT_BWD16_SUBCATEGORIES]
