import { Anchor, Badge, Button, Grid, Group, Input, Paper, Tabs, Text, TextInput, Textarea } from "@mantine/core";
import { IconFileText, IconRoute2 } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RelationsEditor } from "../components/fields";
import { attempt } from "../notify";
import { openDocument, openProcess } from "../state/nav";
import { op, useProject } from "../state/project";
import { useReadOnly } from "../state/readonly";
import { useUnsaved } from "../state/unsaved";
import type { DocumentEntry, LoinEntry, ProcessEntry, PurposeRelation } from "../types";
import { documentFullLabel } from "./DocumentForm";
import { SaveBar, mergeRemote, same, snap } from "./SaveBar";

export const PURPOSE_FIELDS = [
  "name",
  "description",
  "process_owner",
  "data_owner",
  "trigger",
  "target_benefit",
  "short_process",
  "waveware_modules",
  "operational_data_maintenance",
  "interfaces",
  "normative_basis",
] as const;

export type PurposeFormState = Record<(typeof PURPOSE_FIELDS)[number], string>;
export type PurposeSection = "general" | "processes" | "documents" | "relations";

/** True if a use case relation points to a Process (shown on the "Processes" tab). */
export function isPurposeProcessRelation(r: PurposeRelation, processes: ProcessEntry[]): boolean {
  if (r.RelatedTargetKind === "process") return true;
  if (r.RelatedTargetKind === "purpose" || r.RelatedTargetKind === "document") return false;
  return processes.some((p) => p.guid === r.RelatedPurposeUri);
}

/** True if a use case relation points to a Document (shown on the "Documents" tab). */
export function isPurposeDocumentRelation(r: PurposeRelation, documents: DocumentEntry[]): boolean {
  if (r.RelatedTargetKind === "document") return true;
  if (r.RelatedTargetKind === "purpose" || r.RelatedTargetKind === "process") return false;
  return documents.some((d) => d.guid === r.RelatedPurposeUri);
}

export interface PurposeFormProps {
  guid?: string;
  section?: PurposeSection;
  inline?: boolean;
  onDone?: (guid: string, created: boolean) => void;
  onCancel?: () => void;
}

function initial(p: LoinEntry | undefined): { form: PurposeFormState; relations: PurposeRelation[] } {
  const form = {} as PurposeFormState;
  for (const k of PURPOSE_FIELDS) form[k] = (p?.[k] as string | null | undefined) ?? "";
  return { form, relations: p?.relations ?? [] };
}

