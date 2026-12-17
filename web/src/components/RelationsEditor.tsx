/* eslint-disable @typescript-eslint/no-explicit-any */
/** Editable table of class / property relations. */
import { ActionIcon, Anchor, Autocomplete, Badge, Button, Group, Menu, Modal, NumberInput, Select, Stack, Switch, Table, Text, TextInput, Textarea, Tooltip } from "@mantine/core";
import { IconAlertTriangle, IconClipboardList, IconCopy, IconDots, IconExternalLink, IconGripVertical, IconPlus, IconSearch, IconSortAZ, IconTrash, IconWorld } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { EDGE_STYLE, type EdgeKind } from "../graph/model";
import { CLASS_RELATION_TYPES, GOP, PROPERTY_RELATION_TYPES, PURPOSE_RELATION_TYPES, cpName, internalCode, isUri } from "../model";
import { notifyOk } from "../notify";
import { openClass, openDocument, openProcess, openProperty, openPurpose } from "../state/nav";
import { useProject } from "../state/project";
import { storageGet, storageSet, useSettings } from "../state/settings";
import type { ClassRelation, DocumentEntry, ProcessRelation, ProcessTargetKind, PropertyRelation, PurposeRelation } from "../types";
import { Toggle } from "./Toggle";
import { editClassPopup, editClassPropertyPopup, editPropertyPopup, useClicks } from "./popupEdit";

type RelationKind = "class" | "property" | "purpose" | "purpose-processes" | "purpose-documents" | "process" | "process-demand" | "process-documents";
type AnyRelation = ClassRelation | PropertyRelation | PurposeRelation | ProcessRelation;
type Status = "internal" | "external" | "unknown";

const docDisplayName = (x: DocumentEntry) => (x.dtc && x.dokumentart ? `${x.dtc} – ${x.dokumentart}` : x.dokumentart || x.dtc || x.guid);

