/* eslint-disable @typescript-eslint/no-explicit-any */
/** Editable table of class / property relations. */
import { ActionIcon, Anchor, Autocomplete, Badge, Button, Group, Menu, Modal, NumberInput, Select, Stack, Switch, Table, Text, TextInput, Textarea, Tooltip } from "@mantine/core";
import { IconAlertTriangle, IconClipboardList, IconCopy, IconDots, IconExternalLink, IconGripVertical, IconPlus, IconSearch, IconSortAZ, IconTrash, IconWorld, IconX } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { purposeLabel } from "../forms/PurposeForm";
import { EDGE_STYLE, type EdgeKind } from "../graph/model";
import { CLASS_RELATION_TYPES, GOP, PROPERTY_RELATION_TYPES, PURPOSE_RELATION_TYPES, cpName, internalCode, isUri } from "../model";
import { notifyOk } from "../notify";
import { openClass, openDocument, openProcess, openProperty, openPurpose } from "../state/nav";
import { useProject } from "../state/project";
import { storageGet, storageSet, useSettings } from "../state/settings";
import type { ClassRelation, DocumentEntry, ProcessRelation, ProcessTargetKind, PropertyRelation, PurposeRelation } from "../types";
import { Toggle } from "./Toggle";
import { editClassPopup, editClassPropertyPopup, editPropertyPopup, useClicks } from "./popupEdit";

type RelationKind =
  | "class"
  | "property"
  | "purpose"
  | "purpose-processes"
  | "purpose-info-req"
  | "purpose-documents"
  | "process"
  | "process-demand"
  | "process-documents";
type AnyRelation = ClassRelation | PropertyRelation | PurposeRelation | ProcessRelation;
type Status = "internal" | "external" | "unlinked" | "unknown";

const REQUIREMENT_OPTIONS = ["Pflicht", "Kann"];
const DATA_SOURCE_OPTIONS = [
  "BIM",
  "DOK",
  "FRD",
  "BTR",
  "BIM / DOK",
  "BIM / BTR",
  "BIM / FRD",
  "BTR / DOK",
  "BTR / FRD",
  "DOK / BTR",
  "DOK / FRD",
  "DOK Vertrag",
  "FRD / BIM",
  "FRD Hersteller",
  "FRD Projektterminplan",
  "FRD SAP",
];

const docDisplayName = (x: DocumentEntry) => (x.dtc && x.dokumentart ? `${x.dtc} – ${x.dokumentart}` : x.dokumentart || x.dtc || x.guid);

