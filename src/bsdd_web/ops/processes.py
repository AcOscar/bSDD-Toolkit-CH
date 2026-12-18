"""Operations on project processes (``Extras.processes``) and cross-relations with Use Cases."""

from __future__ import annotations

import uuid
from typing import Any

from bsdd_json.utils import property_utils as prop_utils

from . import Ctx, OpError, op
from .helpers import GOP

ENTRY_TEXT_FIELDS = (
    "description",
    "trigger",
    "target_benefit",
    "results",
    "tools_data_models_formats",
    "short_process",
    "operational_data_maintenance",
    "interfaces",
    "normative_basis",
)

PROCESS_TEXT_FIELDS = (
    "description",
    "short_process",
    "aris_process",
)

ENTRY_RELATION_TYPES = {
    "HasReference",
    "IsEqualTo",
    "IsSimilarTo",
    "IsParentOf",
    "IsChildOf",
    "HasPart",
    "IsPartOf",
}

ENTRY_INVERSE = {
    "IsChildOf": "IsParentOf",
    "IsParentOf": "IsChildOf",
    "HasPart": "IsPartOf",
    "IsPartOf": "HasPart",
    "IsEqualTo": "IsEqualTo",
    "IsSimilarTo": "IsSimilarTo",
}


def _name(name: str) -> str:
    name = (name or "").strip()
    if not name:
        raise OpError("Name must not be empty")
    return name


def _find(items: list[dict[str, Any]], guid: str) -> dict[str, Any]:
    for item in items:
        if item["guid"] == guid:
            return item
    raise OpError("Entry not found")


def _uri_key(kind: str) -> str:
    return "RelatedProcessUri" if kind == "process" else "RelatedPurposeUri"


def _name_key(kind: str) -> str:
    return "RelatedProcessName" if kind == "process" else "RelatedPurposeName"


def _purposes_of(ctx: Ctx) -> list[dict[str, Any]]:
    purposes = ctx.extras.loin.get("purposes")
    return purposes if isinstance(purposes, list) else []


def purpose_display_name(entry: dict[str, Any]) -> str:
    code = (entry.get("code") or "").strip()
    name = (entry.get("name") or "").strip()
    if code and name and code != name:
        return f"{code} – {name}"
    return code or name or entry.get("guid", "")


def _target_lookup(ctx: Ctx) -> dict[str, tuple[str, dict[str, Any]]]:
    """Map GUID -> (target_kind, entry) across both Use Cases and Processes."""
    out: dict[str, tuple[str, dict[str, Any]]] = {}
    for p in _purposes_of(ctx):
        out[p["guid"]] = ("purpose", p)
    for pr in ctx.extras.processes:
        out[pr["guid"]] = ("process", pr)
    return out


def _cp_display_name(ctx: Ctx, cls, cp) -> str:
    prop_name = prop_utils.get_name(cp) or cp.Code
    if cp.PropertySet:
        return f"{cls.Name} › {cp.PropertySet} › {prop_name}"
    return f"{cls.Name} › {prop_name}"


def _demand_target_lookup(ctx: Ctx) -> dict[str, tuple[str, str]]:
    """Map ref -> (target_kind, display_name) for Groups of Properties and ClassProperties."""
    out: dict[str, tuple[str, str]] = {}
    for cls in ctx.d.Classes:
        if cls.ClassType == GOP:
            out[cls.Code] = ("gop", cls.Name)
        else:
            for cp in cls.ClassProperties:
                out[f"{cls.Code}/{cp.Code}"] = ("class_property", _cp_display_name(ctx, cls, cp))
    return out


def refresh_process_demand_names(ctx: Ctx) -> None:
    """Keep cached target names for GOP / ClassProperty relations in sync with dictionary renames."""
    demand = _demand_target_lookup(ctx)
    if not demand:
        return
    for pr in ctx.extras.processes:
        for rel in pr.get("relations") or []:
            ref = rel.get("RelatedProcessUri")
            if ref in demand:
                tkind, dname = demand[ref]
                rel["RelatedTargetKind"] = tkind
                rel["RelatedProcessName"] = dname
    for uc in _purposes_of(ctx):
        for rel in uc.get("relations") or []:
            ref = rel.get("RelatedPurposeUri")
            if ref in demand:
                tkind, dname = demand[ref]
                rel["RelatedTargetKind"] = tkind
                rel["RelatedPurposeName"] = dname