export function RelationsEditor({ kind, relations, onChange, selfCode }: { kind: RelationKind; relations: AnyRelation[]; onChange: (r: AnyRelation[]) => void; selfCode?: string }) {
  const { t } = useTranslation();
  const clicks = useClicks();
  const doc = useProject((s) => s.doc);
  const idx = useProject((s) => s.idx);
  const allowUnknown = useSettings((s) => s.allowUnknownUri);
  const [type, setType] = useState<string>(
    kind === "process-demand" || kind === "purpose-processes" || kind === "purpose-documents" || kind === "process-documents"
      ? "HasReference"
      : "IsSimilarTo",
  );
  const [target, setTarget] = useState("");
  const [fraction, setFraction] = useState<number | null>(null);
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
  const isDemand = kind === "process-demand";
  const isPurposeProcs = kind === "purpose-processes";
  const isDocsOnly = kind === "purpose-documents" || kind === "process-documents";
  const isSimplified = isDemand || isPurposeProcs || isDocsOnly;
  const isProcess = kind === "process" || isDemand || kind === "process-documents";
  const isPurpose = kind === "purpose" || isPurposeProcs || kind === "purpose-documents";
  const isCross = isPurpose || isProcess;
  const gops = useMemo(() => (isProcess && d ? (d.Classes ?? []).filter((c) => c.ClassType === GOP) : []), [isProcess, d]);
  const gopsByCode = useMemo(() => new Map(gops.map((g) => [g.Code, g])), [gops]);
  const classProps = useMemo(() => {
    if (!isProcess || !d) return [] as { key: string; classCode: string; cpCode: string; display: string }[];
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
  }, [isProcess, d, idx]);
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
      const gopOpts = isProcess
        ? gops.map((g) => ({ value: g.Code, label: `${t("Group of properties")}: ${g.Name} (${g.Code})` }))
        : [];
      const cpOpts = isProcess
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
      if (isPurposeProcs) return processOpts;
      const purposeOpts = purposes
        .filter((p) => p.guid !== selfCode)
        .map((p) => ({ value: p.guid, label: `${t("Use Case")}: ${p.name} (${p.guid.slice(0, 8)})` }));
      return [...purposeOpts, ...processOpts, ...docOpts, ...gopOpts, ...cpOpts];
    }
    return (d.Properties ?? []).filter((p) => p.Code !== selfCode).map((p) => ({ value: p.Code, label: `${p.Name} (${p.Code})` }));
  }, [d, kind, isCross, isProcess, isDemand, isPurposeProcs, isDocsOnly, type, selfCode, purposes, processes, documents, gops, classProps, t]);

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
        const low = ref.toLowerCase();
        const byProcessName = processes.find((p) => p.name.toLowerCase() === low);
        if (byProcessName) return { status: "internal", code: byProcessName.guid, targetKind: "process" };
        return { status: "unknown" };
      }
      if (isProcess) {
        if (gopsByCode.has(ref)) return { status: "internal", code: ref, targetKind: "gop" };
        if (classPropsByKey.has(ref)) return { status: "internal", code: ref, targetKind: "class_property" };
      }
      if (!isDemand) {
        if (purposesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "purpose" };
        if (processesByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "process" };
        if (documentsByGuid.has(ref)) return { status: "internal", code: ref, targetKind: "document" };
      }
      const low = ref.toLowerCase();
      if (isProcess) {
        const byGopName = gops.find((g) => g.Name.toLowerCase() === low);
        if (byGopName) return { status: "internal", code: byGopName.Code, targetKind: "gop" };
        const byCpDisplay = classProps.find((cp) => cp.display.toLowerCase() === low);
        if (byCpDisplay) return { status: "internal", code: byCpDisplay.key, targetKind: "class_property" };
      }
      if (!isDemand) {
        const byPurposeName = purposes.find((p) => p.name.toLowerCase() === low);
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
        return purposesByGuid.get(code)?.name ?? code;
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

  const rows = useMemo(
    () =>
      relations.map((r: any) => {
        const ref = r[uriKey] ?? "";
        return { r, ref, ...resolve(ref) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relations, idx, d, allowUnknown, purposes, processes, documents, gops, classProps],
  );
  const problems = useMemo(() => {
    const seen = new Map<string, number>();
    for (const x of rows) {
      const key = `${x.r.RelationType}|${x.code ?? x.ref}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    return rows.map((x) => {
      if (x.status === "unknown") return t("Unknown target");
      if (x.code && x.code === selfCode) return t("Relation to itself");
      if ((seen.get(`${x.r.RelationType}|${x.code ?? x.ref}`) ?? 0) > 1) return t("Duplicate relation");
      return null;
    });
  }, [rows, selfCode, t]);
  const nProblems = problems.filter(Boolean).length;

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return rows.map((x, i) => ({ ...x, i })).filter((x) => !f || [x.r.RelationType, x.ref, nameOf(x.r, x.code)].some((s) => String(s ?? "").toLowerCase().includes(f)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter]);

  const make = (relType: string, ref: string, extra?: { fraction?: number | null; owned?: string; targetKind?: ProcessTargetKind }) => {
    const rel: any = { RelationType: relType, [uriKey]: ref };
    if (kind === "class" && relType === "HasMaterial" && extra?.fraction != null) rel.Fraction = extra.fraction;
    if (isCross && extra?.targetKind) rel.RelatedTargetKind = extra.targetKind;
    if (extra?.owned) rel.OwnedUri = extra.owned;
    return rel as AnyRelation;
  };
  const add = () => {
    if (!targetValid) return;
    onChange([...relations, make(type, targetRef, { fraction, owned: useOwnUri ? owned : undefined, targetKind: targetResolved.targetKind })]);
    setTarget("");
    setFraction(null);
    setOwned("");
  };
  const update = (i: number, patch: Record<string, any>) => {
    const next = relations.slice();
    const item: any = { ...next[i], ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined || v === "" || v === null) delete item[k];
    if (item.RelationType !== "HasMaterial") delete item.Fraction;
    next[i] = item;
    onChange(next);
  };
  const removeRows = (list: number[]) => {
    const rm = new Set(list);
    onChange(relations.filter((_, i) => !rm.has(i)));
    setSelected(new Set());
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = relations.slice();
    const [item] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, item);
    onChange(next);
  };
  const sortBy = (fn: (x: (typeof rows)[number]) => string) => {
    const order = rows.map((x, i) => ({ x, i })).sort((a, b) => fn(a.x).localeCompare(fn(b.x), undefined, { numeric: true }));
    onChange(order.map(({ i }) => relations[i]));
  };
  const copyAll = async () => {
    const text = rows.map((x) => [x.r.RelationType, nameOf(x.r, x.code), x.ref, (x.r as any).Fraction ?? "", x.r.OwnedUri ?? ""].join("\t")).join("\n");
    await navigator.clipboard?.writeText(text);
    notifyOk(t("{{n}} relations copied", { n: rows.length }));
  };
  const addMany = (relType: string, refs: string[]) => {
    const existing = new Set(rows.map((x) => `${x.r.RelationType}|${x.code ?? x.ref}`));
    const next = relations.slice();
    let skipped = 0;
    for (const raw of refs) {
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
        <Autocomplete
          data={options}
          value={target}
          onChange={setTarget}
          placeholder={
            kind === "class"
              ? t("Target class: name, code or URI…")
              : isDemand
                ? t("Group of properties or class property: name or code…")
                : isPurposeProcs
                  ? t("Process: name or GUID…")
                  : isDocsOnly
                    ? t("Document: DTC or document type…")
                    : isProcess
                      ? t("Target use case, process, document, group of properties or class property…")
                      : kind === "purpose"
                        ? t("Target use case, process or document: name, DTC or URI…")
                        : t("Target property: name, code or URI…")
          }
          style={{ flex: "1 1 240px" }}
          limit={80}
          error={target && !targetValid ? true : undefined}
          leftSection={target && targetStatus === "external" ? <IconWorld size={14} /> : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          comboboxProps={{ zIndex: 400 }}
        />
        {kind === "class" && type === "HasMaterial" && (
          <NumberInput placeholder={t("Fraction")} value={fraction ?? ""} onChange={(v) => setFraction(v === "" ? null : Number(v))} w={110} min={0} max={1} step={0.1} decimalScale={4} />
        )}
        {useOwnUri && <TextInput placeholder={t("Owned URI")} value={owned} onChange={(e) => setOwned(e.currentTarget.value)} w={180} />}
        <Button leftSection={<IconPlus size={16} />} onClick={add} disabled={!targetValid}>{t("Add")}</Button>
        <Tooltip label={t("Paste list…")}>
          <ActionIcon variant="default" size="lg" onClick={() => setPasteOpen(true)} aria-label={t("Paste list…")}><IconClipboardList size={16} /></ActionIcon>
        </Tooltip>
        <Menu position="bottom-end" shadow="md">
          <Menu.Target><ActionIcon variant="default" size="lg" aria-label={t("More")}><IconDots size={16} /></ActionIcon></Menu.Target>
          <Menu.Dropdown>
            {!isSimplified && <Menu.Item leftSection={<IconSortAZ size={14} />} onClick={() => sortBy((x) => `${x.r.RelationType}|${nameOf(x.r, x.code)}`)} disabled={rows.length < 2}>{t("Sort by relation type")}</Menu.Item>}
            <Menu.Item leftSection={<IconSortAZ size={14} />} onClick={() => sortBy((x) => String(nameOf(x.r, x.code)))} disabled={rows.length < 2}>{t("Sort by target")}</Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconCopy size={14} />} onClick={copyAll} disabled={!rows.length}>{t("Copy as table")}</Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={() => removeRows(rows.map((_, i) => i))} disabled={!rows.length}>{t("Remove all")}</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      {target && !targetValid && <Text size="xs" c="red" mt={-4} mb={6}>{t("Unknown code. Pick an entry from the list or enter a bSDD URI.")}</Text>}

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
              <Table.Th>{t("Target")}</Table.Th>
              <Table.Th>{t("URI / Code")}</Table.Th>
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
                  <Table.Td>
                    <Group gap={6} wrap="nowrap" px={8} style={{ minWidth: 0 }}>
                      {status === "internal" && code ? (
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
                                  <Anchor size="sm" truncate {...clicks(() => openClass(code), () => editClassPopup(code))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : targetKind === "class_property" && cpInfo ? (
                                  <Anchor size="sm" truncate {...clicks(() => openClass(cpInfo.classCode), () => editClassPropertyPopup(cpInfo.classCode, cpInfo.cpCode))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : targetKind === "document" ? (
                                  <Anchor size="sm" truncate onClick={() => openDocument(code)}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
                                ) : (
                                  <Anchor size="sm" truncate onClick={() => (targetKind === "process" ? openProcess(code) : openPurpose(code))}>
                                    {nameOf(r, code, targetKind)}
                                  </Anchor>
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
                  <Table.Td>
                    <input
                      className={`av-input mono${status === "unknown" ? " av-error" : ""}`}
                      value={ref}
                      title={ref}
                      onChange={(e) => update(i, { [uriKey]: e.currentTarget.value, [nameKey]: undefined })}
                    />
                  </Table.Td>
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
                  ? t("Link groups of properties and class properties required by this process. They also appear under Relations.")
                  : isPurposeProcs
                    ? t("Link processes to this use case. They also appear under Relations.")
                    : isDocsOnly
                      ? t("Link documents here. They also appear under Relations.")
                      : kind === "process"
                        ? t("Link this process to use cases, other processes, documents, groups of properties, class properties or external references.")
                        : kind === "purpose"
                          ? t("Link this use case to other use cases, processes, documents or external references.")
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
  const refs = text.split(/[\n;\t]/).map((s) => s.trim()).filter(Boolean);
  const add = () => {
    const res = props.onAdd(type, refs);
    notifyOk(t("{{n}} relations added", { n: res.added }) + (res.skipped ? ` · ${t("{{n}} skipped", { n: res.skipped })}` : ""));
    setText("");
    props.onClose();
  };
  return (
    <Modal opened={props.opened} onClose={props.onClose} title={t("Add several relations")} size="lg" zIndex={400}>
      <Stack gap="xs">
        {props.kind !== "process-demand" && props.kind !== "purpose-processes" && props.kind !== "purpose-documents" && props.kind !== "process-documents" && (
          <Select label={t("Relation")} data={props.types} value={type} onChange={(v) => setType(v ?? type)} allowDeselect={false} renderOption={props.renderType} comboboxProps={{ zIndex: 500 }} />
        )}
        <Textarea
          label={
            props.kind === "class"
              ? t("Target classes")
              : props.kind === "process-demand"
                ? t("Target groups of properties or class properties")
                : props.kind === "purpose-processes"
                  ? t("Target processes")
                  : props.kind === "purpose-documents" || props.kind === "process-documents"
                    ? t("Target documents")
                    : props.kind === "process" || props.kind === "purpose"
                      ? t("Target use cases or processes")
                      : t("Target properties")
          }
          description={t("One code or bSDD URI per line. Unknown, duplicate and self references are skipped.")}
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
