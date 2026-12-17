"""Operations on the Level of Information Need state (``Extras.loin``)."""

from __future__ import annotations

import uuid
from typing import Any

from bsdd_web.services import loin as L

from . import Ctx, OpError, op


def _state(ctx: Ctx) -> dict[str, Any]:
    return L.ensure_state(ctx.extras.loin)


def _find(items: list[dict[str, Any]], guid: str) -> dict[str, Any]:
    for item in items:
        if item["guid"] == guid:
            return item
    raise OpError("Entry not found")


def _name(name: str) -> str:
    name = (name or "").strip()
    if not name:
        raise OpError("Name must not be empty")
    return name


@op("loin.init")
def init(ctx: Ctx) -> None:
    _state(ctx)


@op("loin.reset")
def reset(ctx: Ctx) -> None:
    ctx.extras.loin = L.default_state()


PURPOSE_TEXT_FIELDS = (
    "description",
    "process_owner",
    "data_owner",
    "trigger",
    "target_benefit",
    "short_process",
    "waveware_modules",
    "operational_data_maintenance",
    "interfaces",
    "normative_basis",
)
PURPOSE_RELATION_TYPES = {
    "HasReference",
    "IsEqualTo",
    "IsSimilarTo",
    "IsParentOf",
    "IsChildOf",
    "HasPart",
    "IsPartOf",
}
PURPOSE_INVERSE = {
    "IsChildOf": "IsParentOf",
    "IsParentOf": "IsChildOf",
    "HasPart": "IsPartOf",
    "IsPartOf": "HasPart",
    "IsEqualTo": "IsEqualTo",
    "IsSimilarTo": "IsSimilarTo",
}


