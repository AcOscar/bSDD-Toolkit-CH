/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  Divider,
  Grid,
  Group,
  Modal,
  Paper,
  Radio,
  ScrollArea,
  Select,
  Stack,
  TagsInput,
  Text,
  TextInput,
} from "@mantine/core";
import { Toggle } from "./Toggle";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DayField } from "./fields";
import { api, downloadFile } from "../api";
import { purposeLabel } from "../forms/PurposeForm";
import { notifyError, notifyOk } from "../notify";
import { useProject } from "../state/project";
import { storageGet, storageSet, useSettings } from "../state/settings";
import { useUi, type ExportKind } from "../state/ui";
import { activeKeys } from "./LoinEditor";
import { LoinMatrix } from "./LoinMatrix";

const TITLES: Record<ExportKind, string> = {
  excel: "Export Excel",
  "use-cases": "Export Use Cases",
  processes: "Export Processes",
  ids: "Export IDS",
  iso23386: "Export ISO 23386",
  iso7817: "Export ISO 7817-3 (LOIN)",
  "revit-psets": "Export Revit property sets",
  "revit-shared": "Export Revit shared parameters",
};

const IFC_TYPES = ["IFCLABEL", "IFCTEXT", "IFCBOOLEAN", "IFCINTEGER", "IFCREAL", "IFCDATETIME", "IFCDATE", "IFCIDENTIFIER"];

interface Candidate {
  pset: string;
  count: number;
  properties: string[];
}

