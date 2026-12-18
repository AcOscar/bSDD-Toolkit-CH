"""Operations on the Level of Information Need state (``Extras.loin``)."""

from __future__ import annotations

import uuid
from typing import Any

from bsdd_web.services import loin as L

from . import Ctx, OpError, op
from .processes import (
    ENTRY_TEXT_FIELDS as PURPOSE_TEXT_FIELDS,
    purpose_display_name,
    remove_dangling_cross_relations,
    resolve_entry_relations,
    sync_entry_inverse,
    update_cross_relation_names,
)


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


def _code(code: str) -> str:
    code = (code or "").strip()
    if not code:
        raise OpError("Code must not be empty")
    return code


def _clean_roles(raw: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or "").strip()
        resp = str(item.get("responsibilities") or "").strip()
        if not role and not resp:
            continue
        out.append({"role": role, "responsibilities": resp})
    return out


@op("loin.init")
def init(ctx: Ctx) -> None:
    _state(ctx)


@op("loin.reset")
def reset(ctx: Ctx) -> None:
    ctx.extras.loin = L.default_state()


@op("loin.add_purpose")
def add_purpose(
    ctx: Ctx,
    name: str,
    code: str | None = None,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
    roles: list[dict[str, Any]] | None = None,
) -> str:
    state = _state(ctx)
    purposes = state["purposes"]
    guid = str(uuid.uuid4())
    fields = dict(data or {})
    clean_name = _name(name)
    raw_code = code if code is not None else fields.get("code")
    clean_code = _code(raw_code) if raw_code is not None else clean_name
    entry: dict[str, Any] = {"guid": guid, "code": clean_code, "name": clean_name}
    if description is not None and "description" not in fields:
        fields["description"] = description
    for k in PURPOSE_TEXT_FIELDS:
        val = (fields.get(k) or "").strip() if isinstance(fields.get(k), str) else ""
        if val:
            entry[k] = val
    raw_roles = roles if roles is not None else fields.get("roles")
    clean_roles = _clean_roles(raw_roles if isinstance(raw_roles, list) else None)
    if clean_roles:
        entry["roles"] = clean_roles
    purposes.append(entry)
    if relations:
        new_rels = resolve_entry_relations(ctx, "purpose", relations)
        if new_rels:
            entry["relations"] = new_rels
            sync_entry_inverse(ctx, "purpose", entry, [], new_rels)
    return guid


@op("loin.update_purpose")
def update_purpose(
    ctx: Ctx,
    guid: str,
    name: str | None = None,
    code: str | None = None,
    description: str | None = None,
    data: dict[str, Any] | None = None,
    relations: list[dict[str, Any]] | None = None,
    roles: list[dict[str, Any]] | None = None,
) -> None:
    state = _state(ctx)
    purposes = state["purposes"]
    entry = _find(purposes, guid)
    old_display = purpose_display_name(entry)
    fields = dict(data or {})
    if code is not None:
        entry["code"] = _code(code)
    elif "code" in fields:
        entry["code"] = _code(fields["code"])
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
    if roles is not None or "roles" in fields:
        raw_roles = roles if roles is not None else fields.get("roles")
        clean_roles = _clean_roles(raw_roles if isinstance(raw_roles, list) else None)
        if clean_roles:
            entry["roles"] = clean_roles
        else:
            entry.pop("roles", None)
    if relations is not None:
        old_rels = list(entry.get("relations") or [])
        new_rels = resolve_entry_relations(ctx, "purpose", relations)
        if new_rels:
            entry["relations"] = new_rels
        else:
            entry.pop("relations", None)
        sync_entry_inverse(ctx, "purpose", entry, old_rels, new_rels)
    new_display = purpose_display_name(entry)
    if new_display != old_display:
        update_cross_relation_names(ctx, guid, new_display)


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
    entry = _find(state[_kind(kind)], guid)
    entry["name"] = new_name
    if kind == "purpose":
        update_cross_relation_names(ctx, guid, purpose_display_name(entry))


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
        remove_dangling_cross_relations(ctx, guid)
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