def _resolve_purpose_relations(purposes: list[dict[str, Any]], raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_guid = {p["guid"]: p for p in purposes}
    out: list[dict[str, Any]] = []
    for item in raw:
        rtype = (item.get("RelationType") or "").strip()
        if rtype not in PURPOSE_RELATION_TYPES:
            raise OpError(f"Invalid relation type '{rtype}'")
        target = (item.get("RelatedPurposeUri") or "").strip()
        if not target:
            raise OpError("Relation target must not be empty")
        rel: dict[str, Any] = {"RelationType": rtype, "RelatedPurposeUri": target}
        if target in by_guid:
            rel["RelatedPurposeName"] = by_guid[target]["name"]
        elif item.get("RelatedPurposeName"):
            rel["RelatedPurposeName"] = str(item["RelatedPurposeName"]).strip()
        if item.get("OwnedUri"):
            rel["OwnedUri"] = str(item["OwnedUri"]).strip()
        out.append(rel)
    return out


def _sync_purpose_inverse(
    purposes: list[dict[str, Any]],
    start: dict[str, Any],
    old: list[dict[str, Any]],
    new: list[dict[str, Any]],
) -> None:
    by_guid = {p["guid"]: p for p in purposes}
    old_keys = {(r["RelatedPurposeUri"], r["RelationType"]) for r in old}
    new_keys = {(r["RelatedPurposeUri"], r["RelationType"]) for r in new}
    start_guid = start["guid"]
    for rels, mode in ((old, "remove"), (new, "add")):
        for rel in rels:
            key = (rel["RelatedPurposeUri"], rel["RelationType"])
            if mode == "remove" and key in new_keys:
                continue
            if mode == "add" and key in old_keys:
                continue
            inverse = PURPOSE_INVERSE.get(rel["RelationType"])
            end = by_guid.get(rel["RelatedPurposeUri"])
            if not inverse or end is None or end["guid"] == start_guid:
                continue
            end_rels = end.setdefault("relations", [])
            existing = [
                r for r in end_rels if r.get("RelationType") == inverse and r.get("RelatedPurposeUri") == start_guid
            ]
            if mode == "add" and not existing:
                end_rels.append(
                    {
                        "RelationType": inverse,
                        "RelatedPurposeUri": start_guid,
                        "RelatedPurposeName": start["name"],
                    }
                )
            elif mode == "remove":
                end["relations"] = [r for r in end_rels if r not in existing]
                if not end["relations"]:
                    end.pop("relations", None)


def _update_purpose_relation_names(purposes: list[dict[str, Any]], guid: str, name: str) -> None:
    for p in purposes:
        for r in p.get("relations") or []:
            if r.get("RelatedPurposeUri") == guid:
                r["RelatedPurposeName"] = name


@op("loin.add_purpose")
def add_purpose(
    ctx: Ctx,
    name: str,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
) -> str:
    state = _state(ctx)
    purposes = state["purposes"]
    guid = str(uuid.uuid4())
    entry: dict[str, Any] = {"guid": guid, "name": _name(name)}
    fields = dict(data or {})
    if description is not None and "description" not in fields:
        fields["description"] = description
    for k in PURPOSE_TEXT_FIELDS:
        val = (fields.get(k) or "").strip() if isinstance(fields.get(k), str) else ""
        if val:
            entry[k] = val
    purposes.append(entry)
    if relations:
        new_rels = _resolve_purpose_relations(purposes, relations)
        if new_rels:
            entry["relations"] = new_rels
            _sync_purpose_inverse(purposes, entry, [], new_rels)
    return guid


@op("loin.update_purpose")
def update_purpose(
    ctx: Ctx,
    guid: str,
    name: str | None = None,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
) -> None:
    state = _state(ctx)
    purposes = state["purposes"]
    entry = _find(purposes, guid)
    old_name = entry["name"]
    fields = dict(data or {})
    if name is not None:
        entry["name"] = _name(name)
    elif "name" in fields:
        entry["name"] = _name(fields["name"])
    if description is not None and "description" not in fields:
        fields["description"] = description
    for k in PURPOSE_TEXT_FIELDS:
        if k in fields:
            val = (fields[k] or "").strip() if isinstance(fields[k], str) else ""
            if val:
                entry[k] = val
            else:
                entry.pop(k, None)
    if relations is not None:
        old_rels = list(entry.get("relations") or [])
        new_rels = _resolve_purpose_relations(purposes, relations)
        if new_rels:
            entry["relations"] = new_rels
        else:
            entry.pop("relations", None)
        _sync_purpose_inverse(purposes, entry, old_rels, new_rels)
    if entry["name"] != old_name:
        _update_purpose_relation_names(purposes, guid, entry["name"])


@op("loin.add_milestone")
def add_milestone(ctx: Ctx, name: str, date: str | None = None) -> str:
    state = _state(ctx)
    guid = str(uuid.uuid4())
    state["milestones"].append({"guid": guid, "name": _name(name), "date": date or None})
    return guid


@op("loin.rename")
def rename(ctx: Ctx, kind: str, guid: str, name: str) -> None:
    state = _state(ctx)
    new_name = _name(name)
    _find(state[_kind(kind)], guid)["name"] = new_name
    if kind == "purpose":
        _update_purpose_relation_names(state["purposes"], guid, new_name)


@op("loin.set_milestone_date")
def set_milestone_date(ctx: Ctx, guid: str, date: str | None) -> None:
    _find(_state(ctx)["milestones"], guid)["date"] = date or None


@op("loin.remove")
def remove(ctx: Ctx, kind: str, guid: str) -> None:
    state = _state(ctx)
    key = _kind(kind)
    if len(state[key]) <= 1:
        raise OpError("At least one entry is required")
    state[key] = [x for x in state[key] if x["guid"] != guid]
    if kind == "purpose":
        for p in state["purposes"]:
            if p.get("relations"):
                p["relations"] = [r for r in p["relations"] if r.get("RelatedPurposeUri") != guid]
                if not p["relations"]:
                    p.pop("relations", None)
    if state.get("matrix") is not None:
        valid = set(L.all_spec_keys(state))
        state["matrix"] = [k for k in state["matrix"] if k in valid]
    L.drop_dangling(state, {c.Code for c in ctx.d.Classes})


@op("loin.reorder")
def reorder(ctx: Ctx, kind: str, order: list[str]) -> None:
    state = _state(ctx)
    key = _kind(kind)
    by_guid = {x["guid"]: x for x in state[key]}
    ordered = [by_guid[g] for g in order if g in by_guid]
    ordered.extend(x for x in state[key] if x["guid"] not in order)
    state[key] = ordered


def _kind(kind: str) -> str:
    if kind not in ("purpose", "milestone"):
        raise OpError("kind must be 'purpose' or 'milestone'")
    return f"{kind}s"


@op("loin.set_actor")
def set_actor(ctx: Ctx, which: str, data: dict[str, Any] | None) -> None:
    if which not in ("providing", "receiving"):
        raise OpError("which must be 'providing' or 'receiving'")
    state = _state(ctx)
    if not data:
        state[f"{which}_actor"] = None
        return
    old = state.get(f"{which}_actor") or {}
    actor = {k: (data.get(k) or None) for k in L.ACTOR_FIELDS}
    actor["guid"] = old.get("guid") or str(uuid.uuid4())
    if not actor["role"]:
        raise OpError("Role must not be empty")
    state[f"{which}_actor"] = actor


@op("loin.add_classes")
def add_classes(ctx: Ctx, codes: list[str]) -> None:
    L.add_classes(_state(ctx), ctx.d, codes)


@op("loin.remove_class")
def remove_class(ctx: Ctx, code: str) -> None:
    L.remove_class(_state(ctx), ctx.d, code)


@op("loin.set_class_included")
def set_class_included(ctx: Ctx, spec: str, codes: list[str], included: bool, recursive: bool = False) -> None:
    try:
        L.set_class_included(_state(ctx), ctx.d, spec, codes, included, recursive)
    except ValueError as exc:
        raise OpError(str(exc)) from exc


@op("loin.set_properties_included")
def set_properties_included(
    ctx: Ctx,
    spec: str,
    class_code: str,
    items: list[list[str]],
    included: bool,
) -> None:
    try:
        L.set_properties_included(_state(ctx), ctx.d, spec, class_code, items, included)
    except ValueError as exc:
        raise OpError(str(exc)) from exc


@op("loin.set_matrix")
def set_matrix(ctx: Ctx, keys: list[str], active: bool) -> None:
    """Tick / untick purpose × milestone combinations in the matrix."""
    try:
        L.set_matrix(_state(ctx), keys, active)
    except ValueError as exc:
        raise OpError(str(exc)) from exc


@op("loin.import_xml")
def import_xml(ctx: Ctx, xml: str) -> int:
    try:
        state = L.parse_loin_xml(xml, ctx.d)
    except Exception as exc:  # noqa: BLE001 - invalid xml is a user error
        raise OpError(f"Could not read LOIN XML: {exc}") from exc
    if not state["purposes"]:
        raise OpError("The file does not contain any specification")
    ctx.extras.loin = state
    return len(state["specs"])


@op("loin.set_pset_properties_included")
def set_pset_properties_included(ctx: Ctx, spec: str, items: list[list[str]], included: bool) -> int:
    """Toggle property sets / properties across all classes of the dictionary (pset view)."""
    try:
        return L.set_pset_properties_included(_state(ctx), ctx.d, spec, items, included)
    except ValueError as exc:
        raise OpError(str(exc)) from exc