def _document_display_name(entry: dict[str, Any]) -> str:
    dtc = (entry.get("dtc") or "").strip()
    art = (entry.get("dokumentart") or "").strip()
    if dtc and art:
        return f"{dtc} – {art}"
    return art or dtc or entry.get("guid", "")


def _document_lookup(ctx: Ctx) -> dict[str, str]:
    return {d["guid"]: _document_display_name(d) for d in ctx.extras.documents}


def resolve_entry_relations(ctx: Ctx, owner_kind: str, raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    targets = _target_lookup(ctx)
    docs = _document_lookup(ctx)
    demand = _demand_target_lookup(ctx)
    uk = _uri_key(owner_kind)
    nk = _name_key(owner_kind)
    out: list[dict[str, Any]] = []
    for item in raw:
        target = (item.get(uk) or "").strip()
        attr_info = (item.get("AttributeInfo") or "").strip()
        if not target and not attr_info:
            raise OpError("Relation target or attribute/information must not be empty")
        default_ref = (
            bool(attr_info)
            or target in demand
            or target in docs
            or (owner_kind == "purpose" and target in targets)
        )
        rtype = (item.get("RelationType") or ("HasReference" if default_ref else "")).strip()
        if rtype not in ENTRY_RELATION_TYPES:
            raise OpError(f"Invalid relation type '{rtype}'")
        rel: dict[str, Any] = {"RelationType": rtype, uk: target}
        if not target and attr_info:
            rel["RelatedTargetKind"] = "info_req"
        elif target in targets:
            tkind, tentry = targets[target]
            rel[nk] = purpose_display_name(tentry) if tkind == "purpose" else tentry["name"]
            rel["RelatedTargetKind"] = tkind
        elif target in docs:
            rel[nk] = docs[target]
            rel["RelatedTargetKind"] = "document"
        elif target in demand:
            tkind, dname = demand[target]
            rel[nk] = dname
            rel["RelatedTargetKind"] = tkind
        else:
            if item.get(nk):
                rel[nk] = str(item[nk]).strip()
            if item.get("RelatedTargetKind") in ("purpose", "process", "gop", "class_property", "document", "info_req"):
                rel["RelatedTargetKind"] = item["RelatedTargetKind"]
        if attr_info:
            rel["AttributeInfo"] = attr_info
        if item.get("Requirement"):
            rel["Requirement"] = str(item["Requirement"]).strip()
        if item.get("DataSource"):
            rel["DataSource"] = str(item["DataSource"]).strip()
        if item.get("OwnedUri"):
            rel["OwnedUri"] = str(item["OwnedUri"]).strip()
        out.append(rel)
    return out


def sync_entry_inverse(
    ctx: Ctx,
    owner_kind: str,
    start: dict[str, Any],
    old: list[dict[str, Any]],
    new: list[dict[str, Any]],
) -> None:
    """Sync inverse relations across Processes and Use Cases."""
    targets = _target_lookup(ctx)
    uk = _uri_key(owner_kind)
    old_keys = {(r.get(uk, ""), r.get("RelationType", "")) for r in old}
    new_keys = {(r.get(uk, ""), r.get("RelationType", "")) for r in new}
    start_guid = start["guid"]
    for rels, mode in ((old, "remove"), (new, "add")):
        for rel in rels:
            target_ref = rel.get(uk, "")
            rtype = rel.get("RelationType", "")
            key = (target_ref, rtype)
            if mode == "remove" and key in new_keys:
                continue
            if mode == "add" and key in old_keys:
                continue
            inverse = ENTRY_INVERSE.get(rtype)
            hit = targets.get(target_ref)
            if not inverse or hit is None:
                continue
            end_kind, end = hit
            if end["guid"] == start_guid:
                continue
            end_uk = _uri_key(end_kind)
            end_nk = _name_key(end_kind)
            end_rels = end.setdefault("relations", [])
            existing = [
                r for r in end_rels if r.get("RelationType") == inverse and r.get(end_uk) == start_guid
            ]
            if mode == "add" and not existing:
                end_rels.append(
                    {
                        "RelationType": inverse,
                        end_uk: start_guid,
                        end_nk: purpose_display_name(start) if owner_kind == "purpose" else start["name"],
                        "RelatedTargetKind": owner_kind,
                    }
                )
            elif mode == "remove":
                end["relations"] = [r for r in end_rels if r not in existing]
                if not end["relations"]:
                    end.pop("relations", None)


def update_cross_relation_names(ctx: Ctx, guid: str, name: str) -> None:
    """Update cached target name in all Use Cases and Processes referencing ``guid``."""
    for kind, items in (("purpose", _purposes_of(ctx)), ("process", ctx.extras.processes)):
        uk = _uri_key(kind)
        nk = _name_key(kind)
        for item in items:
            for r in item.get("relations") or []:
                if r.get(uk) == guid:
                    r[nk] = name


def remove_dangling_cross_relations(ctx: Ctx, guid: str) -> None:
    """Remove relations pointing to deleted ``guid`` in all Use Cases and Processes."""
    for kind, items in (("purpose", _purposes_of(ctx)), ("process", ctx.extras.processes)):
        uk = _uri_key(kind)
        for item in items:
            if item.get("relations"):
                item["relations"] = [r for r in item["relations"] if r.get(uk) != guid]
                if not item["relations"]:
                    item.pop("relations", None)


@op("process.add")
def add_process(
    ctx: Ctx,
    name: str,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
) -> str:
    guid = str(uuid.uuid4())
    entry: dict[str, Any] = {"guid": guid, "name": _name(name)}
    fields = dict(data or {})
    if description is not None and "description" not in fields:
        fields["description"] = description
    for k in PROCESS_TEXT_FIELDS:
        val = (fields.get(k) or "").strip() if isinstance(fields.get(k), str) else ""
        if val:
            entry[k] = val
    ctx.extras.processes.append(entry)
    if relations:
        new_rels = resolve_entry_relations(ctx, "process", relations)
        if new_rels:
            entry["relations"] = new_rels
            sync_entry_inverse(ctx, "process", entry, [], new_rels)
    return guid


@op("process.update")
def update_process(
    ctx: Ctx,
    guid: str,
    name: str | None = None,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
) -> None:
    entry = _find(ctx.extras.processes, guid)
    old_name = entry["name"]
    fields = dict(data or {})
    if name is not None:
        entry["name"] = _name(name)
    elif "name" in fields:
        entry["name"] = _name(fields["name"])
    if description is not None and "description" not in fields:
        fields["description"] = description
    for k in PROCESS_TEXT_FIELDS:
        if k in fields:
            val = (fields[k] or "").strip() if isinstance(fields[k], str) else ""
            if val:
                entry[k] = val
            else:
                entry.pop(k, None)
    if relations is not None:
        old_rels = list(entry.get("relations") or [])
        new_rels = resolve_entry_relations(ctx, "process", relations)
        if new_rels:
            entry["relations"] = new_rels
        else:
            entry.pop("relations", None)
        sync_entry_inverse(ctx, "process", entry, old_rels, new_rels)
    if entry["name"] != old_name:
        update_cross_relation_names(ctx, guid, entry["name"])


@op("process.rename")
def rename_process(ctx: Ctx, guid: str, name: str) -> None:
    new_name = _name(name)
    _find(ctx.extras.processes, guid)["name"] = new_name
    update_cross_relation_names(ctx, guid, new_name)


@op("process.remove")
def remove_process(ctx: Ctx, guid: str) -> None:
    _find(ctx.extras.processes, guid)
    ctx.extras.processes = [x for x in ctx.extras.processes if x["guid"] != guid]
    remove_dangling_cross_relations(ctx, guid)


@op("process.reorder")
def reorder_processes(ctx: Ctx, order: list[str]) -> None:
    by_guid = {x["guid"]: x for x in ctx.extras.processes}
    ordered = [by_guid[g] for g in order if g in by_guid]
    ordered.extend(x for x in ctx.extras.processes if x["guid"] not in order)
    ctx.extras.processes = ordered
