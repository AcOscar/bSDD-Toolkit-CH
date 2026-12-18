import { ActionIcon, Badge, Button, Group, Menu, Stack, Tabs, Text, TextInput, ThemeIcon, Title, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconDots,
  IconLink,
  IconPencil,
  IconPlus,
  IconRoute2,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { divider, useContextMenu } from "../../components/ContextMenu";
import { askConfirm, askText } from "../../components/dialogs";
import { ProcessForm, isDemandRelation, isProcessDocumentRelation, type ProcessSection } from "../../forms/ProcessForm";
import { Split } from "../../layout/Split";
import { attempt, notifyOk } from "../../notify";
import { go } from "../../state/nav";
import { op, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { openUi } from "../../state/ui";
import type { ProcessEntry } from "../../types";

export function ProcessesPage() {
  const { guid: rawGuid } = useParams();
  const guid = rawGuid ? decodeURIComponent(rawGuid) : null;
  return (
    <Split storeKey="bsdd-split-processes" side={<ProcessList current={guid} />} showDetail={!!guid}>
      {guid ? <ProcessDetail key={guid} guid={guid} /> : <Empty />}
    </Split>
  );
}

function Empty() {
  const { t } = useTranslation();
  return (
    <Stack align="center" justify="center" h="100%" gap="sm" p="xl">
      <ThemeIcon size={56} radius="xl" variant="light"><IconRoute2 size={30} /></ThemeIcon>
      <Title order={4}>{t("Processes")}</Title>
      <Text c="dimmed" ta="center" maw={420}>{t("Processes describe workflows and can be linked to use cases and other processes. Select a process on the left to edit it.")}</Text>
      <Button data-edit leftSection={<IconPlus size={14} />} onClick={() => openUi({ processEditor: { onCreated: (g) => go("processes", g) } })}>{t("New Process")}</Button>
    </Stack>
  );
}

function ProcessList({ current }: { current: string | null }) {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const doc = useProject((s) => s.doc);
  const openMenu = useContextMenu((s) => s.open);
  const [filter, setFilter] = useState("");
  const allProcesses = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);

  const processes = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return allProcesses;
    return allProcesses.filter((p) =>
      [p.name, p.guid, p.aris_process, p.description, p.short_process]
        .some((v) => (v ?? "").toLowerCase().includes(f)),
    );
  }, [allProcesses, filter]);

  if (!doc) return null;

  const openNew = () => openUi({ processEditor: { onCreated: (g) => go("processes", g) } });

  const rename = async (p: ProcessEntry) => {
    const name = await askText(t("Rename"), t("Name"), p.name);
    if (name && name.trim() !== p.name) {
      await attempt(() => op("process.rename", { guid: p.guid, name }));
    }
  };

  const move = (guid: string, dir: -1 | 1) => {
    const order = allProcesses.map((x) => x.guid);
    const i = order.indexOf(guid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void attempt(() => op("process.reorder", { order }));
  };

  const remove = async (p: ProcessEntry) => {
    const ok = await askConfirm(t("Delete"), t("Delete process '{{name}}'?", { name: p.name }), t("Delete"), true);
    if (ok && (await attempt(() => op("process.remove", { guid: p.guid }).then(() => true))) && current === p.guid) {
      go("processes", null, true);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT" || ro) return;
    if (e.key === "Delete" && current) {
      const target = allProcesses.find((p) => p.guid === current);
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
          <Text fw={600}>{t("Processes")} <Text span c="dimmed" size="sm">{allProcesses.length}</Text></Text>
          <Tooltip label={t("New Process")}>
            <ActionIcon data-edit variant="light" onClick={openNew} aria-label={t("New Process")}><IconPlus size={16} /></ActionIcon>
          </Tooltip>
        </Group>
        <TextInput mt={8} leftSection={<IconSearch size={14} />} placeholder={t("Filter…")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
      </div>
      <div className="pane-body" tabIndex={-1} onKeyDown={onKeyDown}>
        {processes.map((p) => {
          const nRels = (p.relations ?? []).length;
          const idx = allProcesses.findIndex((x) => x.guid === p.guid);
          const isSel = p.guid === current;
          return (
            <div
              key={p.guid}
              className={`list-row${isSel ? " selected" : ""}`}
              onClick={() => go("processes", p.guid, !!current)}
              onContextMenu={(e) => {
                openMenu(e, [
                  { label: t("New"), icon: <IconPlus size={14} />, onClick: openNew, disabled: ro },
                  { label: t("Rename"), icon: <IconPencil size={14} />, onClick: () => void rename(p), disabled: ro },
                  { label: t("Move up"), icon: <IconArrowUp size={14} />, onClick: () => move(p.guid, -1), disabled: ro || !!filter.trim() || idx <= 0 },
                  { label: t("Move down"), icon: <IconArrowDown size={14} />, onClick: () => move(p.guid, 1), disabled: ro || !!filter.trim() || idx >= allProcesses.length - 1 },
                  divider,
                  { label: t("Delete"), icon: <IconTrash size={14} />, color: "red", shortcut: "Del", onClick: () => void remove(p), disabled: ro },
                ]);
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text size="sm" truncate>{p.name}</Text>
                <Text size="xs" c="dimmed" truncate>
                  {p.aris_process
                    ? p.aris_process
                    : p.description
                      ? p.description
                      : t("{{n}} relations", { n: nRels })}
                </Text>
              </div>
              <Tooltip label={t("{{n}} relations", { n: nRels })}>
                <Badge size="xs" variant="light" color={nRels ? "teal" : "gray"}>{nRels}</Badge>
              </Tooltip>
            </div>
          );
        })}
        {processes.length === 0 && <div className="empty-hint">{t("No Processes")}</div>}
      </div>
    </div>
  );
}

let lastProcessTab = "general";

function ProcessDetail({ guid }: { guid: string }) {
  const { t } = useTranslation();
  const doc = useProject((s) => s.doc);
  const narrow = useMediaQuery("(max-width: 48em)");
  const [tab, setTabState] = useState<string | null>(lastProcessTab);
  const setTab = (v: string | null) => {
    if (v) lastProcessTab = v;
    setTabState(v);
  };

  const processes = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const process = processes.find((x) => x.guid === guid);

  if (!process) {
    return (
      <Stack align="center" justify="center" h="100%" p="xl">
        <Text c="dimmed">{t("This process does not exist (anymore).")}</Text>
        <Button variant="light" onClick={() => go("processes")}>{t("Back")}</Button>
      </Stack>
    );
  }

  const remove = async () => {
    const ok = await askConfirm(t("Delete"), t("Delete process '{{name}}'?", { name: process.name }), t("Delete"), true);
    if (ok && (await attempt(() => op("process.remove", { guid }).then(() => true)))) {
      go("processes", null, true);
    }
  };

  const copyLink = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    notifyOk(t("Link copied"));
  };

  const formSections: [ProcessSection, string][] = [
    ["general", t("General")],
    ["demand", t("Information requirements")],
    ["documents", t("Documents")],
    ["relations", t("Relations")],
  ];
  const allDocuments = doc?.extras.documents ?? [];
  const demandCount = (process.relations ?? []).filter((r) => isDemandRelation(r, doc?.dictionary)).length;
  const docCount = (process.relations ?? []).filter((r) => isProcessDocumentRelation(r, allDocuments)).length;

  return (
    <div className="detail">
      <div className="detail-header">
        {narrow && <Button variant="subtle" size="compact-sm" leftSection={<IconArrowLeft size={14} />} onClick={() => go("processes")} mb={4}>{t("Processes")}</Button>}
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Group gap={8}>
              <Title order={3} style={{ wordBreak: "break-word" }}>{process.name}</Title>
              <Badge variant="light">{t("Information requirements")}: {demandCount}</Badge>
              <Badge variant="outline" color="gray">{t("{{n}} relations", { n: (process.relations ?? []).length })}</Badge>
              {process.aris_process && <Badge variant="light" color="teal">{process.aris_process}</Badge>}
            </Group>
            <Text size="sm" c="dimmed" className="mono">{process.guid}</Text>
            {process.description && <Text size="sm" mt={4} lineClamp={2} maw={900}>{process.description}</Text>}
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
          {formSections.map(([k, label]) => (
            <Tabs.Tab key={k} value={k}>
              {label}
              {k === "demand" && <Badge size="xs" variant="light" color="gray" ml={4}>{demandCount}</Badge>}
              {k === "documents" && <Badge size="xs" variant="light" color="gray" ml={4}>{docCount}</Badge>}
              {k === "relations" && <Badge size="xs" variant="light" color="gray" ml={4}>{(process.relations ?? []).length}</Badge>}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        {formSections.map(([k]) => (
          <Tabs.Panel key={k} value={k} className="detail-panel">
            <div className="form-page">
              <ProcessForm guid={guid} section={k} inline />
            </div>
          </Tabs.Panel>
        ))}
      </Tabs>
    </div>
  );
}
