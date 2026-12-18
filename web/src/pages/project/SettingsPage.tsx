import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Group,
  NumberInput,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconHelp, IconHierarchy2, IconPlus, IconRestore, IconSearch, IconSettings, IconTable, IconTrash } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { forbiddenAi } from "../../ai";
import { effectiveBwd16Categories, effectiveBwd16Subcategories } from "../../bwd16";
import { askConfirm } from "../../components/dialogs";
import { LanguageSelect } from "../../components/LanguageSelect";
import { Toggle } from "../../components/Toggle";
import { useTour } from "../../components/Tour";
import { SaveBar, snap } from "../../forms/SaveBar";
import i18n from "../../i18n";
import { GOP, missingInherited } from "../../model";
import { attempt, notifyOk } from "../../notify";
import { op, renameMe, useProject } from "../../state/project";
import { useReadOnly } from "../../state/readonly";
import { AI_PROVIDERS, useSettings, type AiProvider } from "../../state/settings";
import { useUnsaved } from "../../state/unsaved";
import { EDITOR_TOUR, editorTour } from "../../tours";
import type { Bwd16Category } from "../../types";
import { ThemeSwitch } from "../Landing";

async function offerPrefixRename(before: string, after: string) {
  const { doc, role } = useProject.getState();
  if (before === after || !doc || role !== "edit") return;
  const codes = (doc.dictionary.Classes ?? [])
    .filter((c) => c.ClassType === GOP && c.Code.startsWith(before) && !(before === "" && after && c.Code.startsWith(after)))
    .map((c) => c.Code);
  if (!codes.length) return;
  const t = i18n.t.bind(i18n);
  const example = `${codes[0]} → ${after}${codes[0].slice(before.length)}`;
  const ok = await askConfirm(
    t("Rename existing predefined property sets?"),
    t(
      "{{n}} Groups of Properties in this dictionary use the prefix “{{before}}”. Change their codes to “{{after}}” (e.g. {{example}})? This changes the dictionary for everybody and can be undone with Ctrl+Z.",
      { n: codes.length, before: before || t("(none)"), after: after || t("(none)"), example },
    ),
    t("Rename {{n}}", { n: codes.length }),
  );
  if (!ok) return;
  const n = await attempt(() => op<number>("gop.rename_prefix", { old: before, new: after }));
  if (n !== undefined) notifyOk(t("{{n}} Groups of Properties renamed", { n }));
}

