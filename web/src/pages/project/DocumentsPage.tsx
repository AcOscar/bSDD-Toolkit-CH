import { ActionIcon, Anchor, Badge, Button, Group, Paper, Stack, Table, Text, TextInput, ThemeIcon, Title, Tooltip } from "@mantine/core";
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
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { divider, useContextMenu } from "../../components/ContextMenu";
import { askConfirm } from "../../components/dialogs";
import {
  dtcCategoryText,
  dtcCode1,
  dtcCode3,
  dtcSubcategoryText,
  effectiveBwd16Categories,
  effectiveBwd16Subcategories,
} from "../../bwd16";
import { documentTitle } from "../../forms/DocumentForm";
import { attempt } from "../../notify";
import { go, openProcess, openPurpose } from "../../state/nav";
import { op, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { openUi } from "../../state/ui";
import type { DocumentEntry, LoinEntry, ProcessEntry } from "../../types";

type SortKey = "code1" | "bwd16" | "code3" | "bwd16_sub" | "dtc" | "dokumentart" | "ergaenzung" | "format" | "qualitaet" | "dokumentation" | "sia_phasen" | "fachbereiche";

const COLUMNS: { key: SortKey; label: string; mono?: boolean; nowrap?: boolean }[] = [
  { key: "code1", label: "BWD16 (1)", mono: true, nowrap: true },
  { key: "bwd16", label: "BWD16 category" },
  { key: "code3", label: "BWD16 (3)", mono: true, nowrap: true },
  { key: "bwd16_sub", label: "BWD16 classification" },
  { key: "dtc", label: "DTC", mono: true, nowrap: true },
  { key: "dokumentart", label: "Document type" },
  { key: "ergaenzung", label: "Supplement" },
  { key: "format", label: "Format", nowrap: true },
  { key: "qualitaet", label: "Quality" },
  { key: "dokumentation", label: "Documentation" },
  { key: "sia_phasen", label: "SIA phases", nowrap: true },
  { key: "fachbereiche", label: "Disciplines" },
];

export function DocumentsPage() {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const { guid: rawGuid } = useParams();
  const current = rawGuid ? decodeURIComponent(rawGuid) : null;
  const doc = useProject((s) => s.doc);
  const openMenu = useContextMenu((s) => s.open);
  const [filter, setFilter] = useState("");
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
    if (key === "code1") return dtcCode1(d.dtc);
    if (key === "bwd16") return dtcCategoryText(d.dtc, categories);
    if (key === "code3") return dtcCode3(d.dtc);
    if (key === "bwd16_sub") return dtcSubcategoryText(d.dtc, subcategories);
    return String(d[key] ?? "");
  };

  const documents = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f
      ? allDocuments.filter((d) =>
          [
            dtcCode1(d.dtc),
            dtcCategoryText(d.dtc, categories),
            dtcCode3(d.dtc),
            dtcSubcategoryText(d.dtc, subcategories),
            d.dtc,
            d.dokumentart,
            d.ergaenzung,
            d.format,
            d.qualitaet,
            d.dokumentation,
            d.sia_phasen,
            d.fachbereiche,
            d.guid,
          ].some((v) => (v ?? "").toLowerCase().includes(f)),
        )
      : [...allDocuments];
    if (sort) {
      list.sort((a, b) => cellValue(a, sort.key).localeCompare(cellValue(b, sort.key), undefined, { numeric: true }) * sort.dir);
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDocuments, filter, sort, categories, subcategories]);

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
    if ((e.target as HTMLElement).tagName === "INPUT" || ro) return;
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

  const canReorder = !ro && !filter.trim() && !sort;

  return (
    <div className="page fill">
      <div className="page-inner fill" style={{ maxWidth: "none" }}>
        <Group justify="space-between" align="center" mb="sm" gap="sm" wrap="wrap">
          <Group gap="xs" wrap="nowrap">
            <Title order={2}>{t("Documents")}</Title>
            <Badge size="lg" variant="light" color="gray">{allDocuments.length}</Badge>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <TextInput
              leftSection={<IconSearch size={14} />}
              placeholder={t("Filter…")}
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
              w={260}
            />
            <Button data-edit leftSection={<IconPlus size={14} />} onClick={openNew}>
              {t("New Document")}
            </Button>
          </Group>
        </Group>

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
              <Table stickyHeader highlightOnHover verticalSpacing="xs" horizontalSpacing="sm" style={{ minWidth: 1520 }}>
                <Table.Thead>
                  <Table.Tr>
                    {COLUMNS.map((col) => (
                      <Table.Th
                        key={col.key}
                        onClick={() => toggleSort(col.key)}
                        style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                      >
                        {col.key === "dtc" ? col.label : t(col.label)}
                        {sort?.key === col.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                      </Table.Th>
                    ))}
                    <Table.Th style={{ whiteSpace: "nowrap" }}>{t("Used by")}</Table.Th>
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
                              fontWeight: col.key === "dtc" || col.key === "code1" ? 600 : undefined,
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
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPurpose(uc.guid);
                                  }}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                >
                                  <Badge size="xs" variant="light" color="blue" leftSection={<IconTargetArrow size={10} />} style={{ cursor: "pointer" }}>
                                    {uc.name}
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
