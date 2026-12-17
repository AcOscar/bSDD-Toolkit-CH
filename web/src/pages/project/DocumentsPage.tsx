import { ActionIcon, Badge, Button, Group, Menu, Stack, Tabs, Text, TextInput, ThemeIcon, Title, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconDots,
  IconFileText,
  IconLink,
  IconPlus,
  IconRoute2,
  IconSearch,
  IconTargetArrow,
  IconTrash,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { divider, useContextMenu } from "../../components/ContextMenu";
import { askConfirm } from "../../components/dialogs";
import { DocumentForm, documentTitle } from "../../forms/DocumentForm";
import { Split } from "../../layout/Split";
import { attempt, notifyOk } from "../../notify";
import { go, openProcess, openPurpose } from "../../state/nav";
import { op, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { openUi } from "../../state/ui";
import type { DocumentEntry } from "../../types";

export function DocumentsPage() {
  const { guid: rawGuid } = useParams();
  const guid = rawGuid ? decodeURIComponent(rawGuid) : null;
  return (
    <Split storeKey="bsdd-split-documents" side={<DocumentList current={guid} />} showDetail={!!guid}>
      {guid ? <DocumentDetail key={guid} guid={guid} /> : <Empty />}
    </Split>
  );
}

function Empty() {
  const { t } = useTranslation();
  return (
    <Stack align="center" justify="center" h="100%" gap="sm" p="xl">
      <ThemeIcon size={56} radius="xl" variant="light"><IconFileText size={30} /></ThemeIcon>
      <Title order={4}>{t("Documents")}</Title>
      <Text c="dimmed" ta="center" maw={420}>{t("Documents are defined once and linked to use cases and processes. Select a document on the left to edit it.")}</Text>
      <Button data-edit leftSection={<IconPlus size={14} />} onClick={() => openUi({ documentEditor: { onCreated: (g) => go("documents", g) } })}>{t("New Document")}</Button>
    </Stack>
  );
}

function DocumentList({ current }: { current: string | null }) {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const doc = useProject((s) => s.doc);
  const openMenu = useContextMenu((s) => s.open);
  const [filter, setFilter] = useState("");
  const allDocuments = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const allPurposes = useMemo(() => doc?.extras.loin?.purposes ?? [], [doc?.extras.loin?.purposes]);
  const allProcesses = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);

  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const uc of allPurposes) {
      const seen = new Set<string>();
      for (const r of uc.relations ?? []) {
        if (r.RelatedPurposeUri && !seen.has(r.RelatedPurposeUri)) {
          seen.add(r.RelatedPurposeUri);
          m.set(r.RelatedPurposeUri, (m.get(r.RelatedPurposeUri) ?? 0) + 1);
        }
      }
    }
    for (const pr of allProcesses) {
      const seen = new Set<string>();
      for (const r of pr.relations ?? []) {
        if (r.RelatedProcessUri && !seen.has(r.RelatedProcessUri)) {
          seen.add(r.RelatedProcessUri);
          m.set(r.RelatedProcessUri, (m.get(r.RelatedProcessUri) ?? 0) + 1);
        }
      }
    }
    return m;
  }, [allPurposes, allProcesses]);

  const documents = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return allDocuments;
    return allDocuments.filter((d) =>
      [d.dtc, d.dokumentart, d.ergaenzung, d.format, d.qualitaet, d.dokumentation, d.sia_phasen, d.fachbereiche, d.guid]
        .some((v) => (v ?? "").toLowerCase().includes(f)),
    );
  }, [allDocuments, filter]);

  if (!doc) return null;

  const openNew = () => openUi({ documentEditor: { onCreated: (g) => go("documents", g) } });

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
    if (e.key === "Delete" && current) {
      const target = allDocuments.find((d) => d.guid === current);
      if (target) {
        e.preventDefault();
        void remove(target);
      }
    }
  };

  return (
    <div className="pane">
      <div className="side-header">
        <Group justify="space-between" wrap="nowrap">
          <Text fw={600}>{t("Documents")} <Text span c="dimmed" size="sm">{allDocuments.length}</Text></Text>
          <Tooltip label={t("New Document")}>
            <ActionIcon data-edit variant="light" onClick={openNew} aria-label={t("New Document")}><IconPlus size={16} /></ActionIcon>
          </Tooltip>
        </Group>
        <TextInput mt={8} leftSection={<IconSearch size={14} />} placeholder={t("Filter…")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
      </div>
      <div className="pane-body" tabIndex={-1} onKeyDown={onKeyDown}>
        {documents.map((d) => {
          const n = usage.get(d.guid) ?? 0;
          const idx = allDocuments.findIndex((x) => x.guid === d.guid);
          const isSel = d.guid === current;
          const sub = [d.dtc, d.format, d.sia_phasen ? `SIA ${d.sia_phasen}` : ""].filter(Boolean).join(" · ");
          return (
            <div
              key={d.guid}
              className={`list-row${isSel ? " selected" : ""}`}
              onClick={() => go("documents", d.guid, !!current)}
              onContextMenu={(e) => {
                openMenu(e, [
                  { label: t("New"), icon: <IconPlus size={14} />, onClick: openNew, disabled: ro },
                  { label: t("Move up"), icon: <IconArrowUp size={14} />, onClick: () => move(d.guid, -1), disabled: ro || !!filter.trim() || idx <= 0 },
                  { label: t("Move down"), icon: <IconArrowDown size={14} />, onClick: () => move(d.guid, 1), disabled: ro || !!filter.trim() || idx >= allDocuments.length - 1 },
                  divider,
                  { label: t("Delete"), icon: <IconTrash size={14} />, color: "red", shortcut: "Del", onClick: () => void remove(d), disabled: ro },
                ]);
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text size="sm" truncate>{documentTitle(d)}</Text>
                {sub && <Text size="xs" c="dimmed" truncate className="mono">{sub}</Text>}
              </div>
              <Tooltip label={t("Used in {{n}} use cases / processes", { n })}>
                <Badge size="xs" variant="light" color={n ? "grape" : "gray"}>{n}</Badge>
              </Tooltip>
            </div>
          );
        })}
        {documents.length === 0 && <div className="empty-hint">{t("No Documents")}</div>}
      </div>
    </div>
  );
}

let lastDocTab = "general";

function DocumentDetail({ guid }: { guid: string }) {
  const { t } = useTranslation();
  const doc = useProject((s) => s.doc);
  const narrow = useMediaQuery("(max-width: 48em)");
  const [tab, setTabState] = useState<string | null>(lastDocTab);
  const setTab = (v: string | null) => {
    if (v) lastDocTab = v;
    setTabState(v);
  };

  const documents = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const item = documents.find((x) => x.guid === guid);

  const usedByPurposes = useMemo(
    () => (doc?.extras.loin?.purposes ?? []).filter((uc) => (uc.relations ?? []).some((r) => r.RelatedPurposeUri === guid)),
    [doc?.extras.loin?.purposes, guid],
  );
  const usedByProcesses = useMemo(
    () => (doc?.extras.processes ?? []).filter((pr) => (pr.relations ?? []).some((r) => r.RelatedProcessUri === guid)),
    [doc?.extras.processes, guid],
  );
  const totalUsage = usedByPurposes.length + usedByProcesses.length;

  if (!item) {
    return (
      <Stack align="center" justify="center" h="100%" p="xl">
        <Text c="dimmed">{t("This document does not exist (anymore).")}</Text>
        <Button variant="light" onClick={() => go("documents")}>{t("Back")}</Button>
      </Stack>
    );
  }

  const remove = async () => {
    const ok = await askConfirm(t("Delete"), t("Delete document '{{name}}'?", { name: documentTitle(item) }), t("Delete"), true);
    if (ok && (await attempt(() => op("document.remove", { guid }).then(() => true)))) {
      go("documents", null, true);
    }
  };

  const copyLink = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    notifyOk(t("Link copied"));
  };

  return (
    <div className="detail">
      <div className="detail-header">
        {narrow && <Button variant="subtle" size="compact-sm" leftSection={<IconArrowLeft size={14} />} onClick={() => go("documents")} mb={4}>{t("Documents")}</Button>}
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Group gap={8} wrap="wrap">
              <Title order={3} style={{ wordBreak: "break-word" }}>{documentTitle(item)}</Title>
              {item.dtc && <Badge variant="light" color="grape" className="mono">{item.dtc}</Badge>}
              {item.format && <Badge variant="outline" color="gray">{item.format}</Badge>}
              {item.sia_phasen && <Badge variant="light" color="blue">SIA {item.sia_phasen}</Badge>}
              {item.fachbereiche && <Badge variant="light" color="teal">{item.fachbereiche}</Badge>}
            </Group>
            <Text size="sm" c="dimmed" className="mono">{item.guid}</Text>
            {item.ergaenzung && <Text size="sm" mt={4} lineClamp={2} maw={900}>{item.ergaenzung}</Text>}
          </div>
          <Menu position="bottom-end" shadow="md">
            <Menu.Target><ActionIcon variant="default" size="lg" aria-label={t("More")}><IconDots size={16} /></ActionIcon></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconLink size={14} />} onClick={copyLink}>{t("Copy link")}</Menu.Item>
              <Menu.Divider />
              <Menu.Item data-edit leftSection={<IconTrash size={14} />} color="red" onClick={remove}>{t("Delete")}</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </div>

      <Tabs value={tab} onChange={setTab} className="detail-tabs" keepMounted>
        <Tabs.List px="md">
          <Tabs.Tab value="general">{t("General")}</Tabs.Tab>
          <Tabs.Tab value="usage">{t("Used by")} <Badge size="xs" variant="light" color="gray" ml={4}>{totalUsage}</Badge></Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="general" className="detail-panel">
          <div className="form-page">
            <DocumentForm guid={guid} inline />
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="usage" className="detail-panel">
          <div className="form-page">
            <Stack gap="md">
              <div>
                <Text size="sm" fw={600} mb="xs">{t("Use Cases")} <Text span c="dimmed" fw={400}>({usedByPurposes.length})</Text></Text>
                {usedByPurposes.length === 0 && <Text c="dimmed" size="sm">{t("Not linked to any use case yet.")}</Text>}
                <Stack gap={4}>
                  {usedByPurposes.map((uc) => (
                    <div key={uc.guid} className="list-card" onClick={() => openPurpose(uc.guid)} style={{ cursor: "pointer" }}>
                      <Badge size="xs" variant="light" color="blue" leftSection={<IconTargetArrow size={10} />}>{t("Use Case")}</Badge>
                      <Text size="sm" fw={500} truncate style={{ flex: 1 }}>{uc.name}</Text>
                      <Text size="xs" c="dimmed" className="mono">{uc.guid.slice(0, 8)}</Text>
                    </div>
                  ))}
                </Stack>
              </div>

              <div>
                <Text size="sm" fw={600} mb="xs">{t("Processes")} <Text span c="dimmed" fw={400}>({usedByProcesses.length})</Text></Text>
                {usedByProcesses.length === 0 && <Text c="dimmed" size="sm">{t("Not linked to any process yet.")}</Text>}
                <Stack gap={4}>
                  {usedByProcesses.map((pr) => (
                    <div key={pr.guid} className="list-card" onClick={() => openProcess(pr.guid)} style={{ cursor: "pointer" }}>
                      <Badge size="xs" variant="light" color="teal" leftSection={<IconRoute2 size={10} />}>{t("Process")}</Badge>
                      <Text size="sm" fw={500} truncate style={{ flex: 1 }}>{pr.name}</Text>
                      <Text size="xs" c="dimmed" className="mono">{pr.guid.slice(0, 8)}</Text>
                    </div>
                  ))}
                </Stack>
              </div>
            </Stack>
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