export function RelationsEditor({ kind, relations, onChange, selfCode }: { kind: RelationKind; relations: AnyRelation[]; onChange: (r: AnyRelation[]) => void; selfCode?: string }) {
  const { t } = useTranslation();
  const clicks = useClicks();
  const doc = useProject((s) => s.doc);
  const idx = useProject((s) => s.idx);
  const allowUnknown = useSettings((s) => s.allowUnknownUri);
  const [type, setType] = useState<string>(
    kind === "process-demand" ||
      kind === "purpose-info-req" ||
      kind === "purpose-processes" ||
      kind === "purpose-documents" ||
      kind === "process-documents"
      ? "HasReference"
      : "IsSimilarTo",
  );
  const [attributeInfo, setAttributeInfo] = useState("");
  const [target, setTarget] = useState("");
  const [fraction, setFraction] = useState<number | null>(null);
  const [requirement, setRequirement] = useState<string>("Pflicht");
  const [dataSource, setDataSource] = useState<string>("");
  const [rowDrafts, setRowDrafts] = useState<Record<number, string>>({});
  const [owned, setOwned] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [showUris, setShowUris] = useState<boolean>(() => storageGet("bsdd-rel-uris", false));
  const [pasteOpen, setPasteOpen] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const d = doc?.dictionary;
  const purposes = useMemo(() => doc?.extras.loin?.purposes ?? [], [doc?.extras.loin?.purposes]);
  const processes = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const documents = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const purposesByGuid = useMemo(() => new Map(purposes.map((p) => [p.guid, p])), [purposes]);
  const processesByGuid = useMemo(() => new Map(processes.map((p) => [p.guid, p])), [processes]);
  const documentsByGuid = useMemo(() => new Map(documents.map((x) => [x.guid, x])), [documents]);
  const isDemand = kind === "process-demand" || kind === "purpose-info-req";
  const isPurposeProcs = kind === "purpose-processes";
  const isDocsOnly = kind === "purpose-documents" || kind === "process-documents";
  const isSimplified = isDemand || isPurposeProcs || isDocsOnly;
  const isProcess = kind === "process" || kind === "process-demand" || kind === "process-documents";
  const isPurpose = kind === "purpose" || isPurposeProcs || kind === "purpose-info-req" || kind === "purpose-documents";
  const isCross = isPurpose || isProcess;
  const allowDemandTargets = isProcess || kind === "purpose" || kind === "purpose-info-req";
  const gops = useMemo(() => (allowDemandTargets && d ? (d.Classes ?? []).filter((c) => c.ClassType === GOP) : []), [allowDemandTargets, d]);
  const gopsByCode = useMemo(() => new Map(gops.map((g) => [g.Code, g])), [gops]);
  const classProps = useMemo(() => {
    if (!allowDemandTargets || !d) return [] as { key: string; classCode: string; cpCode: string; display: string }[];
    const list: { key: string; classCode: string; cpCode: string; display: string }[] = [];
    for (const cls of d.Classes ?? []) {
      if (cls.ClassType === GOP) continue;
      for (const cp of cls.ClassProperties ?? []) {
        const pName = cpName(idx, d, cp);
        const display = cp.PropertySet ? `${cls.Name} › ${cp.PropertySet} › ${pName}` : `${cls.Name} › ${pName}`;
        list.push({ key: `${cls.Code}/${cp.Code}`, classCode: cls.Code, cpCode: cp.Code, display });
      }
    }
    return list;
  }, [allowDemandTargets, d, idx]);
  const classPropsByKey = useMemo(() => new Map(classProps.map((x) => [x.key, x])), [classProps]);
  const useOwnUri = !!d?.UseOwnUri && !isCross;
  const types = kind === "class" ? CLASS_RELATION_TYPES : kind === "property" ? PROPERTY_RELATION_TYPES : PURPOSE_RELATION_TYPES;
  const uriKey = kind === "class" ? "RelatedClassUri" : kind === "property" ? "RelatedPropertyUri" : isPurpose ? "RelatedPurposeUri" : "RelatedProcessUri";
  const nameKey = kind === "class" ? "RelatedClassName" : kind === "property" ? "RelatedPropertyName" : isPurpose ? "RelatedPurposeName" : "RelatedProcessName";
  const ikind = kind === "class" ? "class" : "prop";

  const options = useMemo(() => {
    if (!d) return [];
    if (kind === "class") {
      return (d.Classes ?? [])
        .filter((c) => c.Code !== selfCode && (type !== "HasMaterial" || c.ClassType === "Material"))
        .map((c) => ({ value: c.Code, label: `${c.Name} (${c.Code})` }));
    }
    if (isCross) {
      const gopOpts = allowDemandTargets
        ? gops.map((g) => ({ value: g.Code, label: `${t("Group of properties")}: ${g.Name} (${g.Code})` }))
        : [];
      const cpOpts = allowDemandTargets
        ? classProps.map((cp) => ({ value: cp.key, label: `${t("ClassProperty")}: ${cp.display} (${cp.key})` }))
        : [];
      const docOpts = documents.map((x) => ({
        value: x.guid,
        label: `${t("Document")}: ${docDisplayName(x)} (${x.guid.slice(0, 8)})`,
      }));
      if (isDocsOnly) return docOpts;
      if (isDemand) return [...gopOpts, ...cpOpts];
      const processOpts = processes
        .filter((p) => p.guid !== selfCode)
        .map((p) => ({ value: p.guid, label: `${t("Process")}: ${p.name} (${p.guid.slice(0, 8)})` }));
      const purposeOpts = purposes
        .filter((p) => p.guid !== selfCode)
        .map((p) => ({ value: p.guid, label: `${t("Use Case")}: ${purposeLabel(p)} (${p.guid.slice(0, 8)})` }));
      if (isPurposeProcs) return [...processOpts, ...purposeOpts];
      return [...purposeOpts, ...processOpts, ...docOpts, ...gopOpts, ...cpOpts];
    }
    return (d.Properties ?? []).filter((p) => p.Code !== selfCode).map((p) => ({ value: p.Code, label: `${p.Name} (${p.Code})` }));
  }, [d, kind, isCross, allowDemandTargets, isDemand, isPurposeProcs, isDocsOnly, type, selfCode, purposes, processes, documents, gops, classProps, t]);

  /** Resolve a code/GUID or URI: internal item, external URI or unknown. */
  const resolve = (ref: string): { status: Status; code?: string; targetKind?: ProcessTargetKind } => {
    if (!ref || !d) return { status: "unknown" };
    if (isCross) {
      const matchDoc = (s: string) => {
        if (documentsByGuid.has(s)) return s;
        const low = s.toLowerCase();
        return documents.find(
          (x) =>
            docDisplayName(x).toLowerCase() === low ||
            (x.dtc && x.dtc.toLowerCase() === low) ||
            (x.dokumentart && x.dokumentart.toLowerCase() === low),
        )?.guid;
      };
      if (isDocsOnly) {
        const hit = matchDoc(ref);
        return hit ? { status: "internal", code: hit, targetKind: "document" } : { status: "unknown" };
      }
      if (isPurposeProcs) {
        if (processesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "process" };
        if (purposesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "purpose" };
        const low = ref.toLowerCase();
        const byProcessName = processes.find((p) => p.name.toLowerCase() === low);
        if (byProcessName) return { status: "internal", code: byProcessName.guid, targetKind: "process" };
        const byPurposeName = purposes.find(
          (p) => (p.code ?? "").toLowerCase() === low || p.name.toLowerCase() === low || purposeLabel(p).toLowerCase() === low,
        );
        if (byPurposeName) return { status: "internal", code: byPurposeName.guid, targetKind: "purpose" };
        return { status: "unknown" };
      }
      if (allowDemandTargets) {
        if (gopsByCode.has(ref)) return { status: "internal", code: ref, targetKind: "gop" };
        if (classPropsByKey.has(ref)) return { status: "internal", code: ref, targetKind: "class_property" };
      }
      if (!isDemand) {
        if (purposesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "purpose" };
        if (processesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "process" };
        if (documentsByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "document" };
      }
      const low = ref.toLowerCase();
      if (allowDemandTargets) {
        const byGopName = gops.find((g) => g.Name.toLowerCase() === low);
        if (byGopName) return { status: "internal", code: byGopName.Code, targetKind: "gop" };
        const byCpDisplay = classProps.find((cp) => cp.display.toLowerCase() === low);
        if (byCpDisplay) return { status: "internal", code: byCpDisplay.key, targetKind: "class_property" };
      }
      if (!isDemand) {
        const byPurposeName = purposes.find(
          (p) => (p.code ?? "").toLowerCase() === low || p.name.toLowerCase() === low || purposeLabel(p).toLowerCase() === low,
        );
        if (byPurposeName) return { status: "internal", code: byPurposeName.guid, targetKind: "purpose" };
        const byProcessName = processes.find((p) => p.name.toLowerCase() === low);
        if (byProcessName) return { status: "internal", code: byProcessName.guid, targetKind: "process" };
        const byDoc = matchDoc(ref);
        if (byDoc) return { status: "internal", code: byDoc, targetKind: "document" };
        if (isUri(ref)) return { status: "external" };
      }
      return { status: "unknown" };
    }
    const has = (c: string) => (kind === "class" ? idx.classes.has(c) : idx.properties.has(c));
    if (has(ref)) return { status: "internal", code: ref };
    if (isUri(ref)) {
      const code = internalCode(d, ref, ikind);
      if (code && has(code)) return { status: "internal", code };
      return { status: allowUnknown || ref.includes("/uri/") ? "external" : "unknown" };
    }
    return { status: "unknown" };
  };
  const nameOf = (r: any, code?: string, targetKind?: ProcessTargetKind) => {
    if (code) {
      if (kind === "class") return idx.classes.get(code)?.Name ?? code;
      if (isCross) {
        if (targetKind === "document" || documentsByGuid.has(code)) {
          const hit = documentsByGuid.get(code);
          return hit ? docDisplayName(hit) : code;
        }
        if (targetKind === "gop" || gopsByCode.has(code)) return gopsByCode.get(code)?.Name ?? code;
        if (targetKind === "class_property" || classPropsByKey.has(code)) return classPropsByKey.get(code)?.display ?? code;
        if (targetKind === "process" || processesByGuid.has(code)) return processesByGuid.get(code)?.name ?? code;
        const hit = purposesByGuid.get(code);
        return hit ? purposeLabel(hit) : code;
      }
      return idx.properties.get(code)?.Name ?? code;
    }
    const uri: string = r[uriKey] ?? "";
    return r[nameKey] || (isUri(uri) ? uri.split("/").pop() : uri);
  };
  // the option label was picked from the autocomplete → take the code/GUID
  const rawTarget = options.find((o) => o.label === target)?.value ?? target.trim();
  const targetResolved = resolve(rawTarget);
  const targetRef = isCross && targetResolved.code ? targetResolved.code : rawTarget;
  const targetStatus = targetResolved.status;
  const targetValid = !!targetRef && targetStatus !== "unknown" && targetRef !== selfCode;
  const targetInvalidInput = !!rawTarget && !targetValid;
  const canAdd = isDemand ? !!attributeInfo.trim() && (!rawTarget || targetValid) : targetValid;

  const rows = useMemo(
    () =>
      relations.map((r: any) => {
        const ref = (r[uriKey] ?? "").trim();
        if (!ref && (r.AttributeInfo || r.RelatedTargetKind === "info_req")) {
          return { r, ref: "", status: "unlinked" as Status, code: undefined, targetKind: "info_req" as ProcessTargetKind };
        }
        return { r, ref, ...resolve(ref) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relations, idx, d, allowUnknown, purposes, processes, documents, gops, classProps],
  );
  const rowKeyOf = (x: (typeof rows)[number]) => {
    const attrKey = String((x.r as any).AttributeInfo ?? "").trim().toLowerCase();
    if (x.status === "unlinked") return `info_req|${attrKey}`;
    if (isDemand) return `${x.r.RelationType}|${x.code ?? x.ref}|${attrKey}`;
    return `${x.r.RelationType}|${x.code ?? x.ref}`;
  };
  const problems = useMemo(() => {
    const seen = new Map<string, number>();
    for (const x of rows) {
      const key = rowKeyOf(x);
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    return rows.map((x) => {
      if (isDemand && !String((x.r as any).AttributeInfo ?? "").trim()) {
        return t("Attribute / Information must not be empty");
      }
      if (x.status === "unknown") return t("Unknown target");
      if (x.code && x.code === selfCode) return t("Relation to itself");
      if ((seen.get(rowKeyOf(x)) ?? 0) > 1) return t("Duplicate relation");
      return null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, selfCode, isDemand, t]);
  const nProblems = problems.filter(Boolean).length;

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return rows
      .map((x, i) => ({ ...x, i }))
      .filter(
        (x) =>
          !f ||
          [
            x.r.RelationType,
            x.ref,
            nameOf(x.r, x.code, x.targetKind),
            (x.r as any).AttributeInfo,
            (x.r as any).Requirement,
            (x.r as any).DataSource,
          ].some((s) => String(s ?? "").toLowerCase().includes(f)),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter]);

  const make = (
    relType: string,
    ref: string,
    extra?: {
      fraction?: number | null;
      owned?: string;
      targetKind?: ProcessTargetKind;
      attributeInfo?: string;
      requirement?: string;
      dataSource?: string;
    },
  ) => {
    const rel: any = { RelationType: relType, [uriKey]: ref };
    if (kind === "class" && relType === "HasMaterial" && extra?.fraction != null) rel.Fraction = extra.fraction;
    if (isCross && extra?.targetKind) rel.RelatedTargetKind = extra.targetKind;
    if (extra?.attributeInfo?.trim()) rel.AttributeInfo = extra.attributeInfo.trim();
    if (extra?.requirement?.trim()) rel.Requirement = extra.requirement.trim();
    if (extra?.dataSource?.trim()) rel.DataSource = extra.dataSource.trim();
    if (extra?.owned) rel.OwnedUri = extra.owned;
    return rel as AnyRelation;
  };
  const add = () => {
    if (!canAdd) return;
    if (isDemand) {
      const linked = !!rawTarget && targetValid;
      onChange([
        ...relations,
        make("HasReference", linked ? targetRef : "", {
          targetKind: linked ? targetResolved.targetKind : "info_req",
          attributeInfo,
          requirement,
          dataSource,
        }),
      ]);
      setAttributeInfo("");
      setTarget("");
      setDataSource("");
      return;
    }
    onChange([
      ...relations,
      make(type, targetRef, {
        fraction,
        owned: useOwnUri ? owned : undefined,
        targetKind: targetResolved.targetKind,
      }),
    ]);
    setTarget("");
    setFraction(null);
    setOwned("");
  };
  const update = (i: number, patch: Record<string, any>) => {
    const next = relations.slice();
    const item: any = { ...next[i], ...patch };
    for (const [k, v] of Object.entries(patch)) {
      if (k === uriKey) {
        item[k] = v ?? "";
      } else if (v === undefined || v === "" || v === null) {
        delete item[k];
      }
    }
    if (item.RelationType !== "HasMaterial") delete item.Fraction;
    next[i] = item;
    onChange(next);
  };
  const linkRowTarget = (i: number, value: string) => {
    const picked = options.find((o) => o.label === value)?.value ?? value.trim();
    if (!picked) {
      setRowDrafts((d0) => ({ ...d0, [i]: "" }));
      return;
    }
    const res = resolve(picked);
    if (res.status === "internal" && res.code) {
      update(i, { [uriKey]: res.code, [nameKey]: undefined, RelatedTargetKind: res.targetKind });
      setRowDrafts((d0) => {
        const next = { ...d0 };
        delete next[i];
        return next;
      });
    } else {
      setRowDrafts((d0) => ({ ...d0, [i]: value }));
    }
  };
  const unlinkRowTarget = (i: number) => {
    update(i, { [uriKey]: "", [nameKey]: undefined, RelatedTargetKind: "info_req" });
    setRowDrafts((d0) => {
      const next = { ...d0 };
      delete next[i];
      return next;
    });
  };
  const removeRows = (list: number[]) => {
    const rm = new Set(list);
    onChange(relations.filter((_, i) => !rm.has(i)));
    setSelected(new Set());
    setRowDrafts({});
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = relations.slice();
    const [item] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, item);
    onChange(next);
    setRowDrafts({});
  };
  const sortBy = (fn: (x: (typeof rows)[number]) => string) => {
    const order = rows.map((x, i) => ({ x, i })).sort((a, b) => fn(a.x).localeCompare(fn(b.x), undefined, { numeric: true }));
    onChange(order.map(({ i }) => relations[i]));
    setRowDrafts({});
  };
  const copyAll = async () => {
    const text = rows
      .map((x) =>
        isDemand
          ? [(x.r as any).AttributeInfo ?? "", x.ref ? nameOf(x.r, x.code, x.targetKind) : "", x.ref, (x.r as any).Requirement ?? "", (x.r as any).DataSource ?? ""].join("\t")
          : [x.r.RelationType, nameOf(x.r, x.code, x.targetKind), x.ref, (x.r as any).Fraction ?? "", x.r.OwnedUri ?? ""].join("\t"),
      )
      .join("\n");
    await navigator.clipboard?.writeText(text);
    notifyOk(t("{{n}} relations copied", { n: rows.length }));
  };
  const addMany = (relType: string, refs: string[]) => {
    const existing = new Set(rows.map((x) => rowKeyOf(x)));
    const next = relations.slice();
    let skipped = 0;
    for (const raw of refs) {
      if (isDemand) {
        const parts = raw.split("\t").map((s) => s.trim());
        const first = parts[0] ?? "";
        if (!first) continue;
        // Support: "Attribut" | "Attribut\tPflicht\tDatenquelle" | "Attribut\tCode\tPflicht\tDatenquelle"
        let attr = first;
        let ref = "";
        let req: string | undefined;
        let src: string | undefined;
        if (parts.length === 1) {
          const direct = resolve(first);
          if (direct.status === "internal" && direct.code) {
            ref = direct.code;
            attr = nameOf({}, direct.code, direct.targetKind);
          }
        } else if (parts.length >= 4) {
          ref = parts[1] ?? "";
          req = parts[2] || undefined;
          src = parts[3] || undefined;
        } else {
          const maybeTarget = resolve(parts[1] ?? "");
          if (maybeTarget.status === "internal" && maybeTarget.code) {
            ref = maybeTarget.code;
            req = parts[2] || undefined;
          } else {
            req = parts[1] || undefined;
            src = parts[2] || undefined;
          }
        }
        const res = ref ? resolve(ref) : { status: "unlinked" as Status, code: undefined, targetKind: "info_req" as ProcessTargetKind };
        const finalRef = res.status === "internal" && res.code ? res.code : "";
        const finalKind: ProcessTargetKind = res.status === "internal" && res.targetKind ? res.targetKind : "info_req";
        const key = finalRef ? `HasReference|${finalRef}|${attr.toLowerCase()}` : `info_req|${attr.toLowerCase()}`;
        if (existing.has(key)) {
          skipped++;
          continue;
        }
        existing.add(key);
        next.push(
          make("HasReference", finalRef, {
            targetKind: finalKind,
            attributeInfo: attr,
            requirement: req,
            dataSource: src,
          }),
        );
        continue;
      }
      const ref = raw.trim();
      if (!ref) continue;
      const res = resolve(ref);
      const key = `${relType}|${res.code ?? ref}`;
      if (res.status === "unknown" || existing.has(key) || res.code === selfCode) {
        skipped++;
        continue;
      }
      existing.add(key);
      next.push(make(relType, isCross && res.code ? res.code : ref, { targetKind: res.targetKind }));
    }
    onChange(next);
    return { added: next.length - relations.length, skipped };
  };

  const allSelected = visible.length > 0 && visible.every((x) => selected.has(x.i));
  const toggle = (i: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const showOwned = useOwnUri || showUris;
  const color = (relType: string) => EDGE_STYLE[relType as EdgeKind]?.color ?? "var(--mantine-color-gray-6)";
  const typeData = types.map((x) => ({ value: x, label: t(x) }));
  const renderType = ({ option }: { option: { value: string; label: string } }) => (
    <Group gap={8} wrap="nowrap"><span className="rel-dot" style={{ background: color(option.value) }} />{option.label}</Group>
  );

  return (
    <div className="av-editor">
      {/* add bar */}
      <div className="rel-addbar">
        {!isSimplified && (
          <Select
            data={typeData}
            value={type}
            onChange={(v) => setType(v ?? type)}
            allowDeselect={false}
            w={170}
            renderOption={renderType}
            leftSection={<span className="rel-dot" style={{ background: color(type) }} />}
            aria-label={t("Relation")}
            comboboxProps={{ zIndex: 400 }}
          />
        )}
        {isDemand && (
          <TextInput
            placeholder={`${t("Attribute / Information")} *`}
            value={attributeInfo}
            onChange={(e) => setAttributeInfo(e.currentTarget.value)}
            style={{ flex: "1 1 200px" }}
            aria-label={t("Attribute / Information")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        )}
        <Autocomplete
          data={options}
          value={target}
          onChange={setTarget}
          placeholder={
            kind === "class"
              ? t("Target class: name, code or URI…")
              : isDemand
                ? t("Target (optional): group of properties or class property…")
                : isPurposeProcs
                  ? t("Process or use case: name or GUID…")
                  : isDocsOnly
                    ? t("Document: DTC or document type…")
                    : isProcess || kind === "purpose"
                      ? t("Target use case, process, document, group of properties or class property…")
                      : t("Target property: name, code or URI…")
          }
          style={{ flex: isDemand ? "1 1 200px" : "1 1 240px" }}
          limit={80}
          error={targetInvalidInput ? true : undefined}
          leftSection={target && targetStatus === "external" ? <IconWorld size={14} /> : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          comboboxProps={{ zIndex: 400 }}
        />
        {isDemand && (
          <>
            <Select
              placeholder={t("Requirement")}
              data={REQUIREMENT_OPTIONS}
              value={requirement || null}
              onChange={(v) => setRequirement(v ?? "")}
              clearable
              w={115}
              aria-label={t("Requirement")}
              comboboxProps={{ zIndex: 400 }}
            />
            <Autocomplete
              placeholder={t("Data source")}
              data={DATA_SOURCE_OPTIONS}
              value={dataSource}
              onChange={setDataSource}
              w={150}
              aria-label={t("Data source")}
              comboboxProps={{ zIndex: 400 }}
            />
          </>
        )}
        {kind === "class" && type === "HasMaterial" && (
          <NumberInput placeholder={t("Fraction")} value={fraction ?? ""} onChange={(v) => setFraction(v === "" ? null : Number(v))} w={110} min={0} max={1} step={0.1} decimalScale={4} />
        )}
        {useOwnUri && <TextInput placeholder={t("Owned URI")} value={owned} onChange={(e) => setOwned(e.currentTarget.value)} w={180} />}
        <Button leftSection={<IconPlus size={16} />} onClick={add} disabled={!canAdd}>{t("Add")}</Button>
        <Tooltip label={t("Paste list…")}>
          <ActionIcon variant="default" size="lg" onClick={() => setPasteOpen(true)} aria-label={t("Paste list…")}><IconClipboardList size={16} /></ActionIcon>
        </Tooltip>
        <Menu position="bottom-end" shadow="md">
          <Menu.Target><ActionIcon variant="default" size="lg" aria-label={t("More")}><IconDots size={16} /></ActionIcon></Menu.Target>
          <Menu.Dropdown>
            {!isSimplified && <Menu.Item leftSection={<IconSortAZ size={14} />} onClick={() => sortBy((x) => `${x.r.RelationType}|${nameOf(x.r, x.code)}`)} disabled={rows.length < 2}>{t("Sort by relation type")}</Menu.Item>}
            {isDemand && <Menu.Item leftSection={<IconSortAZ size={14} />} onClick={() => sortBy((x) => String((x.r as any).AttributeInfo ?? ""))} disabled={rows.length < 2}>{t("Sort by attribute")}</Menu.Item>}
            <Menu.Item leftSection={<IconSortAZ size={14} />} onClick={() => sortBy((x) => String(nameOf(x.r, x.code, x.targetKind)))} disabled={rows.length < 2}>{t("Sort by target")}</Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconCopy size={14} />} onClick={copyAll} disabled={!rows.length}>{t("Copy as table")}</Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={() => removeRows(rows.map((_, i) => i))} disabled={!rows.length}>{t("Remove all")}</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      {targetInvalidInput && <Text size="xs" c="red" mt={-4} mb={6}>{t("Unknown code. Pick an entry from the list or enter a bSDD URI.")}</Text>}

      <Group justify="space-between" mb={6} wrap="wrap" gap="xs">
        <Group gap="xs">
          <Text size="sm" c="dimmed">{t("{{n}} relations", { n: rows.length })}</Text>
          {nProblems > 0 && <Badge color="red" variant="light" leftSection={<IconAlertTriangle size={12} />}>{t("{{n}} problems", { n: nProblems })}</Badge>}
          {selected.size > 0 && (
            <Button size="compact-sm" color="red" variant="light" leftSection={<IconTrash size={14} />} onClick={() => removeRows([...selected])}>
              {t("Remove {{n}} selected", { n: selected.size })}
            </Button>
          )}
        </Group>
        <Group gap="sm">
          {rows.length > 8 && <TextInput size="xs" w={180} leftSection={<IconSearch size={12} />} placeholder={t("Filter…")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />}
          {!useOwnUri && <Switch size="xs" label={t("Show URI columns")} checked={showUris} onChange={(e) => { setShowUris(e.currentTarget.checked); storageSet("bsdd-rel-uris", e.currentTarget.checked); }} />}
        </Group>
      </Group>

      <div className="av-table-wrap">
        <Table className="av-table" verticalSpacing={0} horizontalSpacing={0} highlightOnHover stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={28} />
              <Table.Th w={50}><Toggle size="xs" checked={allSelected} indeterminate={!allSelected && selected.size > 0} onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((x) => x.i)))} aria-label={t("Select all")} /></Table.Th>
              {!isSimplified && <Table.Th style={{ width: 170 }}>{t("Relation")}</Table.Th>}
              {isDemand && <Table.Th style={{ minWidth: 220 }}>{t("Attribute / Information")}</Table.Th>}
              <Table.Th>{t("Target")}</Table.Th>
              {isDemand && <Table.Th style={{ width: 105 }}>{t("Requirement")}</Table.Th>}
              {isDemand && <Table.Th style={{ width: 155 }}>{t("Data source")}</Table.Th>}
              {(!isDemand || showUris) && <Table.Th>{t("URI / Code")}</Table.Th>}
              {kind === "class" && <Table.Th style={{ width: 90 }}>{t("Fraction")}</Table.Th>}
              {showOwned && <Table.Th>{t("Owned URI")}</Table.Th>}
              <Table.Th w={36} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {visible.map(({ r, ref, status, code, targetKind, i }) => {
              const err = problems[i];
              const rel = r as any;
              return (
                <Table.Tr
                  key={i}
                  className={`${selected.has(i) ? "av-selected" : ""}${dragOver === i && dragFrom !== null ? " av-drop" : ""}`}
                  onDragOver={(e) => {
                    if (dragFrom === null) return;
                    e.preventDefault();
                    setDragOver(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom !== null) move(dragFrom, i > dragFrom ? i + 1 : i);
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                >
                  <Table.Td>
                    <span
                      className="av-grip"
                      draggable={!filter}
                      onDragStart={(e) => {
                        setDragFrom(i);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/x-bsdd-rel", String(i));
                      }}
                      onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                      title={filter ? undefined : t("Drag to reorder")}
                    >
                      <IconGripVertical size={14} />
                    </span>
                  </Table.Td>
                  <Table.Td><Toggle size="xs" checked={selected.has(i)} onChange={() => toggle(i)} aria-label={t("Select")} /></Table.Td>
                  {!isSimplified && (
                    <Table.Td>
                      <Select
                        className="rel-type"
                        variant="unstyled"
                        size="xs"
                        data={typeData}
                        value={r.RelationType}
                        onChange={(v) => v && update(i, { RelationType: v })}
                        allowDeselect={false}
                        renderOption={renderType}
                        leftSection={<span className="rel-dot" style={{ background: color(r.RelationType) }} />}
                        comboboxProps={{ zIndex: 400 }}
                      />
                    </Table.Td>
                  )}
                  {isDemand && (
                    <Table.Td>
                      <input
                        className={`av-input${!String(rel.AttributeInfo ?? "").trim() ? " av-error" : ""}`}
                        value={rel.AttributeInfo ?? ""}
                        placeholder={t("Attribute / Information")}
                        title={rel.AttributeInfo ?? ""}
                        onChange={(e) => update(i, { AttributeInfo: e.currentTarget.value })}
                      />
                    </Table.Td>
                  )}
                  <Table.Td>
                    <Group gap={6} wrap="nowrap" px={8} style={{ minWidth: 0 }}>
                      {status === "unlinked" ? (
                        isDemand ? (
                          <Autocomplete
                            variant="unstyled"
                            size="xs"
                            placeholder={t("Link target…")}
                            data={options}
                            value={rowDrafts[i] ?? ""}
                            onChange={(v) => linkRowTarget(i, v)}
                            limit={60}
                            style={{ flex: 1, minWidth: 160 }}
                            comboboxProps={{ zIndex: 400 }}
                          />
                        ) : (
                          <>
                            <Badge size="xs" variant="light" color="gray" style={{ flex: "none" }}>
                              {t("Information requirements")}
                            </Badge>
                            <Text size="sm" truncate>{rel.AttributeInfo || "—"}</Text>
                          </>
                        )
                      ) : status === "internal" && code ? (
                        isCross ? (
                          (() => {
                            const badgeColor =
                              targetKind === "process"
                                ? "teal"
                                : targetKind === "document"
                                  ? "grape"
                                  : targetKind === "gop"
                                    ? "violet"
                                    : targetKind === "class_property"
                                      ? "orange"
                                      : "blue";
                            const badgeLabel =
                              targetKind === "process"
                                ? t("Process")
                                : targetKind === "document"
                                  ? t("Document")
                                  : targetKind === "gop"
                                    ? t("Group of properties")
                                    : targetKind === "class_property"
                                      ? t("ClassProperty")
                                      : t("Use Case");
                            const cpInfo = targetKind === "class_property" ? classPropsByKey.get(code) : undefined;
                            return (
                              <>
                                <Badge size="xs" variant="light" color={badgeColor} style={{ flex: "none" }}>
                                  {badgeLabel}
                                </Badge>
                                {targetKind === "gop" ? (
                                  <Anchor size="sm" truncate style={{ flex: 1, minWidth: 0 }} {...clicks(() => openClass(code), () => editClassPopup(code))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : targetKind === "class_property" && cpInfo ? (
                                  <Anchor size="sm" truncate style={{ flex: 1, minWidth: 0 }} {...clicks(() => openClass(cpInfo.classCode), () => editClassPropertyPopup(cpInfo.classCode, cpInfo.cpCode))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : targetKind === "document" ? (
                                  <Anchor size="sm" truncate style={{ flex: 1, minWidth: 0 }} onClick={() => openDocument(code)}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : (
                                  <Anchor size="sm" truncate style={{ flex: 1, minWidth: 0 }} onClick={() => (targetKind === "process" ? openProcess(code) : openPurpose(code))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                )}
                                {isDemand && (
                                  <Tooltip label={t("Unlink target")}>
                                    <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t("Unlink target")} onClick={() => unlinkRowTarget(i)}>
                                      <IconX size={12} />
                                    </ActionIcon>
                                  </Tooltip>
                                )}
                              </>
                            );
                          })()
                        ) : (
                          <Anchor size="sm" truncate {...clicks(() => (kind === "class" ? openClass(code) : openProperty(code)), () => (kind === "class" ? editClassPopup(code) : editPropertyPopup(code)))}>{nameOf(r, code)}</Anchor>
                        )
                      ) : status === "external" ? (
                        <>
                          <IconWorld size={14} style={{ flex: "none", opacity: 0.6 }} />
                          <Anchor size="sm" truncate href={ref} target="_blank" rel="noreferrer">{nameOf(r)}</Anchor>
                          <IconExternalLink size={12} style={{ flex: "none", opacity: 0.5 }} />
                        </>
                      ) : (
                        <Text size="sm" c="red" truncate>{nameOf(r) || "—"}</Text>
                      )}
                      {err && (
                        <Tooltip label={err} color="red"><IconAlertTriangle size={14} color="var(--mantine-color-red-6)" style={{ flex: "none" }} /></Tooltip>
                      )}
                    </Group>
                  </Table.Td>
                  {isDemand && (
                    <Table.Td>
                      <Select
                        variant="unstyled"
                        size="xs"
                        clearable
                        placeholder="—"
                        data={REQUIREMENT_OPTIONS}
                        value={rel.Requirement ?? null}
                        onChange={(v) => update(i, { Requirement: v || undefined })}
                        styles={{ input: { paddingInline: 8 } }}
                        comboboxProps={{ zIndex: 400 }}
                      />
                    </Table.Td>
                  )}
                  {isDemand && (
                    <Table.Td>
                      <Autocomplete
                        variant="unstyled"
                        size="xs"
                        placeholder="—"
                        data={DATA_SOURCE_OPTIONS}
                        value={rel.DataSource ?? ""}
                        onChange={(v) => update(i, { DataSource: v || undefined })}
                        styles={{ input: { paddingInline: 8 } }}
                        comboboxProps={{ zIndex: 400 }}
                      />
                    </Table.Td>
                  )}
                  {(!isDemand || showUris) && (
                    <Table.Td>
                      <input
                        className={`av-input mono${status === "unknown" ? " av-error" : ""}`}
                        value={ref}
                        title={ref}
                        onChange={(e) => update(i, { [uriKey]: e.currentTarget.value, [nameKey]: undefined })}
                      />
                    </Table.Td>
                  )}
                  {kind === "class" && (
                    <Table.Td>
                      {r.RelationType === "HasMaterial" ? (
                        <input
                          className="av-input"
                          inputMode="decimal"
                          value={rel.Fraction ?? ""}
                          placeholder="0–1"
                          onChange={(e) => {
                            const v = e.currentTarget.value.replace(",", ".");
                            update(i, { Fraction: v === "" || isNaN(Number(v)) ? undefined : Number(v) });
                          }}
                        />
                      ) : (
                        <span className="av-static" style={{ opacity: 0.3 }}>–</span>
                      )}
                    </Table.Td>
                  )}
                  {showOwned && (
                    <Table.Td><input className="av-input mono" value={r.OwnedUri ?? ""} onChange={(e) => update(i, { OwnedUri: e.currentTarget.value || undefined })} /></Table.Td>
                  )}
                  <Table.Td>
                    <ActionIcon size="sm" variant="subtle" color="red" onClick={() => removeRows([i])} aria-label={t("Remove")}><IconTrash size={14} /></ActionIcon>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
        {rows.length === 0 && (
          <Stack align="center" gap={4} p="lg">
            <Text size="sm" c="dimmed">{t("No relations")}</Text>
            <Text size="xs" c="dimmed">
              {kind === "class"
                ? t("Link this class to other classes of this or another bSDD dictionary.")
                : isDemand
                  ? t("Link groups of properties and class properties required here, optionally with requirement level and data source. They also appear under Relations.")
                  : isPurposeProcs
                    ? t("Link processes or other use cases to this use case. They also appear under Relations.")
                    : isDocsOnly
                      ? t("Link documents here. They also appear under Relations.")
                      : kind === "process"
                        ? t("Link this process to use cases, other processes, documents, groups of properties, class properties or external references.")
                        : kind === "purpose"
                          ? t("Link this use case to other use cases, processes, documents, groups of properties, class properties or external references.")
                          : t("Link this property to other properties of this or another bSDD dictionary.")}
            </Text>
          </Stack>
        )}
        {rows.length > 0 && visible.length === 0 && <Text size="sm" c="dimmed" p="md" ta="center">{t("Nothing found")}</Text>}
      </div>

      <PasteDialog opened={pasteOpen} onClose={() => setPasteOpen(false)} types={typeData} renderType={renderType} initialType={type} onAdd={addMany} kind={kind} />
    </div>
  );
}

function PasteDialog(props: {
  opened: boolean;
  onClose: () => void;
  types: { value: string; label: string }[];
  renderType: (o: { option: { value: string; label: string } }) => React.ReactNode;
  initialType: string;
  kind: RelationKind;
  onAdd: (type: string, refs: string[]) => { added: number; skipped: number };
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [type, setType] = useState(props.initialType);
  const isInfoReqPaste = props.kind === "process-demand" || props.kind === "purpose-info-req";
  const refs = isInfoReqPaste
    ? text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    : text.split(/[\n;\t]/).map((s) => s.trim()).filter(Boolean);
  const add = () => {
    const res = props.onAdd(type, refs);
    notifyOk(t("{{n}} relations added", { n: res.added }) + (res.skipped ? ` · ${t("{{n}} skipped", { n: res.skipped })}` : ""));
    setText("");
    props.onClose();
  };
  return (
    <Modal opened={props.opened} onClose={props.onClose} title={t("Add several relations")} size="lg" zIndex={400}>
      <Stack gap="xs">
        {props.kind !== "process-demand" && props.kind !== "purpose-info-req" && props.kind !== "purpose-processes" && props.kind !== "purpose-documents" && props.kind !== "process-documents" && (
          <Select label={t("Relation")} data={props.types} value={type} onChange={(v) => setType(v ?? type)} allowDeselect={false} renderOption={props.renderType} comboboxProps={{ zIndex: 500 }} />
        )}
        <Textarea
          label={
            props.kind === "class"
              ? t("Target classes")
              : isInfoReqPaste
                ? t("Information requirements")
                : props.kind === "purpose-processes"
                  ? t("Target processes or use cases")
                  : props.kind === "purpose-documents" || props.kind === "process-documents"
                    ? t("Target documents")
                    : props.kind === "process" || props.kind === "purpose"
                      ? t("Target use cases or processes")
                      : t("Target properties")
          }
          description={
            isInfoReqPaste
              ? t("One attribute / information per line (optional tab-separated: Attribute, Requirement, Data source). Duplicates are skipped.")
              : t("One code or bSDD URI per line. Unknown, duplicate and self references are skipped.")
          }
          autosize
          minRows={6}
          maxRows={14}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          className="mono"
          data-autofocus
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={props.onClose}>{t("Cancel")}</Button>
          <Button onClick={add} disabled={!refs.length}>{t("Add {{n}} relations", { n: refs.length })}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
