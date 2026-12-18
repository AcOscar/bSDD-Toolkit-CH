import { Anchor, Badge, Button, Grid, Group, Input, Paper, Tabs, Text, TextInput, Textarea } from "@mantine/core";
import { IconFileText, IconRoute2, IconTargetArrow } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PurposeRolesEditor } from "../components/PurposeRolesEditor";
import { RelationsEditor } from "../components/fields";
import { GOP, slugify } from "../model";
import { attempt } from "../notify";
import { openDocument, openProcess, openPurpose } from "../state/nav";
import { op, useProject } from "../state/project";
import { useReadOnly } from "../state/readonly";
import { useUnsaved } from "../state/unsaved";
import type { Dictionary, DocumentEntry, LoinEntry, ProcessEntry, PurposeRelation, PurposeRole } from "../types";
import { documentFullLabel } from "./DocumentForm";
import { SaveBar, mergeRemote, same, snap } from "./SaveBar";

export const PURPOSE_FIELDS = [
  "code",
  "name",
  "description",
  "trigger",
  "target_benefit",
  "results",
  "tools_data_models_formats",
  "short_process",
  "operational_data_maintenance",
  "interfaces",
  "normative_basis",
] as const;

export type PurposeFormState = Record<(typeof PURPOSE_FIELDS)[number], string>;
export type PurposeSection = "general" | "roles" | "info_req" | "processes" | "documents" | "relations";

/** Code of a Use Case (falls back to name for legacy entries). */
export function purposeCode(p: LoinEntry): string {
  return (p.code ?? "").trim() || p.name;
}

/** Full display label of a Use Case: "Code – Name" when both exist and differ. */
export function purposeLabel(p: LoinEntry): string {
  const code = (p.code ?? "").trim();
  const name = (p.name ?? "").trim();
  if (code && name && code !== name) return `${code} – ${name}`;
  return code || name || p.guid;
}

/** True if a use case relation is an Information Requirement (GOP, ClassProperty, or unlinked Attribute/Information). */
export function isPurposeInfoReqRelation(r: PurposeRelation, d?: Dictionary): boolean {
  if (r.RelatedTargetKind === "gop" || r.RelatedTargetKind === "class_property" || r.RelatedTargetKind === "info_req" || !!r.AttributeInfo) return true;
  if (r.RelatedTargetKind === "purpose" || r.RelatedTargetKind === "process" || r.RelatedTargetKind === "document") return false;
  if (!d) return false;
  const ref = r.RelatedPurposeUri ?? "";
  for (const cls of d.Classes ?? []) {
    if (cls.ClassType === GOP && cls.Code === ref) return true;
    if (cls.ClassType !== GOP && (cls.ClassProperties ?? []).some((cp) => `${cls.Code}/${cp.Code}` === ref)) return true;
  }
  return false;
}

/** True if a use case relation points to a Process or another Use Case (shown on the "Processes" tab). */
export function isPurposeProcessRelation(r: PurposeRelation, processes: ProcessEntry[], purposes: LoinEntry[] = []): boolean {
  if (r.RelatedTargetKind === "process" || r.RelatedTargetKind === "purpose") return true;
  if (r.RelatedTargetKind === "document" || r.RelatedTargetKind === "gop" || r.RelatedTargetKind === "class_property" || r.RelatedTargetKind === "info_req" || !!r.AttributeInfo) return false;
  return processes.some((p) => p.guid === r.RelatedPurposeUri) || purposes.some((p) => p.guid === r.RelatedPurposeUri);
}

/** True if a use case relation points to a Document (shown on the "Documents" tab). */
export function isPurposeDocumentRelation(r: PurposeRelation, documents: DocumentEntry[]): boolean {
  if (r.RelatedTargetKind === "document") return true;
  if (r.RelatedTargetKind === "purpose" || r.RelatedTargetKind === "process" || r.RelatedTargetKind === "gop" || r.RelatedTargetKind === "class_property" || r.RelatedTargetKind === "info_req" || !!r.AttributeInfo) return false;
  return documents.some((d) => d.guid === r.RelatedPurposeUri);
}

export interface PurposeFormProps {
  guid?: string;
  section?: PurposeSection;
  inline?: boolean;
  onDone?: (guid: string, created: boolean) => void;
  onCancel?: () => void;
}