export function ExportDialog() {
  const { t } = useTranslation();
  const kind = useUi((s) => s.exportKind);
  const close = () => useUi.getState().set({ exportKind: null });
  const projectId = useProject((s) => s.projectId);
  const doc = useProject((s) => s.doc);
  const loin = doc?.extras.loin;
  const purposes = useMemo(() => loin?.purposes ?? [], [loin?.purposes]);
  const processes = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const documents = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const language = doc?.dictionary.LanguageIsoCode;
  const storeKey = `bsdd-export-${projectId}-${kind}`;
  // selection shared by all dictionary exporters (when "Same selection in all exports" is on)
  const sharedKey = `bsdd-export-${projectId}-selection`;
  const sync = useSettings((s) => s.syncExportSelection);
  const loaded = useRef<string | null>(null);
  const [scope, setScope] = useState<"all" | "loin">("all");
  const [specs, setSpecs] = useState<string[]>([]);
  const [entityScope, setEntityScope] = useState<"all" | "selected">("all");
  const [selectedGuids, setSelectedGuids] = useState<string[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);

  const isEntityExport = kind === "use-cases" || kind === "processes";
  const entityItems = useMemo(
    () =>
      kind === "use-cases"
        ? purposes.map((u) => ({ guid: u.guid, name: purposeLabel(u), sub: u.description || "" }))
        : kind === "processes"
          ? processes.map((p) => ({ guid: p.guid, name: p.name, sub: p.aris_process || p.description || "" }))
          : [],
    [kind, purposes, processes],
  );

  // default selection: the combinations ticked in the purpose × milestone matrix
  const filled = useMemo(() => activeKeys(loin), [loin]);

  useEffect(() => {
    if (!kind) return;
    const saved = storageGet<Record<string, any>>(storeKey, {});
    if (kind === "use-cases" || kind === "processes") {
      const validGuids = (kind === "use-cases" ? purposes : processes).map((x) => x.guid);
      const savedGuids = Array.isArray(saved.guids) ? saved.guids.filter((g: string) => validGuids.includes(g)) : validGuids;
      setEntityScope(saved.entityScope === "selected" ? "selected" : "all");
      setSelectedGuids(savedGuids);
      setSettings(saved.settings ?? {});
      loaded.current = null;
      return;
    }
    const selection = (sync && storageGet<Record<string, any> | null>(sharedKey, null)) || saved;
    const initialScope = kind === "iso7817" ? "loin" : selection.scope ?? (filled.length ? "loin" : "all");
    const initialSpecs = selection.specs?.filter((k: string) => filled.includes(k)) ?? filled;
    setScope(initialScope);
    setSpecs(initialSpecs);
    setSettings(saved.settings ?? {});
    loaded.current = JSON.stringify([initialScope, initialSpecs]);
    if (kind === "ids") {
      api(`/api/projects/${projectId}/ids/candidates`, { method: "POST", json: {} })
        .then((r) => {
          setCandidates(r.candidates);
          setSettings((s) => ({
            settings: { ...r.default_settings, ...(s.settings ?? {}) },
            metadata: { ...r.default_metadata, ...(s.metadata ?? {}) },
          }));
        })
        .catch(notifyError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  // remember the selection right away (not only on export), shared with the other dictionary exporters
  useEffect(() => {
    if (isEntityExport) return;
    const current = JSON.stringify([scope, specs]);
    if (!kind || loaded.current === null || current === loaded.current) return; // nothing changed by the user
    loaded.current = current;
    storageSet(storeKey, { ...storageGet<Record<string, any>>(storeKey, {}), ...(kind === "iso7817" ? {} : { scope }), specs });
    if (sync) storageSet(sharedKey, { ...storageGet<Record<string, any>>(sharedKey, {}), ...(kind === "iso7817" ? {} : { scope }), specs });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, specs, isEntityExport]);

  if (!kind || !projectId) return null;

  const resolvedLang = settings.lang ?? (language?.startsWith("de") ? "de" : "en");
  const entityFormat: "xlsx" | "json" = settings.format === "json" ? "json" : "xlsx";

  const run = async () => {
    setBusy(true);
    try {
      let body: Record<string, any>;
      if (isEntityExport) {
        const validGuids = entityItems.map((x) => x.guid);
        const guids = entityScope === "all" ? null : selectedGuids.filter((g) => validGuids.includes(g));
        const nextSettings = { ...settings, format: entityFormat, guids };
        storageSet(storeKey, { entityScope, guids: selectedGuids, settings: { ...settings, format: entityFormat } });
        body = { specs: null, settings: nextSettings, lang: resolvedLang };
      } else {
        body = { specs: scope === "all" ? null : specs.filter((k) => filled.includes(k)), settings, lang: resolvedLang };
        storageSet(storeKey, { scope, specs, settings });
        if (sync) storageSet(sharedKey, { ...storageGet<Record<string, any>>(sharedKey, {}), ...(kind === "iso7817" ? {} : { scope }), specs });
      }
      const n = await downloadFile(`/api/projects/${projectId}/export/${kind}`, body);
      notifyOk(t("Export done ({{n}} items)", { n: n ?? 0 }));
      close();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  const ids = settings.settings ?? {};
  const meta = settings.metadata ?? {};
  const setIds = (patch: Record<string, any>) => setSettings((s) => ({ ...s, settings: { ...(s.settings ?? {}), ...patch } }));
  const setMeta = (patch: Record<string, any>) => setSettings((s) => ({ ...s, metadata: { ...(s.metadata ?? {}), ...patch } }));
  const mainPset = candidates.find((c) => c.pset === ids.main_pset);

  const toggleEntityGuid = (g: string, checked: boolean) =>
    setSelectedGuids((cur) => (checked ? [...new Set([...cur, g])] : cur.filter((x) => x !== g)));

  const exportDisabled = isEntityExport
    ? entityItems.length === 0 || (entityScope === "selected" && selectedGuids.length === 0)
    : (scope === "loin" || kind === "iso7817") && specs.length === 0;

  return (
    // the dialog grows with the matrix (up to the window width) instead of having a fixed width
    <Modal opened onClose={close} title={t(TITLES[kind])} size="auto" styles={{ content: { minWidth: `min(${kind === "ids" ? 880 : 520}px, 95vw)`, maxWidth: "95vw" } }}>
      <Stack className="export-fit">
        {!isEntityExport && kind !== "iso7817" && (
          <Radio.Group value={scope} onChange={(v) => setScope(v as "all" | "loin")} label={t("Scope")}>
            <Group mt={4}>
              <Radio value="all" label={t("Whole dictionary")} />
              <Radio value="loin" label={t("Level of Information Need selection")} />
            </Group>
          </Radio.Group>
        )}
        {!isEntityExport && (scope === "loin" || kind === "iso7817") && (
          <>
            {filled.length === 0 && <Alert color="yellow">{t("No combination is ticked in the use case × milestone matrix yet. Open Information need (LOIN) to set it up.")}</Alert>}
            {loin && (loin.purposes ?? []).length > 0 && (loin.milestones ?? []).length > 0 && (
              <>
                <Text size="sm" c="dimmed">{t("Choose the combinations to export. Hold the left mouse button and drag over cells to set them all to the same value.")}</Text>
                <LoinMatrix
                  loin={loin}
                  isOn={(k) => specs.includes(k)}
                  onChange={(keys, value) => setSpecs((cur) => (value ? [...new Set([...cur, ...keys])] : cur.filter((k) => !keys.includes(k))))}
                  unavailable={(k) => (filled.includes(k) ? undefined : t("Not ticked in the use case × milestone matrix"))}
                  extra={(k) => {
                    const n = loin.specs?.[k]?.classes?.length ?? 0;
                    return <Badge size="sm" variant={n ? "light" : "outline"} color={n ? "blue" : "gray"}>{n ? t("{{n}} classes", { n }) : t("empty")}</Badge>;
                  }}
                />
                <Text size="xs" c="dimmed">{t("{{n}} of {{total}} combinations selected", { n: specs.filter((k) => filled.includes(k)).length, total: filled.length })}</Text>
              </>
            )}
          </>
        )}

        {isEntityExport && (
          <>
            {entityItems.length === 0 ? (
              <Alert color="yellow">
                {kind === "use-cases" ? t("No use cases exist in this project yet.") : t("No processes exist in this project yet.")}
              </Alert>
            ) : (
              <>
                <Group gap="md" wrap="wrap">
                  <Select
                    label={t("File format")}
                    data={[
                      { value: "xlsx", label: "Excel (.xlsx)" },
                      { value: "json", label: "JSON (.json)" },
                    ]}
                    value={entityFormat}
                    onChange={(v) => v && setSettings({ ...settings, format: v })}
                    allowDeselect={false}
                    w={200}
                  />
                  {entityFormat === "xlsx" && (
                    <Select
                      label={t("Language of the headers")}
                      data={[{ value: "en", label: "English" }, { value: "de", label: "Deutsch" }]}
                      value={resolvedLang}
                      onChange={(v) => setSettings({ ...settings, lang: v })}
                      allowDeselect={false}
                      w={200}
                    />
                  )}
                </Group>

                <Radio.Group value={entityScope} onChange={(v) => setEntityScope(v as "all" | "selected")} label={t("Scope")}>
                  <Group mt={4}>
                    <Radio
                      value="all"
                      label={
                        kind === "use-cases"
                          ? t("All use cases ({{n}})", { n: entityItems.length })
                          : t("All processes ({{n}})", { n: entityItems.length })
                      }
                    />
                    <Radio value="selected" label={t("Selected only")} />
                  </Group>
                </Radio.Group>

                {entityScope === "selected" && (
                  <Stack gap={6}>
                    <Group justify="space-between">
                      <Text size="xs" c="dimmed">
                        {t("{{n}} of {{total}} selected", { n: selectedGuids.length, total: entityItems.length })}
                      </Text>
                      <Group gap="xs">
                        <Anchor size="xs" onClick={() => setSelectedGuids(entityItems.map((x) => x.guid))}>{t("Select all")}</Anchor>
                        <Anchor size="xs" onClick={() => setSelectedGuids([])}>{t("Select none")}</Anchor>
                      </Group>
                    </Group>
                    <Paper withBorder p="xs" radius="sm">
                      <ScrollArea.Autosize mah={240}>
                        <Stack gap={6}>
                          {entityItems.map((it) => (
                            <Checkbox
                              key={it.guid}
                              checked={selectedGuids.includes(it.guid)}
                              onChange={(e) => toggleEntityGuid(it.guid, e.currentTarget.checked)}
                              label={
                                <div>
                                  <Text size="sm" fw={500}>{it.name}</Text>
                                  {it.sub && <Text size="xs" c="dimmed" truncate>{it.sub}</Text>}
                                </div>
                              }
                            />
                          ))}
                        </Stack>
                      </ScrollArea.Autosize>
                    </Paper>
                  </Stack>
                )}

                <Text size="xs" c="dimmed">
                  {kind === "use-cases"
                    ? t("Includes all use case fields, information requirements (incl. Pflicht & Datenquelle), linked processes, linked documents, relations and LOIN references.")
                    : t("Includes all process fields (incl. ARIS process), information requirements (incl. Pflicht & Datenquelle), linked use cases, linked documents and relations.")}
                </Text>
              </>
            )}
          </>
        )}

        {kind === "excel" && (
          <>
            <Select label={t("Language of the headers")} data={[{ value: "en", label: "English" }, { value: "de", label: "Deutsch" }]} value={resolvedLang} onChange={(v) => setSettings({ ...settings, lang: v })} allowDeselect={false} w={200} />
            <Divider label={t("Additional sheets")} />
            <Toggle
              label={t("Include use cases ({{n}})", { n: purposes.length })}
              checked={!!settings.include_use_cases}
              onChange={(e) => setSettings({ ...settings, include_use_cases: e.currentTarget.checked })}
            />
            <Toggle
              label={t("Include processes ({{n}})", { n: processes.length })}
              checked={!!settings.include_processes}
              onChange={(e) => setSettings({ ...settings, include_processes: e.currentTarget.checked })}
            />
            <Toggle
              label={t("Include documents ({{n}})", { n: documents.length })}
              checked={!!settings.include_documents}
              onChange={(e) => setSettings({ ...settings, include_documents: e.currentTarget.checked })}
            />
          </>
        )}
        {kind === "revit-psets" && (
          <Select label={t("Datatype for strings")} data={["Text", "Label"]} value={settings.text_or_label ?? "Text"} onChange={(v) => setSettings({ ...settings, text_or_label: v })} allowDeselect={false} w={200} />
        )}
        {kind === "revit-shared" && (
          <TextInput label={t("Parameter group name")} value={settings.group_name ?? ""} placeholder={t("Dictionary code")} onChange={(e) => setSettings({ ...settings, group_name: e.currentTarget.value })} w={260} />
        )}
        {kind === "ids" && (
          <>
            <Divider label={t("Applicability")} />
            <Toggle label={t("Identify classes by bSDD classification reference")} checked={!!ids.classification} onChange={(e) => setIds({ classification: e.currentTarget.checked })} />
            {!ids.classification && (
              <Grid>
                <Grid.Col span={5}><Select label={t("Identifying property set")} data={candidates.map((c) => c.pset).filter(Boolean)} value={ids.main_pset || null} onChange={(v) => setIds({ main_pset: v ?? "", main_property: "" })} searchable /></Grid.Col>
                <Grid.Col span={5}><Select label={t("Identifying property")} data={mainPset?.properties ?? []} value={ids.main_property || null} onChange={(v) => setIds({ main_property: v ?? "" })} searchable /></Grid.Col>
                <Grid.Col span={2}><Select label={t("Datatype")} data={IFC_TYPES} value={ids.datatype ?? "IFCLABEL"} onChange={(v) => setIds({ datatype: v })} /></Grid.Col>
              </Grid>
            )}
            <Toggle label={t("Also allow the IFC type objects (e.g. IfcWallType)")} checked={!!ids.type_objects} onChange={(e) => setIds({ type_objects: e.currentTarget.checked })} />
            <Divider label={t("Datatype mapping")} />
            <Grid>
              {["string", "boolean", "integer", "real", "character", "time"].map((k) => (
                <Grid.Col span={2} key={k}>
                  <Select label={k} data={IFC_TYPES} value={ids.datatype_mapping?.[k] ?? null} onChange={(v) => setIds({ datatype_mapping: { ...(ids.datatype_mapping ?? {}), [k]: v } })} />
                </Grid.Col>
              ))}
            </Grid>
            <Divider label={t("Metadata")} />
            <Grid>
              {[["title", "Title"], ["description", "Description"], ["author", "Author (e-mail)"], ["copyright", "Copyright"], ["version", "Version"], ["purpose", "Use Case"], ["milestone", "Milestone"]].map(([k, label]) => (
                <Grid.Col span={k === "description" ? 12 : 6} key={k}>
                  <TextInput label={t(label)} value={meta[k] ?? ""} onChange={(e) => setMeta({ [k]: e.currentTarget.value })} />
                </Grid.Col>
              ))}
              <Grid.Col span={6}><DayField label={t("Date")} value={meta.date ?? ""} onChange={(v) => setMeta({ date: v ?? "" })} /></Grid.Col>
              <Grid.Col span={6}><TagsInput label={t("IFC versions")} data={["IFC2X3", "IFC4", "IFC4X3_ADD2"]} value={meta.ifc_versions ?? ["IFC4X3_ADD2"]} onChange={(v) => setMeta({ ifc_versions: v })} /></Grid.Col>
            </Grid>
          </>
        )}
        {kind === "iso7817" && <Text size="xs" c="dimmed">{t("Exports the selected use case × milestone specifications as ISO 7817-3 XML.")}</Text>}
        <Group justify="flex-end">
          <Button variant="default" onClick={close}>{t("Cancel")}</Button>
          <Button onClick={run} loading={busy} disabled={exportDisabled}>{t("Export")}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