export function SettingsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const initialTab = params.get("tab") || "bwd16";
  const [tab, setTab] = useState<string>(initialTab);

  useEffect(() => {
    const q = params.get("tab");
    if (q && q !== tab) setTab(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const changeTab = (v: string | null) => {
    if (!v) return;
    setTab(v);
    setParams({ tab: v }, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 980 }}>
        <Title order={2} mb={2}>{t("Settings")}</Title>
        <Text c="dimmed" mb="md">{t("Manage application preferences, project settings and lookup tables.")}</Text>

        <Tabs value={tab} onChange={changeTab} keepMounted={false}>
          <Tabs.List mb="md">
            <Tabs.Tab value="bwd16" leftSection={<IconTable size={15} />}>{t("BWD16 table")}</Tabs.Tab>
            <Tabs.Tab value="general" leftSection={<IconSettings size={15} />}>{t("General")}</Tabs.Tab>
            <Tabs.Tab value="project" leftSection={<IconHierarchy2 size={15} />}>{t("Project")}</Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="bwd16">
            <Bwd16SettingsSection />
          </Tabs.Panel>

          <Tabs.Panel value="general">
            <GeneralSettingsSection />
          </Tabs.Panel>

          <Tabs.Panel value="project">
            <ProjectSettingsSection />
          </Tabs.Panel>
        </Tabs>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ BWD16 table

function Bwd16SettingsSection() {
  return (
    <Stack gap="md">
      <Bwd16CategoriesCard />
      <Bwd16SubcategoriesCard />
    </Stack>
  );
}

function Bwd16CategoriesCard() {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const doc = useProject((s) => s.doc);
  const remote = useMemo(() => effectiveBwd16Categories(doc?.extras.bwd16_categories), [doc?.extras.bwd16_categories]);
  const [rows, setRows] = useState<Bwd16Category[]>(() => remote.map((x) => ({ ...x })));
  const [base, setBase] = useState<Bwd16Category[]>(() => remote.map((x) => ({ ...x })));
  const [busy, setBusy] = useState(false);

  const dirty = snap(rows) !== snap(base);
  const dirtyRef = useRef(dirty);
  const releaseUnsaved = useUnsaved(dirty && !ro, "page");
  dirtyRef.current = dirty;

  const remoteKey = snap(remote);
  useEffect(() => {
    if (!dirtyRef.current) {
      const next = remote.map((x) => ({ ...x }));
      setRows(next);
      setBase(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteKey]);

  const errors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const c = r.code.trim().toUpperCase();
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return rows.map((r) => {
      const c = r.code.trim().toUpperCase();
      if (!c) return t("Code must not be empty");
      if (!/^[A-Z]$/.test(c)) return t("Must be a single letter (A–Z)");
      if ((counts.get(c) ?? 0) > 1) return t("Duplicate code");
      return null;
    });
  }, [rows, t]);

  const invalid = errors.some(Boolean);

  const updateRow = (i: number, patch: Partial<Bwd16Category>) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const addRow = () => setRows((prev) => [...prev, { code: "", label: "" }]);
  const removeRow = (i: number) => setRows((prev) => prev.filter((_, idx) => idx !== i));

  const save = async () => {
    if (invalid) return;
    setBusy(true);
    const cleaned = rows.map((r) => ({ code: r.code.trim().toUpperCase(), label: r.label.trim() }));
    const ok = await attempt(() => op("settings.set_bwd16_categories", { categories: cleaned }).then(() => true));
    setBusy(false);
    if (ok) {
      setRows(cleaned);
      setBase(cleaned);
      releaseUnsaved();
      notifyOk(t("Saved"));
    }
  };

  const reset = () => {
    const next = base.map((x) => ({ ...x }));
    setRows(next);
  };

  const resetDefaults = async () => {
    const ok = await askConfirm(
      t("Reset BWD16 table"),
      t("Restore the default BWD16 categories (O, K, B, V)?"),
      t("Reset"),
    );
    if (!ok) return;
    setBusy(true);
    const done = await attempt(() => op("settings.reset_bwd16_categories").then(() => true));
    setBusy(false);
    if (done) {
      releaseUnsaved();
      notifyOk(t("BWD16 defaults restored"));
    }
  };

  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap">
          <div>
            <Title order={4}>{t("BWD16 document categories")}</Title>
            <Text size="sm" c="dimmed">
              {t("Maps the first letter of the DTC (e.g. O, K, B, V) to its category text in the document form and table. Saved with the project.")}
            </Text>
          </div>
          {!ro && (
            <Group gap="xs">
              <Button size="xs" variant="default" leftSection={<IconRestore size={14} />} onClick={() => void resetDefaults()} disabled={busy}>
                {t("BWD16 defaults")}
              </Button>
              <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={addRow}>
                {t("Add entry")}
              </Button>
            </Group>
          )}
        </Group>

        <fieldset disabled={ro} className="ro-fieldset">
          <Table verticalSpacing="xs" horizontalSpacing="xs" withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={140}>{t("BWD16 (1)")}</Table.Th>
                <Table.Th>{t("BWD16 category")}</Table.Th>
                {!ro && <Table.Th w={44} />}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r, i) => (
                <Table.Tr key={i}>
                  <Table.Td style={{ verticalAlign: "top" }}>
                    <TextInput
                      size="xs"
                      classNames={{ input: "mono" }}
                      maxLength={1}
                      placeholder="B"
                      value={r.code}
                      onChange={(e) => updateRow(i, { code: e.currentTarget.value.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 1) })}
                      error={errors[i] || undefined}
                    />
                  </Table.Td>
                  <Table.Td style={{ verticalAlign: "top" }}>
                    <TextInput
                      size="xs"
                      placeholder={t("Category text…")}
                      value={r.label}
                      onChange={(e) => updateRow(i, { label: e.currentTarget.value })}
                    />
                  </Table.Td>
                  {!ro && (
                    <Table.Td style={{ verticalAlign: "top" }}>
                      <Tooltip label={t("Remove")}>
                        <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Remove")} onClick={() => removeRow(i)}>
                          <IconTrash size={14} />
                        </ActionIcon>
                      </Tooltip>
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
              {rows.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={ro ? 2 : 3}>
                    <Text size="sm" c="dimmed" ta="center" py="sm">{t("No entries")}</Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </fieldset>

        {!ro && <SaveBar dirty={dirty} busy={busy} invalid={invalid} onSave={save} onDiscard={reset} />}
      </Stack>
    </Card>
  );
}

function Bwd16SubcategoriesCard() {
  const { t } = useTranslation();
  const ro = useReadOnly();
  const doc = useProject((s) => s.doc);
  const remote = useMemo(
    () => effectiveBwd16Subcategories(doc?.extras.bwd16_subcategories),
    [doc?.extras.bwd16_subcategories],
  );
  const [rows, setRows] = useState<Bwd16Category[]>(() => remote.map((x) => ({ ...x })));
  const [base, setBase] = useState<Bwd16Category[]>(() => remote.map((x) => ({ ...x })));
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const dirty = snap(rows) !== snap(base);
  const dirtyRef = useRef(dirty);
  const releaseUnsaved = useUnsaved(dirty && !ro, "page");
  dirtyRef.current = dirty;

  const remoteKey = snap(remote);
  useEffect(() => {
    if (!dirtyRef.current) {
      const next = remote.map((x) => ({ ...x }));
      setRows(next);
      setBase(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteKey]);

  const errors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const c = r.code.trim().toUpperCase();
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return rows.map((r) => {
      const c = r.code.trim().toUpperCase();
      if (!c) return t("Code must not be empty");
      if (!/^[A-Z][A-Z0-9]{2}$/.test(c)) return t("Must start with a letter and have 3 characters (e.g. V07)");
      if ((counts.get(c) ?? 0) > 1) return t("Duplicate code");
      return null;
    });
  }, [rows, t]);

  const invalid = errors.some(Boolean);

  const visibleIndices = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const out: number[] = [];
    rows.forEach((r, i) => {
      if (!f || !r.code.trim() || r.code.toLowerCase().includes(f) || r.label.toLowerCase().includes(f) || errors[i]) {
        out.push(i);
      }
    });
    return out;
  }, [rows, filter, errors]);

  const updateRow = (i: number, patch: Partial<Bwd16Category>) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const addRow = () => {
    setFilter("");
    setRows((prev) => [...prev, { code: "", label: "" }]);
  };
  const removeRow = (i: number) => setRows((prev) => prev.filter((_, idx) => idx !== i));

  /** Support pasting tab- or semicolon-separated rows (e.g. from Excel: "V07\tPläne Architektur und Konstruktion"). */
  const handleCodePaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text || (!text.includes("\t") && !text.includes("\n") && !text.includes(";"))) return;
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: Bwd16Category[] = [];
    for (const line of lines) {
      const parts = line.includes("\t") ? line.split("\t") : line.split(";");
      const code = (parts[0] ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3);
      const label = parts.slice(1).join(" ").trim();
      if (code) parsed.push({ code, label });
    }
    if (!parsed.length) return;
    e.preventDefault();
    setRows((prev) => {
      const next = prev.map((x) => ({ ...x }));
      if (parsed.length === 1 && !next[i].code.trim() && !next[i].label.trim()) {
        const existingIdx = next.findIndex((x, idx) => idx !== i && x.code.trim().toUpperCase() === parsed[0].code);
        if (existingIdx >= 0) {
          next[existingIdx] = { ...parsed[0] };
          next.splice(i, 1);
        } else {
          next[i] = { ...parsed[0] };
        }
        return next;
      }
      const startEmpty = !next[i].code.trim() && !next[i].label.trim();
      if (startEmpty) next.splice(i, 1);
      for (const item of parsed) {
        const existingIdx = next.findIndex((x) => x.code.trim().toUpperCase() === item.code);
        if (existingIdx >= 0) next[existingIdx] = { ...item };
        else next.push({ ...item });
      }
      return next;
    });
  };

  const save = async () => {
    if (invalid) return;
    setBusy(true);
    const cleaned = rows.map((r) => ({ code: r.code.trim().toUpperCase(), label: r.label.trim() }));
    const ok = await attempt(() => op("settings.set_bwd16_subcategories", { subcategories: cleaned }).then(() => true));
    setBusy(false);
    if (ok) {
      setRows(cleaned);
      setBase(cleaned);
      releaseUnsaved();
      notifyOk(t("Saved"));
    }
  };

  const reset = () => {
    const next = base.map((x) => ({ ...x }));
    setRows(next);
  };

  const resetDefaults = async () => {
    const ok = await askConfirm(
      t("Reset BWD16 classifications"),
      t("Restore the default 3-character BWD16 classifications (e.g. O01, K01, B01, V07)?"),
      t("Reset"),
    );
    if (!ok) return;
    setBusy(true);
    const done = await attempt(() => op("settings.reset_bwd16_subcategories").then(() => true));
    setBusy(false);
    if (done) {
      releaseUnsaved();
      notifyOk(t("BWD16 defaults restored"));
    }
  };

  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap">
          <div>
            <Title order={4}>{t("BWD16 classifications (3-character)")}</Title>
            <Text size="sm" c="dimmed">
              {t("Maps the first 3 characters of the DTC (e.g. V07 → Pläne Architektur und Konstruktion) to its classification text in the document form and table. You can paste tab-separated rows from Excel directly into a code field.")}
            </Text>
          </div>
          {!ro && (
            <Group gap="xs">
              <Button size="xs" variant="default" leftSection={<IconRestore size={14} />} onClick={() => void resetDefaults()} disabled={busy}>
                {t("BWD16 defaults")}
              </Button>
              <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={addRow}>
                {t("Add entry")}
              </Button>
            </Group>
          )}
        </Group>

        <TextInput
          size="xs"
          leftSection={<IconSearch size={14} />}
          placeholder={t("Filter by code or text…")}
          value={filter}
          onChange={(e) => setFilter(e.currentTarget.value)}
          maw={320}
        />

        <fieldset disabled={ro} className="ro-fieldset">
          <div style={{ maxHeight: 460, overflow: "auto" }}>
            <Table stickyHeader verticalSpacing="xs" horizontalSpacing="xs" withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={140}>{t("BWD16 (3)")}</Table.Th>
                  <Table.Th>{t("BWD16 classification")}</Table.Th>
                  {!ro && <Table.Th w={44} />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {visibleIndices.map((i) => {
                  const r = rows[i];
                  return (
                    <Table.Tr key={i}>
                      <Table.Td style={{ verticalAlign: "top" }}>
                        <TextInput
                          size="xs"
                          classNames={{ input: "mono" }}
                          maxLength={3}
                          placeholder="V07"
                          value={r.code}
                          onPaste={(e) => handleCodePaste(i, e)}
                          onChange={(e) =>
                            updateRow(i, {
                              code: e.currentTarget.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3),
                            })
                          }
                          error={errors[i] || undefined}
                        />
                      </Table.Td>
                      <Table.Td style={{ verticalAlign: "top" }}>
                        <TextInput
                          size="xs"
                          placeholder={t("Classification text…")}
                          value={r.label}
                          onChange={(e) => updateRow(i, { label: e.currentTarget.value })}
                        />
                      </Table.Td>
                      {!ro && (
                        <Table.Td style={{ verticalAlign: "top" }}>
                          <Tooltip label={t("Remove")}>
                            <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Remove")} onClick={() => removeRow(i)}>
                              <IconTrash size={14} />
                            </ActionIcon>
                          </Tooltip>
                        </Table.Td>
                      )}
                    </Table.Tr>
                  );
                })}
                {visibleIndices.length === 0 && (
                  <Table.Tr>
                    <Table.Td colSpan={ro ? 2 : 3}>
                      <Text size="sm" c="dimmed" ta="center" py="sm">{t("No entries")}</Text>
                    </Table.Td>
                  </Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </div>
        </fieldset>

        {!ro && <SaveBar dirty={dirty} busy={busy} invalid={invalid} onSave={save} onDiscard={reset} />}
      </Stack>
    </Card>
  );
}

// ------------------------------------------------------------------ General (browser & start-page preferences)

function GeneralSettingsSection() {
  const { t } = useTranslation();
  const s = useSettings();
  const prefixBefore = useRef(s.gopPrefix);
  const checkPrefix = () => {
    const before = prefixBefore.current;
    prefixBefore.current = s.gopPrefix;
    void offerPrefixRename(before, s.gopPrefix);
  };
  const provider = AI_PROVIDERS.find((p) => p.value === s.aiProvider) ?? AI_PROVIDERS[0];
  const blocked = forbiddenAi(s.aiKeys[s.aiProvider] ?? "", s.aiModels[s.aiProvider] ?? "");

  return (
    <Stack gap="md">
      <Card withBorder radius="md" padding="lg">
        <Stack gap="sm">
          <Group justify="space-between" align="center" wrap="wrap">
            <div>
              <Title order={4}>{t("Language and appearance")}</Title>
              <Text size="xs" c="dimmed">{t("Settings are stored in this browser only.")}</Text>
            </div>
            <Button variant="default" size="xs" leftSection={<IconHelp size={14} />} onClick={() => useTour.getState().start(EDITOR_TOUR, editorTour(t))}>
              {t("Getting started")}
            </Button>
          </Group>
          <Group gap="lg" wrap="wrap">
            <div>
              <Text size="sm" fw={500} mb={4}>{t("Language")}</Text>
              <LanguageSelect />
            </div>
            <div>
              <Text size="sm" fw={500} mb={4}>{t("Theme")}</Text>
              <ThemeSwitch />
            </div>
          </Group>
          <TextInput
            label={t("Your name (shown to collaborators)")}
            value={s.userName}
            onChange={(e) => s.set({ userName: e.currentTarget.value })}
            onBlur={() => renameMe(s.userName)}
          />
          <TextInput
            label={t("Separator for pasting allowed values")}
            description={t("Use \\n for line breaks")}
            value={s.pasteSeparator === "\n" ? "\\n" : s.pasteSeparator}
            onChange={(e) => s.set({ pasteSeparator: e.currentTarget.value === "\\n" ? "\n" : e.currentTarget.value })}
          />
          <Switch
            label={t("Allow relations to unknown URIs")}
            checked={s.allowUnknownUri}
            onChange={(e) => s.set({ allowUnknownUri: e.currentTarget.checked })}
          />
        </Stack>
      </Card>

      <Card withBorder radius="md" padding="lg">
        <Stack gap="sm">
          <Title order={4}>{t("Predefined property sets")}</Title>
          <TextInput
            label={t("Code prefix for predefined property sets")}
            description={t("Put in front of the code of new Groups of Properties, e.g. “EPset_” gives “EPset_Geometry”.")}
            placeholder="EPset_"
            value={s.gopPrefix}
            onFocus={() => (prefixBefore.current = s.gopPrefix)}
            onBlur={checkPrefix}
            onChange={(e) => s.set({ gopPrefix: e.currentTarget.value.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 30) })}
            className="mono"
          />
          <Switch
            label={t("Create a predefined property set automatically")}
            description={t("When you add a property set to a class and no Group of Properties has that name, one is created and linked.")}
            checked={s.autoCreateGop}
            onChange={(e) => s.set({ autoCreateGop: e.currentTarget.checked })}
          />
        </Stack>
      </Card>

      <Card withBorder radius="md" padding="lg">
        <Stack gap="sm">
          <Title order={4}>{t("Export")}</Title>
          <Switch
            label={t("Same selection in all exports")}
            description={t("The scope and the use case × milestone combinations chosen in one export (e.g. Excel) are used in all other exports (IDS, ISO, Revit) too.")}
            checked={s.syncExportSelection}
            onChange={(e) => s.set({ syncExportSelection: e.currentTarget.checked })}
          />
        </Stack>
      </Card>

      <Card withBorder radius="md" padding="lg">
        <Stack gap="sm">
          <Title order={4}>{t("AI helper")}</Title>
          <Select
            label={t("AI provider")}
            data={AI_PROVIDERS.map((p) => ({ value: p.value, label: p.label }))}
            value={s.aiProvider}
            onChange={(v) => v && s.set({ aiProvider: v as AiProvider })}
            allowDeselect={false}
          />
          <PasswordInput
            label={t("{{provider}} API key", { provider: provider.label })}
            description={t("Used directly from your browser, never sent to this server.")}
            placeholder={provider.keyHint}
            value={s.aiKeys[s.aiProvider] ?? ""}
            onChange={(e) => s.set({ aiKeys: { ...s.aiKeys, [s.aiProvider]: e.currentTarget.value } })}
            error={blocked ? t(blocked) : undefined}
          />
          <Group grow>
            <TextInput
              label={t("Model")}
              placeholder={provider.defaultModel}
              value={s.aiModels[s.aiProvider] ?? ""}
              onChange={(e) => s.set({ aiModels: { ...s.aiModels, [s.aiProvider]: e.currentTarget.value } })}
            />
            <Select
              label={t("Output language")}
              data={[{ value: "English", label: "English" }, { value: "German", label: "Deutsch" }]}
              value={s.aiLanguage}
              onChange={(v) => v && s.set({ aiLanguage: v as "English" | "German" })}
              allowDeselect={false}
            />
            <NumberInput
              label={t("Sentences")}
              min={1}
              max={10}
              value={s.aiSentences}
              onChange={(v) => s.set({ aiSentences: Number(v) || 2 })}
            />
          </Group>
        </Stack>
      </Card>
    </Stack>
  );
}

