"""Operations on project documents (``Extras.documents``)."""

from __future__ import annotations

import uuid
from typing import Any

from . import Ctx, OpError, op
from .processes import remove_dangling_cross_relations, update_cross_relation_names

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
    if not cleaned.get("dokumentart") and not cleaned.get("dtc"):
        raise OpError("Document type or DTC must not be empty")
    guid = str(uuid.uuid4())
    entry: dict[str, Any] = {
        "guid": guid,
        "dtc": cleaned.get("dtc", ""),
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
    new_dtc = cleaned["dtc"] if "dtc" in cleaned else entry.get("dtc", "")
    new_art = cleaned["dokumentart"] if "dokumentart" in cleaned else entry.get("dokumentart", "")
    if not new_art and not new_dtc:
        raise OpError("Document type or DTC must not be empty")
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
