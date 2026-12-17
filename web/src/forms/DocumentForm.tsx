import { Button, Grid, Group, TextInput, Textarea } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { attempt } from "../notify";
import { op, useProject } from "../state/project";
import { useReadOnly } from "../state/readonly";
import { useUnsaved } from "../state/unsaved";
import type { DocumentEntry } from "../types";
import { SaveBar, mergeRemote, snap } from "./SaveBar";

export const DOCUMENT_FIELDS = [
  "dtc",
  "dokumentart",
  "ergaenzung",
  "format",
  "qualitaet",
  "dokumentation",
  "sia_phasen",
  "fachbereiche",
] as const;

export type DocumentFormState = Record<(typeof DOCUMENT_FIELDS)[number], string>;

export interface DocumentFormProps {
  guid?: string;
  inline?: boolean;
  onDone?: (guid: string, created: boolean) => void;
  onCancel?: () => void;
}

export function documentTitle(d: DocumentEntry): string {
  return d.dokumentart || d.dtc || d.guid;
}

export function documentFullLabel(d: DocumentEntry): string {
  if (d.dtc && d.dokumentart) return `${d.dtc} – ${d.dokumentart}`;
  return d.dokumentart || d.dtc || d.guid;
}

function initial(d: DocumentEntry | undefined): DocumentFormState {
  const form = {} as DocumentFormState;
  for (const k of DOCUMENT_FIELDS) form[k] = (d?.[k] as string | null | undefined) ?? "";
  return form;
}

export function DocumentForm({ guid, inline, onDone, onCancel }: DocumentFormProps) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const doc = useProject((s) => s.doc);
  const existing = guid ? (doc?.extras.documents ?? []).find((x) => x.guid === guid) : undefined;
  const [form, setForm] = useState<DocumentFormState>(() => initial(existing));
  const [base, setBase] = useState<DocumentFormState>(() => initial(existing));
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const dirty = snap(form) !== snap(base);
  const dirtyRef = useRef(dirty);
  const releaseUnsaved = useUnsaved(dirty && !readOnly, inline ? "page" : "popup");
  dirtyRef.current = dirty;

  const reset = () => {
    const i = initial(existing);
    setForm(i);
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
      setForm((f) => mergeRemote(f, base, next) as DocumentFormState);
      setBase(next);
    }
    lastGuid.current = guid;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guid, remoteKey]);

  if (!doc) return null;

  const setField = (k: keyof DocumentFormState, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const emptyRequired = !form.dokumentart.trim() && !form.dtc.trim();
  const artError = emptyRequired ? (touched || !!existing) && t("Document type or DTC must not be empty") : false;
  const invalid = emptyRequired;

  const save = async () => {
    if (invalid) {
      setTouched(true);
      return;
    }
    setBusy(true);
    const cleaned = {} as DocumentFormState;
    for (const k of DOCUMENT_FIELDS) cleaned[k] = form[k].trim();
    let ok: string | undefined;
    if (existing) {
      ok = await attempt(() =>
        op("document.update", { guid: existing.guid, data: cleaned }).then(() => existing.guid),
      );
    } else {
      ok = await attempt(() => op<string>("document.add", { data: cleaned }));
    }
    setBusy(false);
    if (ok) {
      setForm(cleaned);
      setBase(cleaned);
      releaseUnsaved();
      onDone?.(ok, !existing);
    }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!readOnly) void save(); }}>
      <fieldset disabled={readOnly} className="ro-fieldset">
        <Grid>
          <Grid.Col span={{ base: 12, sm: 4 }}>
            <TextInput
              label="DTC"
              classNames={{ input: "mono" }}
              value={form.dtc}
              onChange={(e) => setField("dtc", e.currentTarget.value)}
              onBlur={() => setTouched(true)}
              data-autofocus={!inline || undefined}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 8 }}>
            <TextInput
              label={t("Document type")}
              value={form.dokumentart}
              onChange={(e) => setField("dokumentart", e.currentTarget.value)}
              onBlur={() => setTouched(true)}
              error={artError || undefined}
              required
            />
          </Grid.Col>
          <Grid.Col span={12}>
            <Textarea
              label={t("Supplement")}
              value={form.ergaenzung}
              onChange={(e) => setField("ergaenzung", e.currentTarget.value)}
              autosize
              minRows={2}
              maxRows={6}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label={t("Format")}
              value={form.format}
              onChange={(e) => setField("format", e.currentTarget.value)}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label={t("Quality")}
              value={form.qualitaet}
              onChange={(e) => setField("qualitaet", e.currentTarget.value)}
            />
          </Grid.Col>
          <Grid.Col span={12}>
            <Textarea
              label={t("Documentation")}
              value={form.dokumentation}
              onChange={(e) => setField("dokumentation", e.currentTarget.value)}
              autosize
              minRows={2}
              maxRows={6}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label={t("SIA phases")}
              value={form.sia_phasen}
              onChange={(e) => setField("sia_phasen", e.currentTarget.value)}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 6 }}>
            <TextInput
              label={t("Disciplines")}
              value={form.fachbereiche}
              onChange={(e) => setField("fachbereiche", e.currentTarget.value)}
            />
          </Grid.Col>
        </Grid>
      </fieldset>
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