function initial(p: LoinEntry | undefined): { form: PurposeFormState; roles: PurposeRole[]; relations: PurposeRelation[] } {
  const form = {} as PurposeFormState;
  for (const k of PURPOSE_FIELDS) form[k] = (p?.[k] as string | null | undefined) ?? "";
  if (p && !form.code && form.name) form.code = form.name;
  return { form, roles: p?.roles ?? [], relations: p?.relations ?? [] };
}

export function PurposeForm({ guid, section, inline, onDone, onCancel }: PurposeFormProps) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const doc = useProject((s) => s.doc);
  const existing = guid ? (doc?.extras.loin?.purposes ?? []).find((x) => x.guid === guid) : undefined;
  const [form, setForm] = useState<PurposeFormState>(() => initial(existing).form);
  const [roles, setRoles] = useState<PurposeRole[]>(() => initial(existing).roles);
  const [relations, setRelations] = useState<PurposeRelation[]>(() => initial(existing).relations);
  const [base, setBase] = useState(() => initial(existing));
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const touch = (k: string) => setTouched((s) => (s[k] ? s : { ...s, [k]: true }));

  const dirty = snap(form, roles, relations) !== snap(base.form, base.roles, base.relations);
  const dirtyRef = useRef(dirty);
  const releaseUnsaved = useUnsaved(dirty && !readOnly, inline ? "page" : "popup");
  dirtyRef.current = dirty;

  const reset = () => {
    const i = initial(existing);
    setForm(i.form);
    setRoles(i.roles);
    setRelations(i.relations);
    setBase(i);
    setTouched({});
  };

  const lastGuid = useRef(guid);
  const remoteKey = snap(existing);
  useEffect(() => {
    if (lastGuid.current !== guid || !dirtyRef.current) {
      reset();
    } else if (existing) {
      const next = initial(existing);
      setForm((f) => mergeRemote(f, base.form, next.form) as PurposeFormState);
      setRoles((r) => (same(r, base.roles) ? next.roles : r));
      setRelations((r) => (same(r, base.relations) ? next.relations : r));
      setBase(next);
    }
    lastGuid.current = guid;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guid, remoteKey]);

  const allPurposes = useMemo(() => doc?.extras.loin?.purposes ?? [], [doc?.extras.loin?.purposes]);
  const allProcesses = useMemo(() => doc?.extras.processes ?? [], [doc?.extras.processes]);
  const allDocuments = useMemo(() => doc?.extras.documents ?? [], [doc?.extras.documents]);
  const infoReqRelations = useMemo(
    () => relations.filter((r) => isPurposeInfoReqRelation(r, doc?.dictionary)),
    [relations, doc?.dictionary],
  );
  const nonInfoReqRelations = useMemo(
    () => relations.filter((r) => !isPurposeInfoReqRelation(r, doc?.dictionary)),
    [relations, doc?.dictionary],
  );
  const processRelations = useMemo(
    () => relations.filter((r) => isPurposeProcessRelation(r, allProcesses, allPurposes)),
    [relations, allProcesses, allPurposes],
  );
  const nonProcessRelations = useMemo(
    () => relations.filter((r) => !isPurposeProcessRelation(r, allProcesses, allPurposes)),
    [relations, allProcesses, allPurposes],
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
  const linkedUseCases = useMemo(() => {
    const ids = new Set<string>();
    for (const r of processRelations) ids.add(r.RelatedPurposeUri);
    if (guid) {
      for (const uc of allPurposes) {
        if (uc.guid !== guid && (uc.relations ?? []).some((r) => r.RelatedPurposeUri === guid)) ids.add(uc.guid);
      }
    }
    return allPurposes.filter((uc) => uc.guid !== guid && ids.has(uc.guid));
  }, [processRelations, allPurposes, guid]);
  const linkedDocuments = useMemo(() => {
    const ids = new Set(documentRelations.map((r) => r.RelatedPurposeUri));
    return allDocuments.filter((d) => ids.has(d.guid));
  }, [documentRelations, allDocuments]);

  if (!doc) return null;

  const setField = (k: keyof PurposeFormState, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setName = (name: string) =>
    setForm((f) => {
      const next: PurposeFormState = { ...f, name };
      if (!existing && (!f.code || f.code === slugify(f.name ?? ""))) next.code = slugify(name);
      return next;
    });

  const codeEmpty = !form.code.trim();
  const nameEmpty = !form.name.trim();
  const codeError = codeEmpty ? (touched.code || touched.name || !!existing) && t("Code must not be empty") : false;
  const nameError = nameEmpty ? (touched.name || !!existing) && t("Name must not be empty") : false;
  const invalid = codeEmpty || nameEmpty;

  const save = async () => {
    if (invalid) {
      setTouched({ name: true, code: true });
      return;
    }
    setBusy(true);
    const cleaned = {} as PurposeFormState;
    for (const k of PURPOSE_FIELDS) cleaned[k] = form[k].trim();
    const cleanedRoles = roles
      .map((r) => ({ role: r.role.trim(), responsibilities: r.responsibilities.trim() }))
      .filter((r) => r.role || r.responsibilities);
    let ok: string | undefined;
    if (existing) {
      ok = await attempt(() =>
        op("loin.update_purpose", {
          guid: existing.guid,
          code: cleaned.code,
          name: cleaned.name,
          data: cleaned,
          roles: cleanedRoles,
          relations,
        }).then(() => existing.guid),
      );
    } else {
      ok = await attempt(() =>
        op<string>("loin.add_purpose", {
          code: cleaned.code,
          name: cleaned.name,
          data: cleaned,
          roles: cleanedRoles,
          relations,
        }),
      );
    }
    setBusy(false);
    if (ok) {
      setForm(cleaned);
      setRoles(cleanedRoles);
      setBase({ form: cleaned, roles: cleanedRoles, relations });
      releaseUnsaved();
      onDone?.(ok, !existing);
    }
  };

  const parts: Record<PurposeSection, React.ReactNode> = {
    general: (
      <Grid>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label={t("Name")}
            value={form.name}
            onChange={(e) => setName(e.currentTarget.value)}
            onBlur={() => touch("name")}
            error={nameError || undefined}
            data-autofocus={!inline || undefined}
            required
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label={t("Code")}
            classNames={{ input: "mono" }}
            value={form.code}
            onChange={(e) => {
              touch("code");
              setField("code", e.currentTarget.value);
            }}
            onBlur={() => touch("code")}
            error={codeError || undefined}
            required
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            label={t("Description")}
            value={form.description}
            onChange={(e) => setField("description", e.currentTarget.value)}
            autosize
            minRows={3}
            maxRows={12}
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
            maxRows={8}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Results")}
            value={form.results}
            onChange={(e) => setField("results", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={8}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Textarea
            label={t("Tools / Data / Models / Formats")}
            value={form.tools_data_models_formats}
            onChange={(e) => setField("tools_data_models_formats", e.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={8}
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
          <Input.Wrapper label={t("Processes / Use Cases")}>
            <Paper withBorder px="sm" py={8} radius="md" mt={4}>
              {linkedProcesses.length > 0 || linkedUseCases.length > 0 ? (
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
                  {linkedUseCases.map((uc) => (
                    <Anchor
                      key={uc.guid}
                      size="xs"
                      title={purposeLabel(uc)}
                      onClick={() => {
                        if (!inline) onCancel?.();
                        openPurpose(uc.guid);
                      }}
                    >
                      <Badge size="sm" variant="light" color="blue" leftSection={<IconTargetArrow size={12} />} style={{ cursor: "pointer" }}>
                        {purposeCode(uc)}
                      </Badge>
                    </Anchor>
                  ))}
                </Group>
              ) : (
                <Text size="sm" c="dimmed">{t("No linked processes or use cases")}</Text>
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
    roles: <PurposeRolesEditor roles={roles} onChange={setRoles} />,
    info_req: (
      <RelationsEditor
        kind="purpose-info-req"
        relations={infoReqRelations}
        onChange={(nextInfoReq) => setRelations([...nonInfoReqRelations, ...(nextInfoReq as PurposeRelation[])])}
        selfCode={guid}
      />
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
            <Tabs.Tab value="roles">{t("Roles / Responsibilities")} ({roles.length})</Tabs.Tab>
            <Tabs.Tab value="info_req">{t("Information requirements")} ({infoReqRelations.length})</Tabs.Tab>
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
