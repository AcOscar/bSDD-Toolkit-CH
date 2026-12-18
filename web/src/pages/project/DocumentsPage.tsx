import { ActionIcon, Anchor, Badge, Button, Group, MultiSelect, Paper, Stack, Table, Text, TextInput, ThemeIcon, Title, Tooltip } from "@mantine/core";
import {
  IconArrowDown,
  IconArrowUp,
  IconFileText,
  IconPencil,
  IconPlus,
  IconRoute2,
  IconSearch,
  IconTargetArrow,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { divider, useContextMenu } from "../../components/ContextMenu";
import { askConfirm } from "../../components/dialogs";
import {
  dtcCategoryDisplay,
  dtcCode1,
  dtcSubcategoryDisplay,
  effectiveBwd16Categories,
  effectiveBwd16Subcategories,
} from "../../bwd16";
import { documentTitle } from "../../forms/DocumentForm";
import { purposeCode, purposeLabel } from "../../forms/PurposeForm";
import { attempt } from "../../notify";
import { go, openProcess, openPurpose } from "../../state/nav";
import { op, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { openUi } from "../../state/ui";
import type { DocumentEntry, LoinEntry, ProcessEntry } from "../../types";

type SortKey =
  | "category"
  | "classification"
  | "dtc"
  | "dokumentart"
  | "ergaenzung"
  | "format"
  | "qualitaet"
  | "dokumentation"
  | "sia_phasen"
  | "fachbereiche"
  | "usedBy";

type TableColKey = Exclude<SortKey, "usedBy">;

const COLUMNS: { key: TableColKey; label: string; mono?: boolean; nowrap?: boolean }[] = [
  { key: "category", label: "Category" },
  { key: "classification", label: "Classification" },
  { key: "dtc", label: "DTC", mono: true, nowrap: true },
  { key: "dokumentart", label: "Document type" },
  { key: "ergaenzung", label: "Supplement" },
  { key: "format", label: "Format", nowrap: true },
  { key: "qualitaet", label: "Quality" },
  { key: "dokumentation", label: "Documentation" },
  { key: "sia_phasen", label: "SIA phases", nowrap: true },
  { key: "fachbereiche", label: "Disciplines" },
];

const EMPTY_TOKEN = "__empty__";
const USED_TOKEN = "__used__";
const UNUSED_TOKEN = "__unused__";

function splitTokens(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchesTokenFilter(raw: string | null | undefined, selected: string[]): boolean {
  if (!selected.length) return true;
  const tokens = splitTokens(raw);
  if (!tokens.length) return selected.includes(EMPTY_TOKEN);
  return tokens.some((tok) => selected.includes(tok));
}

function matchesSingleFilter(val: string, selected: string[]): boolean {
  if (!selected.length) return true;
  if (!val) return selected.includes(EMPTY_TOKEN);
  return selected.includes(val);
}

export function DocumentsPage() {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const { guid: rawGuid } = useParams();
  const current = rawGuid ? decodeURIComponent(rawGuid) : null;
  const doc = useProject((s) => s.doc);
  const openMenu = useContextMenu((s) => s.open);
  const [filter, setFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [classificationFilter, setClassificationFilter] = useState<string[]>([]);
  const [formatFilter, setFormatFilter] = useState<string[]>([]);
  const [dokumentationFilter, setDokumentationFilter] = useState<string[]>([]);
  const [siaFilter, setSiaFilter] = useState<string[]>([]);
  const [fachbereichFilter, setFachbereichFilter] = useState<string[]>([]);
  const [usedByFilter, setUsedByFilter] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const allDocuments = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const allPurposes = useMemo(() => doc?.extras.loin?.purposes ?? [], [doc?.extras.loin?.purposes]);
  const allProcesses = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const categories = useMemo(() => effectiveBwd16Categories(doc?.extras.bwd16_categories), [doc?.extras.bwd16_categories]);
  const subcategories = useMemo(
    () => effectiveBwd16Subcategories(doc?.extras.bwd16_subcategories),
    [doc?.extras.bwd16_subcategories],
  );

  const usageMap = useMemo(() => {
    const map = new Map<string, { purposes: LoinEntry[]; processes: ProcessEntry[] }>();
    const ensure = (g: string) => {
      let entry = map.get(g);
      if (!entry) {
        entry = { purposes: [], processes: [] };
        map.set(g, entry);
      }
      return entry;
    };
    for (const uc of allPurposes) {
      const seen = new Set<string>();
      for (const r of uc.relations ?? []) {
        const g = r.RelatedPurposeUri;
        if (g && !seen.has(g)) {
          seen.add(g);
          ensure(g).purposes.push(uc);
        }
      }
    }
    for (const pr of allProcesses) {
      const seen = new Set<string>();
      for (const r of pr.relations ?? []) {
        const g = r.RelatedProcessUri;
        if (g && !seen.has(g)) {
          seen.add(g);
          ensure(g).processes.push(pr);
        }
      }
    }
    return map;
  }, [allPurposes, allProcesses]);

  const cellValue = (d: DocumentEntry, key: SortKey): string => {
    if (key === "category") return dtcCategoryDisplay(d.dtc, categories);
    if (key === "classification") return dtcSubcategoryDisplay(d.dtc, subcategories);
    if (key === "usedBy") {
      const used = usageMap.get(d.guid);
      if (!used) return "";
      return [...used.purposes.map((u) => purposeLabel(u)), ...used.processes.map((p) => p.name)].join(", ");
    }
    return String(d[key] ?? "");
  };

  const categoryOptions = useMemo(() => {
    const vals = new Set<string>();
    let hasEmpty = false;
    for (const d of allDocuments) {
      const v = dtcCategoryDisplay(d.dtc, categories);
      if (v) vals.add(v);
      else hasEmpty = true;
    }
    const items = [...vals].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((v) => ({ value: v, label: v }));
    if (hasEmpty) items.push({ value: EMPTY_TOKEN, label: t("(Empty)") });
    return items;
  }, [allDocuments, categories, t]);

  const classificationOptions = useMemo(() => {
    const selectedCatCodes = new Set(
      categoryFilter
        .filter((v) => v !== EMPTY_TOKEN)
        .map((v) => dtcCode1(v))
        .filter(Boolean),
    );
    const vals = new Set<string>();
    let hasEmpty = false;
    for (const d of allDocuments) {
      const c1 = dtcCode1(d.dtc);
      if (selectedCatCodes.size > 0 && !selectedCatCodes.has(c1)) continue;
      const v = dtcSubcategoryDisplay(d.dtc, subcategories);
      if (v) vals.add(v);
      else hasEmpty = true;
    }
    // Keep already-picked classification values visible so the user can always unpick them
    for (const picked of classificationFilter) {
      if (picked !== EMPTY_TOKEN) vals.add(picked);
      else hasEmpty = true;
    }
    const items = [...vals].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((v) => ({ value: v, label: v }));
    if (hasEmpty) items.push({ value: EMPTY_TOKEN, label: t("(Empty)") });
    return items;
  }, [allDocuments, subcategories, categoryFilter, classificationFilter, t]);

  const buildTokenOptions = (getter: (d: DocumentEntry) => string | undefined, numericSort = false) => {
    const vals = new Set<string>();
    let hasEmpty = false;
    for (const d of allDocuments) {
      const toks = splitTokens(getter(d));
      if (toks.length === 0) hasEmpty = true;
      else for (const tok of toks) vals.add(tok);
    }
    const items = [...vals]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: numericSort }))
      .map((v) => ({ value: v, label: v }));
    if (hasEmpty) items.push({ value: EMPTY_TOKEN, label: t("(Empty)") });
    return items;
  };

  const formatOptions = useMemo(() => buildTokenOptions((d) => d.format), [allDocuments, t]);
  const dokumentationOptions = useMemo(() => buildTokenOptions((d) => d.dokumentation), [allDocuments, t]);
  // Lexicographic sort keeps SIA 112 phase order: 11, 21, 22, 31, 32, 33, 41, 51, 52, 53, 6
  const siaOptions = useMemo(() => buildTokenOptions((d) => d.sia_phasen, false), [allDocuments, t]);
  const fachbereichOptions = useMemo(() => buildTokenOptions((d) => d.fachbereiche), [allDocuments, t]);

  const usedByOptions = useMemo(() => {
    const ucCounts = new Map<string, number>();
    const prCounts = new Map<string, number>();
    for (const d of allDocuments) {
      const used = usageMap.get(d.guid);
      if (!used) continue;
      for (const u of used.purposes) ucCounts.set(u.guid, (ucCounts.get(u.guid) ?? 0) + 1);
      for (const p of used.processes) prCounts.set(p.guid, (prCounts.get(p.guid) ?? 0) + 1);
    }
    const groups: { group: string; items: { value: string; label: string }[] }[] = [
      {
        group: t("Status"),
        items: [
          { value: USED_TOKEN, label: t("Used") },
          { value: UNUSED_TOKEN, label: t("Unused") },
        ],
      },
    ];
    if (allPurposes.length > 0) {
      groups.push({
        group: t("Use Cases"),
        items: [...allPurposes]
          .sort((a, b) => purposeLabel(a).localeCompare(purposeLabel(b), undefined, { numeric: true }))
          .map((u) => {
            const c = ucCounts.get(u.guid) ?? 0;
            const lbl = purposeLabel(u);
            return { value: `uc:${u.guid}`, label: c > 0 ? `${lbl} (${c})` : lbl };
          }),
      });
    }
    if (allProcesses.length > 0) {
      groups.push({
        group: t("Processes"),
        items: [...allProcesses]
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          .map((p) => {
            const c = prCounts.get(p.guid) ?? 0;
            return { value: `pr:${p.guid}`, label: c > 0 ? `${p.name} (${c})` : p.name };
          }),
      });
    }
    return groups;
  }, [allDocuments, allPurposes, allProcesses, usageMap, t]);

  const hasColumnFilters =
    categoryFilter.length > 0 ||
    classificationFilter.length > 0 ||
    formatFilter.length > 0 ||
    dokumentationFilter.length > 0 ||
    siaFilter.length > 0 ||
    fachbereichFilter.length > 0 ||
    usedByFilter.length > 0;
  const isFiltered = !!filter.trim() || hasColumnFilters;

  const resetAllFilters = () => {
    setFilter("");
    setCategoryFilter([]);
    setClassificationFilter([]);
    setFormatFilter([]);
    setDokumentationFilter([]);
    setSiaFilter([]);
    setFachbereichFilter([]);
    setUsedByFilter([]);
  };

  const documents = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = allDocuments.filter((d) => {
      const catDisp = dtcCategoryDisplay(d.dtc, categories);
      const clsDisp = dtcSubcategoryDisplay(d.dtc, subcategories);
      if (!matchesSingleFilter(catDisp, categoryFilter)) return false;
      if (!matchesSingleFilter(clsDisp, classificationFilter)) return false;
      if (!matchesTokenFilter(d.format, formatFilter)) return false;
      if (!matchesTokenFilter(d.dokumentation, dokumentationFilter)) return false;
      if (!matchesTokenFilter(d.sia_phasen, siaFilter)) return false;
      if (!matchesTokenFilter(d.fachbereiche, fachbereichFilter)) return false;
      const used = usageMap.get(d.guid);
      if (usedByFilter.length > 0) {
        const totalUsed = (used?.purposes.length ?? 0) + (used?.processes.length ?? 0);
        const ok = usedByFilter.some((v) => {
          if (v === USED_TOKEN) return totalUsed > 0;
          if (v === UNUSED_TOKEN) return totalUsed === 0;
          if (v.startsWith("uc:")) return !!used?.purposes.some((u) => u.guid === v.slice(3));
          if (v.startsWith("pr:")) return !!used?.processes.some((p) => p.guid === v.slice(3));
          return false;
        });
        if (!ok) return false;
      }
      if (!f) return true;
      return [
        catDisp,
        clsDisp,
        d.dtc,
        d.dokumentart,
        d.ergaenzung,
        d.format,
        d.qualitaet,
        d.dokumentation,
        d.sia_phasen,
        d.fachbereiche,
        d.guid,
        ...(used?.purposes.map((u) => purposeLabel(u)) ?? []),
        ...(used?.processes.map((p) => p.name) ?? []),
      ].some((v) => (v ?? "").toLowerCase().includes(f));
    });
    if (sort) {
      list.sort((a, b) => cellValue(a, sort.key).localeCompare(cellValue(b, sort.key), undefined, { numeric: true }) * sort.dir);
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    allDocuments,
    filter,
    categoryFilter,
    classificationFilter,
    formatFilter,
    dokumentationFilter,
    siaFilter,
    fachbereichFilter,
    usedByFilter,
    sort,
    categories,
    subcategories,
    usageMap,
  ]);

  useEffect(() => {
    if (!current || !bodyRef.current) return;
    bodyRef.current.querySelector(`[data-doc-guid="${CSS.escape(current)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  if (!doc) return null;

  const openNew = () => openUi({ documentEditor: { onCreated: (g) => go("documents", g, true) } });
  const openEdit = (d: DocumentEntry) => openUi({ documentEditor: { guid: d.guid } });

  const move = (guid: string, dir: -1 | 1) => {
    const order = allDocuments.map((x) => x.guid);
    const i = order.indexOf(guid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void attempt(() => op("document.reorder", { order }));
  };

  const remove = async (d: DocumentEntry) => {
    const ok = await askConfirm(t("Delete"), t("Delete document '{{name}}'?", { name: documentTitle(d) }), t("Delete"), true);
    if (ok && (await attempt(() => op("document.remove", { guid: d.guid }).then(() => true))) && current === d.guid) {
      go("documents", null, true);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName) || ro) return;
    if (!current) return;
    const target = allDocuments.find((d) => d.guid === current);
    if (!target) return;
    if (e.key === "Delete") {
      e.preventDefault();
      void remove(target);
    } else if (e.key === "Enter") {
      e.preventDefault();
      openEdit(target);
    }
  };

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 }));

  const canReorder = !ro && !isFiltered && !sort;

  const activeFilterCountFor: Partial<Record<SortKey, number>> = {
    category: categoryFilter.length,
    classification: classificationFilter.length,
    format: formatFilter.length,
    dokumentation: dokumentationFilter.length,
    sia_phasen: siaFilter.length,
    fachbereiche: fachbereichFilter.length,
    usedBy: usedByFilter.length,
  };

  return (
    <div className="page fill">
      <div className="page-inner fill" style={{ maxWidth: "none" }}>
        <Group justify="space-between" align="center" mb="xs" gap="sm" wrap="wrap">
          <Group gap="xs" wrap="nowrap">
            <Title order={2}>{t("Documents")}</Title>
            <Badge size="lg" variant="light" color={isFiltered ? "blue" : "gray"}>
              {isFiltered ? `${documents.length} / ${allDocuments.length}` : allDocuments.length}
            </Badge>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <TextInput
              leftSection={<IconSearch size={14} />}
              placeholder={t("Filter…")}
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
              w={260}
            />
            {isFiltered && (
              <Button variant="subtle" color="gray" size="sm" leftSection={<IconX size={14} />} onClick={resetAllFilters}>
                {t("Reset filters")}
              </Button>
            )}
            <Button data-edit leftSection={<IconPlus size={14} />} onClick={openNew}>
              {t("New Document")}
            </Button>
          </Group>
        </Group>

        {allDocuments.length > 0 && (
          <Group gap="xs" mb="sm" align="flex-start" wrap="wrap">
            <MultiSelect
              size="xs"
              placeholder={t("Category")}
              aria-label={t("Category")}
              data={categoryOptions}
              value={categoryFilter}
              onChange={setCategoryFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 175px", minWidth: 155 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("Classification")}
              aria-label={t("Classification")}
              data={classificationOptions}
              value={classificationFilter}
              onChange={setClassificationFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 195px", minWidth: 165 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("Format")}
              aria-label={t("Format")}
              data={formatOptions}
              value={formatFilter}
              onChange={setFormatFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 140px", minWidth: 130 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("Documentation")}
              aria-label={t("Documentation")}
              data={dokumentationOptions}
              value={dokumentationFilter}
              onChange={setDokumentationFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 175px", minWidth: 150 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("SIA phases")}
              aria-label={t("SIA phases")}
              data={siaOptions}
              value={siaFilter}
              onChange={setSiaFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 135px", minWidth: 120 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("Disciplines")}
              aria-label={t("Disciplines")}
              data={fachbereichOptions}
              value={fachbereichFilter}
              onChange={setFachbereichFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 180px", minWidth: 155 }}
            />
            <MultiSelect
              size="xs"
              placeholder={t("Used by")}
              aria-label={t("Used by")}
              data={usedByOptions}
              value={usedByFilter}
              onChange={setUsedByFilter}
              searchable
              clearable
              hidePickedOptions
              maxDropdownHeight={260}
              comboboxProps={{ zIndex: 400 }}
              style={{ flex: "1 1 175px", minWidth: 150 }}
            />
          </Group>
        )}

        {allDocuments.length === 0 ? (
          <Stack align="center" justify="center" style={{ flex: 1 }} gap="sm" p="xl">
            <ThemeIcon size={56} radius="xl" variant="light"><IconFileText size={30} /></ThemeIcon>
            <Title order={4}>{t("Documents")}</Title>
            <Text c="dimmed" ta="center" maw={440}>
              {t("Documents are defined once and linked to use cases and processes.")}
            </Text>
            <Button data-edit leftSection={<IconPlus size={14} />} onClick={openNew}>{t("New Document")}</Button>
          </Stack>
        ) : (
          <Paper withBorder radius="md" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div ref={bodyRef} style={{ flex: 1, overflow: "auto" }} tabIndex={-1} onKeyDown={onKeyDown}>
              <Table stickyHeader highlightOnHover verticalSpacing="xs" horizontalSpacing="sm" style={{ minWidth: 1420 }}>
                <Table.Thead>
                  <Table.Tr>
                    {COLUMNS.map((col) => {
                      const activeCount = activeFilterCountFor[col.key] ?? 0;
                      return (
                        <Table.Th
                          key={col.key}
                          onClick={() => toggleSort(col.key)}
                          style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                        >
                          <Group gap={4} wrap="nowrap">
                            <span>
                              {col.key === "dtc" ? col.label : t(col.label)}
                              {sort?.key === col.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                            </span>
                            {activeCount > 0 && (
                              <Badge size="xs" circle variant="filled" color="blue">
                                {activeCount}
                              </Badge>
                            )}
                          </Group>
                        </Table.Th>
                      );
                    })}
                    <Table.Th
                      onClick={() => toggleSort("usedBy")}
                      style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                    >
                      <Group gap={4} wrap="nowrap">
                        <span>
                          {t("Used by")}
                          {sort?.key === "usedBy" ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                        </span>
                        {(activeFilterCountFor.usedBy ?? 0) > 0 && (
                          <Badge size="xs" circle variant="filled" color="blue">
                            {activeFilterCountFor.usedBy}
                          </Badge>
                        )}
                      </Group>
                    </Table.Th>
                    {!ro && <Table.Th w={116} />}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {documents.map((d) => {
                    const idx = allDocuments.findIndex((x) => x.guid === d.guid);
                    const isSel = d.guid === current;
                    const used = usageMap.get(d.guid);
                    return (
                      <Table.Tr
                        key={d.guid}
                        data-doc-guid={d.guid}
                        bg={isSel ? "var(--mantine-primary-color-light)" : undefined}
                        onClick={() => go("documents", d.guid, true)}
                        onDoubleClick={() => openEdit(d)}
                        onContextMenu={(e) => {
                          go("documents", d.guid, true);
                          openMenu(e, [
                            { label: t("Edit"), icon: <IconPencil size={14} />, onClick: () => openEdit(d) },
                            { label: t("New"), icon: <IconPlus size={14} />, onClick: openNew, disabled: ro },
                            { label: t("Move up"), icon: <IconArrowUp size={14} />, onClick: () => move(d.guid, -1), disabled: !canReorder || idx <= 0 },
                            { label: t("Move down"), icon: <IconArrowDown size={14} />, onClick: () => move(d.guid, 1), disabled: !canReorder || idx >= allDocuments.length - 1 },
                            divider,
                            { label: t("Delete"), icon: <IconTrash size={14} />, color: "red", shortcut: "Del", onClick: () => void remove(d), disabled: ro },
                          ]);
                        }}
                        style={{ cursor: "pointer" }}
                      >
                        {COLUMNS.map((col) => (
                          <Table.Td
                            key={col.key}
                            className={col.mono ? "mono" : undefined}
                            style={{
                              verticalAlign: "top",
                              whiteSpace: col.nowrap ? "nowrap" : "pre-wrap",
                              fontWeight: col.key === "dtc" ? 600 : undefined,
                            }}
                          >
                            {cellValue(d, col.key)}
                          </Table.Td>
                        ))}
                        <Table.Td style={{ verticalAlign: "top" }}>
                          {used && (used.purposes.length > 0 || used.processes.length > 0) ? (
                            <Group gap={4} wrap="wrap">
                              {used.purposes.map((uc) => (
                                <Anchor
                                  key={uc.guid}
                                  size="xs"
                                  title={purposeLabel(uc)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPurpose(uc.guid);
                                  }}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                >
                                  <Badge size="xs" variant="light" color="blue" leftSection={<IconTargetArrow size={10} />} style={{ cursor: "pointer" }}>
                                    {purposeCode(uc)}
                                  </Badge>
                                </Anchor>
                              ))}
                              {used.processes.map((pr) => (
                                <Anchor
                                  key={pr.guid}
                                  size="xs"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openProcess(pr.guid);
                                  }}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                >
                                  <Badge size="xs" variant="light" color="teal" leftSection={<IconRoute2 size={10} />} style={{ cursor: "pointer" }}>
                                    {pr.name}
                                  </Badge>
                                </Anchor>
                              ))}
                            </Group>
                          ) : (
                            <Text size="xs" c="dimmed">—</Text>
                          )}
                        </Table.Td>
                        {!ro && (
                          <Table.Td style={{ verticalAlign: "top" }} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                            <Group gap={2} wrap="nowrap" justify="flex-end">
                              <Tooltip label={t("Edit")}>
                                <ActionIcon size="sm" variant="subtle" aria-label={t("Edit")} onClick={() => openEdit(d)}>
                                  <IconPencil size={14} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t("Move up")}>
                                <ActionIcon size="sm" variant="subtle" aria-label={t("Move up")} disabled={!canReorder || idx <= 0} onClick={() => move(d.guid, -1)}>
                                  <IconArrowUp size={14} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t("Move down")}>
                                <ActionIcon size="sm" variant="subtle" aria-label={t("Move down")} disabled={!canReorder || idx >= allDocuments.length - 1} onClick={() => move(d.guid, 1)}>
                                  <IconArrowDown size={14} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t("Delete")}>
                                <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Delete")} onClick={() => void remove(d)}>
                                  <IconTrash size={14} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Table.Td>
                        )}
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
              {documents.length === 0 && <div className="empty-hint">{t("Nothing found")}</div>}
            </div>
          </Paper>
        )}
      </div>
    </div>
  );
}