// ------------------------------------------------------------------ Project settings

function ProjectSettingsSection() {
  const { t } = useTranslation();
  const doc = useProject((s) => s.doc);
  const idx = useProject((s) => s.idx);
  const readOnly = useReadOnly();
  const strict = !!doc?.extras?.strict_inheritance;

  const toggleStrict = async (enabled: boolean) => {
    if (!doc) return;
    if (enabled) {
      const n = missingInherited(idx, doc);
      if (n > 0) {
        const ok = await askConfirm(
          t("Switch on strict inheritance?"),
          t("{{n}} class properties are missing in child classes and will be added from their parent classes.", { n }),
          t("Switch on"),
        );
        if (!ok) return;
      }
    }
    const added = await attempt(() => op<number>("inheritance.set_strict", { enabled }));
    if (added) notifyOk(t("{{n}} inherited class properties added", { n: added }));
  };

  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        <Title order={4}>{t("Project settings")}</Title>
        <Text size="sm" c="dimmed">{t("These settings are saved with the dictionary and apply to everyone working on it.")}</Text>
        <Toggle
          label={t("Strict inheritance")}
          description={t("Every child class has all class properties of its parent class. In child classes only the values of inherited class properties can be changed (allowed values, unit, required …); they cannot be removed or moved to another property set.")}
          checked={strict}
          disabled={readOnly}
          onChange={(e) => void toggleStrict(e.currentTarget.checked)}
        />
        {strict && (
          <Alert variant="light" icon={<IconHierarchy2 size={16} />}>
            {t("Class properties added to, changed in or removed from a parent class are passed on to all its child classes. Values a child class changed itself are kept.")}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