export function PurposeForm({ guid, section, inline, onDone, onCancel }: PurposeFormProps) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const doc = useProject((s) => s.doc);
  const existing = guid ? (doc?.extras.loin?.purposes ?? []).find((x) => x.guid === guid) : undefined;
  const [form, setForm] = useState<PurposeFormState>(() => initial(existing).form);
  const [relations, setRelations] = useState<PurposeRelation[]>(() => initial(existing).relations);
  const [base, setBase] = useState(() => initial(existing));
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const dirty = snap(form, relations) !== snap(base.form, base.relations);
  const dirtyRef = useRef(dirty);
  const releaseUnsaved = useUnsaved(dirty && !readOnly, inline ? "page" : "popup");
  dirtyRef.current = dirty;

  const reset = () => {
    const i = initial(existing);
    setForm(i.form);
    setRelations(i.relations);
    setBase(i);
    setTouched(false);
  };

  const lastGuid = useRef(guid);
  const remoteKey = snap(existing);
  useEffect(() => {
    if (lastGuid.current !== guid || !dirtyRef.current) {
      reset();
    } else if (existing) {
      const next = initial(existing);
      setForm((f) => mergeRemote(f, base.form, next.form) as PurposeFormState);
      setRelations((r) => (same(r, base.relations) ? next.relations : r));
      setBase(next);
    }
    lastGuid.current = guid;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guid, remoteKey]);

  const allProcesses = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const allDocuments = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const processRelations = useMemo(
    () => relations.filter((r) => isPurposeProcessRelation(r, allProcesses)),
    [relations, allProcesses],
  );
  const nonProcessRelations = useMemo(
    () => relations.filter((r) => !isPurposeProcessRelation(r, allProcesses)),
    [relations, allProcesses],
  );
  const documentRelations = useMemo(
    () => relations.filter((r) => isPurposeDocumentRelation(r, allDocuments)),
    [relations, allDocuments],
  );
  const nonDocumentRelations = useMemo(
    () => relations.filter((r) => !isPurposeDocumentRelation(r, allDocuments)),
    [relations, allDocuments],
  );
  const linkedProcesses = useMemo(() => {
    const ids = new Set<string>();
    for (const r of processRelations) ids.add(r.RelatedPurposeUri);
    if (guid) {
      for (const pr of allProcesses) {
        if ((pr.relations ?? []).some((r) => r.RelatedProcessUri === guid)) ids.add(pr.guid);
      }
    }
    return allProcesses.filter((pr) => ids.has(pr.guid));
  }, [processRelations, allProcesses, guid]);
  const linkedDocuments = useMemo(() => {
    const ids = new Set(documentRelations.map((r) => r.RelatedPurposeUri));
    return allDocuments.filter((d) => ids.has(d.guid));
  }, [documentRelations, allDocuments]);

  if (!doc) return null;

  const setField = (k: keyof PurposeFormState, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const nameEmpty = !form.name.trim();
  const nameError = nameEmpty ? (touched || !!existing) && t("Name must not be empty") : false;
  const invalid = nameEmpty;

  const save = async () => {
    if (invalid) {
      setTouched(true);
      return;
    }
    setBusy(true);
    const cleaned = {} as PurposeFormState;
    for (const k of PURPOSE_FIELDS) cleaned[k] = form[k].trim();
    let ok: string | undefined;
    if (existing) {
      ok = await attempt(() =>
        op("loin.update_purpose", {
          guid: existing.guid,
          name: cleaned.name,
          data: cleaned,
          relations,
        }).then(() => existing.guid),
      );
    } else {
      ok = await attempt(() =>
        op<string>("loin.add_purpose", {
          name: cleaned.name,
          data: cleaned,
          relations,
        }),
      );
    }
    setBusy(false);
    if (ok) {
      setForm(cleaned);
      setBase({ form: cleaned, relations });
      releaseUnsaved();
      onDone?.(ok, !existing);
    }
  };

  const parts: Record<PurposeSection, React.ReactNode> = {
    general: (
      <Grid>
        <Grid.Col span={12}>
          <TextInput
            label={t("Name")}
            value={form.name}
            onChange={(e) => setField("name", e.currentTarget.value)}
            onBlur={() => setTouched(true)}
            error={nameError || undefined}
            data-autofocus={!inline || undefined}
            required
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            label={t("Description")}
            value={form.description}
            onChange={(e) => setField("description", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={8}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label={t("Process owner")}
            value={form.process_owner}
            onChange={(e) => setField("process_owner", e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label={t("Data owner")}
            value={form.data_owner}
            onChange={(e) => setField("data_owner", e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Trigger")}
            value={form.trigger}
            onChange={(e) => setField("trigger", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Target benefit")}
            value={form.target_benefit}
            onChange={(e) => setField("target_benefit", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            label={t("Short process")}
            value={form.short_process}
            onChange={(e) => setField("short_process", e.currentTarget.value)}
            autosize
            minRows={3}
            maxRows={10}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <TextInput
            label={t("Modules in Waveware (codes per use case overview)")}
            value={form.waveware_modules}
            onChange={(e) => setField("waveware_modules", e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            label={t("Operational data maintenance")}
            value={form.operational_data_maintenance}
            onChange={(e) => setField("operational_data_maintenance", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Interfaces")}
            value={form.interfaces}
            onChange={(e) => setField("interfaces", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Normative basis")}
            value={form.normative_basis}
            onChange={(e) => setField("normative_basis", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Input.Wrapper label={t("Processes")}>
            <Paper withBorder px="sm" py={8} radius="md" mt={4}>
              {linkedProcesses.length > 0 ? (
                <Group gap={6} wrap="wrap">
                  {linkedProcesses.map((pr) => (
                    <Anchor
                      key={pr.guid}
                      size="xs"
                      onClick={() => {
                        if (!inline) onCancel?.();
                        openProcess(pr.guid);
                      }}
                    >
                      <Badge size="sm" variant="light" color="teal" leftSection={<IconRoute2 size={12} />} style={{ cursor: "pointer" }}>
                        {pr.name}
                      </Badge>
                    </Anchor>
                  ))}
                </Group>
              ) : (
                <Text size="sm" c="dimmed">{t("No linked processes")}</Text>
              )}
            </Paper>
          </Input.Wrapper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Input.Wrapper label={t("Documents")}>
            <Paper withBorder px="sm" py={8} radius="md" mt={4}>
              {linkedDocuments.length > 0 ? (
                <Group gap={6} wrap="wrap">
                  {linkedDocuments.map((d) => (
                    <Anchor
                      key={d.guid}
                      size="xs"
                      onClick={() => {
                        if (!inline) onCancel?.();
                        openDocument(d.guid);
                      }}
                    >
                      <Badge size="sm" variant="light" color="grape" leftSection={<IconFileText size={12} />} style={{ cursor: "pointer" }}>
                        {documentFullLabel(d)}
                      </Badge>
                    </Anchor>
                  ))}
                </Group>
              ) : (
                <Text size="sm" c="dimmed">{t("No linked documents")}</Text>
              )}
            </Paper>
          </Input.Wrapper>
        </Grid.Col>
      </Grid>
    ),
    processes: (
      <RelationsEditor
        kind="purpose-processes"
        relations={processRelations}
        onChange={(nextProcs) => setRelations([...nonProcessRelations, ...(nextProcs as PurposeRelation[])])}
        selfCode={guid}
      />
    ),
    documents: (
      <RelationsEditor
        kind="purpose-documents"
        relations={documentRelations}
        onChange={(nextDocs) => setRelations([...nonDocumentRelations, ...(nextDocs as PurposeRelation[])])}
        selfCode={guid}
      />
    ),
    relations: (
      <RelationsEditor
        kind="purpose"
        relations={relations}
        onChange={(r) => setRelations(r as PurposeRelation[])}
        selfCode={guid}
      />
    ),
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!readOnly) void save(); }}>
      {section ? (
        <fieldset disabled={readOnly} className="ro-fieldset">{parts[section]}</fieldset>
      ) : (
        <Tabs defaultValue="general" keepMounted={false}>
          <Tabs.List mb="sm">
            <Tabs.Tab value="general">{t("General")}</Tabs.Tab>
            <Tabs.Tab value="processes">{t("Processes")} ({processRelations.length})</Tabs.Tab>
            <Tabs.Tab value="documents">{t("Documents")} ({documentRelations.length})</Tabs.Tab>
            <Tabs.Tab value="relations">{t("Relations")} ({relations.length})</Tabs.Tab>
          </Tabs.List>
          {(Object.keys(parts) as PurposeSection[]).map((k) => (
            <Tabs.Panel key={k} value={k}>
              <fieldset disabled={readOnly} className="ro-fieldset">{parts[k]}</fieldset>
            </Tabs.Panel>
          ))}
        </Tabs>
      )}
      {readOnly ? null : inline ? (
        <SaveBar dirty={dirty} busy={busy} invalid={invalid} onSave={save} onDiscard={reset} />
      ) : (
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={onCancel}>{t("Cancel")}</Button>
          <Button type="submit" loading={busy} disabled={invalid}>{existing ? t("Save") : t("Create")}</Button>
        </Group>
      )}
    </form>
  );
}
