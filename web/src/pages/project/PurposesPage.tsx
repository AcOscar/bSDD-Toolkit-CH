import { ActionIcon, Badge, Button, Group, Menu, Stack, Tabs, Text, TextInput, ThemeIcon, Title, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconDots,
  IconLink,
  IconListCheck,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTargetArrow,
  IconTrash,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { divider, useContextMenu } from "../../components/ContextMenu";
import { askConfirm, askText } from "../../components/dialogs";
import { specKey } from "../../components/LoinMatrix";
import { editClassPopup, useClicks } from "../../components/popupEdit";
import { Toggle } from "../../components/Toggle";
import {
  PurposeForm,
  isPurposeDocumentRelation,
  isPurposeInfoReqRelation,
  isPurposeProcessRelation,
  purposeCode,
  purposeLabel,
  type PurposeSection,
} from "../../forms/PurposeForm";
import { Split } from "../../layout/Split";
import { attempt, notifyOk } from "../../notify";
import { go, openClass } from "../../state/nav";
import { op, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { openUi } from "../../state/ui";
import type { LoinEntry, LoinState } from "../../types";

function activeKeysOf(loin: LoinState | undefined): Set<string> {
  const keys = (loin?.purposes ?? []).flatMap((p) => (loin?.milestones ?? []).map((m) => specKey(p.guid, m.guid)));
  if (loin?.matrix == null) return new Set(keys.filter((k) => (loin?.specs?.[k]?.classes?.length ?? 0) > 0));
  const chosen = new Set(loin.matrix);
  return new Set(keys.filter((k) => chosen.has(k)));
}

function purposeStats(loin: LoinState | undefined, guid: string, active: Set<string>) {
  const milestones = loin?.milestones ?? [];
  const classCodes = new Set<string>();
  let activeMilestones = 0;
  for (const m of milestones) {
    const k = specKey(guid, m.guid);
    if (active.has(k)) activeMilestones++;
    for (const c of loin?.specs?.[k]?.classes ?? []) classCodes.add(c);
  }
  return { activeMilestones, classCount: classCodes.size, classCodes };
}

export function PurposesPage() {
  const { guid: rawGuid } = useParams();
  const guid = rawGuid ? decodeURIComponent(rawGuid) : null;
  return (
    <Split storeKey="bsdd-split-purposes" side={<PurposeList current={guid} />} showDetail={!!guid}>
      {guid ? <PurposeDetail key={guid} guid={guid} /> : <Empty />}
    </Split>
  );
}

function Empty() {
  const { t } = useTranslation();
  return (
    <Stack align="center" justify="center" h="100%" gap="sm" p="xl">
      <ThemeIcon size={56} radius="xl" variant="light"><IconTargetArrow size={30} /></ThemeIcon>
      <Title order={4}>{t("Use Cases")}</Title>
      <Text c="dimmed" ta="center" maw={420}>{t("Use Cases describe why information is exchanged in a project. Select a use case on the left to edit it.")}</Text>
      <Button data-edit leftSection={<IconPlus size={14} />} onClick={() => openUi({ purposeEditor: { onCreated: (g) => go("purposes", g) } })}>{t("New Use Case")}</Button>
    </Stack>
  );
}

function PurposeList({ current }: { current: string | null }) {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const doc = useProject((s) => s.doc);
  const openMenu = useContextMenu((s) => s.open);
  const [filter, setFilter] = useState("");
  const loin = doc?.extras.loin;
  const allPurposes = useMemo(() => loin?.purposes ?? [], [loin?.purposes]);
  const active = useMemo(() => activeKeysOf(loin), [loin]);

  const statsMap = useMemo(() => {
    const m = new Map<string, { activeMilestones: number; classCount: number }>();
    for (const p of allPurposes) {
      const s = purposeStats(loin, p.guid, active);
      m.set(p.guid, { activeMilestones: s.activeMilestones, classCount: s.classCount });
    }
    return m;
  }, [allPurposes, loin, active]);

  const purposes = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return allPurposes;
    return allPurposes.filter((p) =>
      [
        p.code,
        p.name,
        p.guid,
        p.description,
        p.results,
        p.tools_data_models_formats,
        ...(p.roles ?? []).flatMap((r) => [r.role, r.responsibilities]),
      ].some((v) => (v ?? "").toLowerCase().includes(f)),
    );
  }, [allPurposes, filter]);

  if (!doc) return null;

  const openNew = () => openUi({ purposeEditor: { onCreated: (g) => go("purposes", g) } });

  const rename = async (p: LoinEntry) => {
    const name = await askText(t("Rename"), t("Name"), p.name);
    if (name && name.trim() !== p.name) {
      await attempt(() => op("loin.rename", { kind: "purpose", guid: p.guid, name }));
    }
  };

  const move = (guid: string, dir: -1 | 1) => {
    const order = allPurposes.map((x) => x.guid);
    const i = order.indexOf(guid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void attempt(() => op("loin.reorder", { kind: "purpose", order }));
  };

  const remove = async (p: LoinEntry) => {
    if (allPurposes.length <= 1) return;
    const ok = await askConfirm(t("Delete"), t("Delete '{{name}}' and its specifications?", { name: purposeLabel(p) }), t("Delete"), true);
    if (ok && (await attempt(() => op("loin.remove", { kind: "purpose", guid: p.guid }).then(() => true))) && current === p.guid) {
      go("purposes", null, true);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT" || ro) return;
    if (e.key === "Delete" && current) {
      const target = allPurposes.find((p) => p.guid === current);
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
          <Text fw={600}>{t("Use Cases")} <Text span c="dimmed" size="sm">{allPurposes.length}</Text></Text>
          <Tooltip label={t("New Use Case")}>
            <ActionIcon data-edit variant="light" onClick={openNew} aria-label={t("New Use Case")}><IconPlus size={16} /></ActionIcon>
          </Tooltip>
        </Group>
        <TextInput mt={8} leftSection={<IconSearch size={14} />} placeholder={t("Filter…")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
      </div>
      <div className="pane-body" tabIndex={-1} onKeyDown={onKeyDown}>
        {purposes.map((p) => {
          const st = statsMap.get(p.guid) ?? { activeMilestones: 0, classCount: 0 };
          const idx = allPurposes.findIndex((x) => x.guid === p.guid);
          const isSel = p.guid === current;
          return (
            <div
              key={p.guid}
              className={`list-row${isSel ? " selected" : ""}`}
              onClick={() => go("purposes", p.guid, !!current)}
              onContextMenu={(e) => {
                openMenu(e, [
                  { label: t("New"), icon: <IconPlus size={14} />, onClick: openNew, disabled: ro },
                  { label: t("Rename"), icon: <IconPencil size={14} />, onClick: () => void rename(p), disabled: ro },
                  { label: t("Move up"), icon: <IconArrowUp size={14} />, onClick: () => move(p.guid, -1), disabled: ro || !!filter.trim() || idx <= 0 },
                  { label: t("Move down"), icon: <IconArrowDown size={14} />, onClick: () => move(p.guid, 1), disabled: ro || !!filter.trim() || idx >= allPurposes.length - 1 },
                  divider,
                  { label: t("Information need (LOIN)"), icon: <IconListCheck size={14} />, onClick: () => go("loin") },
                  divider,
                  { label: t("Delete"), icon: <IconTrash size={14} />, color: "red", shortcut: "Del", onClick: () => void remove(p), disabled: ro || allPurposes.length <= 1 },
                ]);
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text size="sm" truncate>{purposeCode(p)}</Text>
                <Text size="xs" c="dimmed" truncate>
                  {p.name && p.name !== purposeCode(p)
                    ? p.name
                    : t("{{n}} milestones", { n: st.activeMilestones })}
                </Text>
              </div>
              <Tooltip label={t("Used in {{n}} classes", { n: st.classCount })}>
                <Badge size="xs" variant="light" color={st.classCount ? "blue" : "gray"}>{st.classCount}</Badge>
              </Tooltip>
            </div>
          );
        })}
        {purposes.length === 0 && <div className="empty-hint">{t("No Use Cases")}</div>}
      </div>
    </div>
  );
}

let lastPurposeTab = "general";

function PurposeDetail({ guid }: { guid: string }) {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const clicks = useClicks();
  const doc = useProject((s) => s.doc);
  const idx = useProject((s) => s.idx);
  const narrow = useMediaQuery("(max-width: 48em)");
  const [tab, setTabState] = useState<string | null>(lastPurposeTab);
  const setTab = (v: string | null) => {
    if (v) lastPurposeTab = v;
    setTabState(v);
  };

  const loin = doc?.extras.loin;
  const purposes = useMemo(() => loin?.purposes ?? [], [loin?.purposes]);
  const milestones = useMemo(() => loin?.milestones ?? [], [loin?.milestones]);
  const purpose = purposes.find((x) => x.guid === guid);
  const active = useMemo(() => activeKeysOf(loin), [loin]);
  const stats = useMemo(() => purposeStats(loin, guid, active), [loin, guid, active]);

  const usedClasses = useMemo(() => {
    if (!doc) return [];
    const byClass = new Map<string, string[]>();
    for (const m of milestones) {
      const k = specKey(guid, m.guid);
      for (const code of loin?.specs?.[k]?.classes ?? []) {
        const list = byClass.get(code) ?? [];
        list.push(m.name);
        byClass.set(code, list);
      }
    }
    return [...byClass.entries()]
      .map(([code, ms]) => ({ code, cls: idx.classes.get(code), milestones: ms }))
      .sort((a, b) => (a.cls?.Name ?? a.code).localeCompare(b.cls?.Name ?? b.code, undefined, { numeric: true }));
  }, [doc, milestones, loin?.specs, guid, idx.classes]);

  if (!purpose) {
    return (
      <Stack align="center" justify="center" h="100%" p="xl">
        <Text c="dimmed">{t("This use case does not exist (anymore).")}</Text>
        <Button variant="light" onClick={() => go("purposes")}>{t("Back")}</Button>
      </Stack>
    );
  }

  const remove = async () => {
    if (purposes.length <= 1) return;
    const ok = await askConfirm(t("Delete"), t("Delete '{{name}}' and its specifications?", { name: purposeLabel(purpose) }), t("Delete"), true);
    if (ok && (await attempt(() => op("loin.remove", { kind: "purpose", guid }).then(() => true)))) {
      go("purposes", null, true);
    }
  };

  const copyLink = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    notifyOk(t("Link copied"));
  };

  const formSections: [PurposeSection, string][] = [
    ["general", t("General")],
    ["roles", t("Roles / Responsibilities")],
    ["info_req", t("Information requirements")],
    ["processes", t("Processes")],
    ["documents", t("Documents")],
    ["relations", t("Relations")],
  ];
  const allProcesses = doc?.extras.processes ?? [];
  const allDocuments = doc?.extras.documents ?? [];
  const roleCount = (purpose.roles ?? []).length;
  const infoReqCount = (purpose.relations ?? []).filter((r) => isPurposeInfoReqRelation(r, doc?.dictionary)).length;
  const procCount = (purpose.relations ?? []).filter((r) => isPurposeProcessRelation(r, allProcesses, purposes)).length;
  const docCount = (purpose.relations ?? []).filter((r) => isPurposeDocumentRelation(r, allDocuments)).length;

  return (
    <div className="detail">
      <div className="detail-header">
        {narrow && <Button variant="subtle" size="compact-sm" leftSection={<IconArrowLeft size={14} />} onClick={() => go("purposes")} mb={4}>{t("Use Cases")}</Button>}
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Group gap={8}>
              <Title order={3} style={{ wordBreak: "break-word" }}>{purposeCode(purpose)}</Title>
              <Badge variant="light">{t("{{n}} milestones", { n: stats.activeMilestones })}</Badge>
              <Badge variant="outline" color="gray">{t("{{n}} classes", { n: stats.classCount })}</Badge>
            </Group>
            {purpose.name && purpose.name !== purposeCode(purpose) && <Text size="sm" fw={500} mt={2}>{purpose.name}</Text>}
            <Text size="xs" c="dimmed" className="mono">{purpose.guid}</Text>
            {purpose.description && <Text size="sm" c="dimmed" mt={4} lineClamp={2} maw={900}>{purpose.description}</Text>}
          </div>
          <Menu position="bottom-end" shadow="md">
            <Menu.Target><ActionIcon variant="default" size="lg" aria-label={t("More")}><IconDots size={16} /></ActionIcon></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconLink size={14} />} onClick={copyLink}>{t("Copy link")}</Menu.Item>
              <Menu.Item leftSection={<IconListCheck size={14} />} onClick={() => go("loin")}>{t("Information need (LOIN)")}</Menu.Item>
              <Menu.Divider />
              <Menu.Item data-edit leftSection={<IconTrash size={14} />} color="red" disabled={purposes.length <= 1} onClick={remove}>{t("Delete")}</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </div>

      <Tabs value={tab} onChange={setTab} className="detail-tabs" keepMounted>
        <Tabs.List px="md">
          {formSections.map(([k, label]) => (
            <Tabs.Tab key={k} value={k}>
              {label}
              {k === "roles" && <Badge size="xs" variant="light" color="gray" ml={4}>{roleCount}</Badge>}
              {k === "info_req" && <Badge size="xs" variant="light" color="gray" ml={4}>{infoReqCount}</Badge>}
              {k === "processes" && <Badge size="xs" variant="light" color="gray" ml={4}>{procCount}</Badge>}
              {k === "documents" && <Badge size="xs" variant="light" color="gray" ml={4}>{docCount}</Badge>}
              {k === "relations" && <Badge size="xs" variant="light" color="gray" ml={4}>{(purpose.relations ?? []).length}</Badge>}
            </Tabs.Tab>
          ))}
          <Tabs.Tab value="milestones">{t("Milestones")} <Badge size="xs" variant="light" color="gray" ml={4}>{stats.activeMilestones}</Badge></Tabs.Tab>
          <Tabs.Tab value="classes">{t("Classes")} <Badge size="xs" variant="light" color="gray" ml={4}>{usedClasses.length}</Badge></Tabs.Tab>
        </Tabs.List>

        {formSections.map(([k]) => (
          <Tabs.Panel key={k} value={k} className="detail-panel">
            <div className="form-page">
              <PurposeForm guid={guid} section={k} inline />
            </div>
          </Tabs.Panel>
        ))}

        <Tabs.Panel value="milestones" className="detail-panel">
          <div className="form-page">
            <Group justify="space-between" mb="xs">
              <Text size="sm" c="dimmed">{t("Milestones where this use case is required")}</Text>
              <Button size="xs" variant="light" leftSection={<IconListCheck size={14} />} onClick={() => go("loin")}>
                {t("Information need (LOIN)")}
              </Button>
            </Group>
            {milestones.length === 0 && <Text c="dimmed" size="sm">{t("No milestones defined yet.")}</Text>}
            <Stack gap={4}>
              {milestones.map((m) => {
                const k = specKey(guid, m.guid);
                const isOn = active.has(k);
                const nClasses = loin?.specs?.[k]?.classes?.length ?? 0;
                return (
                  <div key={m.guid} className={`list-card${isOn ? " selected" : ""}`}>
                    <Toggle
                      size="xs"
                      checked={isOn}
                      disabled={ro}
                      onChange={(e) => void attempt(() => op("loin.set_matrix", { keys: [k], active: e.currentTarget.checked }))}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm" fw={500} truncate>{m.name}</Text>
                      {m.date && <Text size="xs" c="dimmed" className="mono">{m.date.slice(0, 10)}</Text>}
                    </div>
                    <Badge size="xs" variant={nClasses ? "light" : "outline"} color={nClasses ? "blue" : "gray"}>
                      {t("{{n}} classes", { n: nClasses })}
                    </Badge>
                  </div>
                );
              })}
            </Stack>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="classes" className="detail-panel">
          <div className="form-page">
            <Group justify="space-between" mb="xs">
              <Text size="sm" c="dimmed">{t("Classes assigned to this use case")}</Text>
              <Button size="xs" variant="light" leftSection={<IconListCheck size={14} />} onClick={() => go("loin")}>
                {t("Information need (LOIN)")}
              </Button>
            </Group>
            {usedClasses.length === 0 && <Text c="dimmed" size="sm">{t("No classes are assigned to this use case yet.")}</Text>}
            <Stack gap={4}>
              {usedClasses.map(({ code, cls, milestones: ms }) => (
                <div
                  key={code}
                  className="list-card"
                  {...clicks(() => openClass(code), () => editClassPopup(code))}
                >
                  <Text size="sm" fw={500} truncate style={{ flex: 1 }}>{cls?.Name || code}</Text>
                  <Group gap={4} wrap="nowrap">
                    {ms.slice(0, 3).map((mName) => (
                      <Badge key={mName} size="xs" variant="light" color="gray">{mName}</Badge>
                    ))}
                    {ms.length > 3 && <Badge size="xs" variant="light" color="gray">+{ms.length - 3}</Badge>}
                  </Group>
                  <Text size="xs" c="dimmed" className="mono">{code}</Text>
                </div>
              ))}
            </Stack>
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
